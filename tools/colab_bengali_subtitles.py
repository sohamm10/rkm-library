#!/usr/bin/env python3
"""Production-quality, resumable Google Colab T4 GPU multi-language subtitle generator
for the entire Ramakrishna Mission Audio Library (rkm-library).

Generates clean WebVTT subtitles for ALL applicable languages across every track
in the library — Bengali, English, Hindi, Sanskrit, and unlabeled tracks (auto-detected
by Whisper Large-v3) — skipping only pure "Instrumental" tracks (e.g., Sitar Recital).

Designed specifically for Google Colab Free Tier T4 GPU (16 GB VRAM):
  - Stage 1 (Optional Vocal Separation for Songs / Cultural Program):
      Runs Demucs (`htdemucs`, `--two-stems=vocals`, `--segment 7`) in an isolated
      subprocess for tracks in "Songs" or "Cultural Program" so tabla/harmonium/tanpura
      accompaniment is stripped before ASR and 100% of VRAM is released on exit.
      Skipped automatically for spoken talks.
  - Stage 2 (Multi-language ASR):
      Runs `faster-whisper` (`large-v3`, `device="cuda"`, `compute_type="int8_float16"`)
      with per-language codes (`bn`, `en`, `hi`, `sa`, or `None` for auto-detect),
      `condition_on_previous_text=False`, `vad_filter=not is_song`, tailored
      Ramakrishna/Sarada/Vedanta `initial_prompt` per language, and repetition /
      hallucination filtering. Captures `info.language` and explicitly frees VRAM.
  - Stage 3 (Optional Local T4 LLM Transcript Cleanup):
      Runs 4-bit NF4 quantized `Qwen/Qwen2.5-7B-Instruct` via `transformers` +
      `bitsandbytes` to proofread spelling, matras/punctuation, devotional terminology,
      and ASR artifacts in the track's exact original language (never translating),
      preserving exact timestamps and cue count. Explicitly frees VRAM when finished.

Never holds Demucs, Whisper, and the 4-bit LLM in GPU VRAM at the same time.

File & Folder Layout on Google Drive (mounted at /content/drive):
  - Drive root:    /content/drive/MyDrive/rkm-library
  - Catalog:       /content/drive/MyDrive/rkm-library/tracks.js
                   (fallback: https://sohamm10.github.io/rkm-library/tracks.js)
  - Audio input:   /content/drive/MyDrive/rkm-library/<Category>/<NNN> - <Title>.mp3
                   (fallback: <NNN> - * prefix match, or Drive API download)
  - Subtitle out:  /content/drive/MyDrive/rkm-library/<Category>/subtitles/<track_id>.vtt

100% resumable: any track whose `<track_id>.vtt` already exists and is non-empty
is automatically skipped.

Usage in Google Colab:
    !pip install -q faster-whisper demucs transformers bitsandbytes accelerate
    !python colab_bengali_subtitles.py --limit 3
    !python colab_bengali_subtitles.py --scope all_applicable
"""

from __future__ import annotations

import argparse
import gc
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

# ---------------------------------------------------------------------------
# Default Configuration (can be overridden via CLI flags or edited directly)
# ---------------------------------------------------------------------------

DRIVE_MOUNT_POINT = "/content/drive"
DRIVE_ROOT = "/content/drive/MyDrive/rkm-library"
WORK_DIR = "/content/rkm_subtitle_work"

SITE_URL = "https://sohamm10.github.io/rkm-library/"
TRACKS_FALLBACK_URL = f"{SITE_URL}tracks.js"
CONFIG_FALLBACK_URL = f"{SITE_URL}config.js"

# Track selection defaults
# Options: all_applicable | bengali_applicable | bengali_only | english_only | hindi_only | songs_only | talks_only
SCOPE = "all_applicable"
CATEGORIES: List[str] = []    # e.g. ["Songs", "Vedanta"]; empty = all categories in scope
MATCH = ""                    # optional case-insensitive substring filter on title/artist/category/id
LIMIT = 0                     # 0 = process all pending tracks; set e.g. 3 for a quick test run

# Pipeline toggles & models
SEPARATE_VOCALS = True        # applies to Songs & Cultural Program tracks only
DEMUCS_MODEL = "htdemucs"
DEMUCS_SEGMENT_SECONDS = 7    # keeps htdemucs VRAM low even on 2+ hour Cultural Program tracks

WHISPER_MODEL = "large-v3"
WHISPER_COMPUTE_TYPE = "int8_float16"
WHISPER_BEAM_SIZE = 5

USE_LLM_CLEANUP = True
LLM_MODEL = "Qwen/Qwen2.5-7B-Instruct"
LLM_CHUNK_SIZE = 20
LLM_MAX_NEW_TOKENS = 1024

# Processing batch size: limits how many tracks sit in local /content work dir at once
STAGE_BATCH_SIZE = 15

SONG_CATEGORIES = ("Songs", "Cultural Program")

# Language mapping & per-language Ramakrishna/Vedanta prompts
LANG_CODE_MAP: Dict[str, str] = {
    "Bengali": "bn",
    "English": "en",
    "Hindi": "hi",
    "Sanskrit": "sa",
}

LANG_DISPLAY_NAME: Dict[str, str] = {
    "bn": "Bengali",
    "en": "English",
    "hi": "Hindi",
    "sa": "Sanskrit",
}

INITIAL_PROMPTS: Dict[Optional[str], str] = {
    "bn": (
        "শ্রী রামকৃষ্ণ, মা সারদা, স্বামী বিবেকানন্দ, কালী, শ্যামা, "
        "ভজন, কীর্তন, বেদান্ত, ধ্যান, প্রণাম, ঠাকুর"
    ),
    "en": (
        "Sri Ramakrishna, Holy Mother Ma Sarada, Swami Vivekananda, Vedanta, Advaita, "
        "Upanishads, Bhagavad Gita, meditation, Belur Math, Dakshineswar, Ramakrishna Mission."
    ),
    "hi": (
        "श्री रामकृष्ण, माँ सारदा, स्वामी विवेकानन्द, वेदान्त, भजन, कीर्तन, "
        "रामचरितमानस, ध्यान, भक्ति, प्रणाम, ठाकुर"
    ),
    "sa": (
        "श्रीरामकृष्णः, माँ सारदा, स्वामी विवेकानन्दः, वेदान्तः, उपनिषद्, "
        "भगवद्गीता, स्तोत्रम्, ध्यानम्, नमः, ॐ"
    ),
    None: (
        "Sri Ramakrishna, Ma Sarada, Swami Vivekananda, Vedanta, "
        "শ্রী রামকৃষ্ণ, মা সারদা, श्री रामकृष्ण, भजन, কীর্তন, meditation."
    ),
}

# Common Whisper hallucination phrases (matched when they make up the entire cue)
HALLUCINATION_EXACT = {
    "সাবস্ক্রাইব করুন",
    "সাবস্ক্রাইব",
    "ধন্যবাদ দেখার জন্য",
    "দেখার জন্য ধন্যবাদ",
    "ভিডিওটি দেখার জন্য ধন্যবাদ",
    "চ্যানেলটি সাবস্ক্রাইব করুন",
    "লাইক কমেন্ট শেয়ার করুন",
    "सब्सक्राइब करें",
    "चैनल को सब्सक्राइब करें",
    "देखने के लिए धन्यवाद",
    "वीडियो देखने के लिए धन्यवाद",
    "thanks for watching",
    "thank you for watching",
    "please subscribe",
    "subscribe to our channel",
    "subscribe",
    "amara.org",
}

HALLUCINATION_SUBSTRINGS = (
    "চ্যানেলটি সাবস্ক্রাইব",
    "ভিডিওটি দেখার জন্য ধন্যবাদ",
    "লাইক, কমেন্ট",
    "चैनल को सब्सक्राइब",
    "वीडियो देखने के लिए धन्यवाद",
    "amara.org",
    "transcribed by",
    "subtitles by",
    "captioned by",
)


# ---------------------------------------------------------------------------
# Data structures
# ---------------------------------------------------------------------------

@dataclass
class Cue:
    start: float
    end: float
    text: str


# ---------------------------------------------------------------------------
# GPU / Memory Management
# ---------------------------------------------------------------------------

def has_cuda() -> bool:
    try:
        import torch
        return bool(torch.cuda.is_available())
    except Exception:
        return False


def print_gpu_status(prefix: str = "") -> None:
    try:
        import torch
        if torch.cuda.is_available():
            name = torch.cuda.get_device_name(0)
            total_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
            alloc_gb = torch.cuda.memory_allocated(0) / (1024 ** 3)
            resv_gb = torch.cuda.memory_reserved(0) / (1024 ** 3)
            tag = f"[{prefix}] " if prefix else ""
            print(
                f"{tag}GPU: {name} | Total: {total_gb:.1f} GB | "
                f"Allocated: {alloc_gb:.2f} GB | Reserved: {resv_gb:.2f} GB",
                flush=True,
            )
        else:
            print(f"[{prefix}] No CUDA GPU detected; running on CPU.", flush=True)
    except ImportError:
        print(f"[{prefix}] PyTorch not installed yet.", flush=True)


def free_vram(*objs: object, label: str = "") -> None:
    """Explicitly drop references and release CUDA VRAM between pipeline stages."""
    for obj in objs:
        try:
            del obj
        except Exception:
            pass
    gc.collect()
    try:
        import torch
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            if hasattr(torch.cuda, "ipc_collect"):
                torch.cuda.ipc_collect()
    except Exception:
        pass
    if label:
        print_gpu_status(f"VRAM freed: {label}")


# ---------------------------------------------------------------------------
# Google Drive Mount & Catalog Loading
# ---------------------------------------------------------------------------

def mount_google_drive(mount_point: str = DRIVE_MOUNT_POINT) -> bool:
    """Mount Google Drive when running inside a Google Colab IPython kernel."""
    if Path(mount_point, "MyDrive").exists():
        return True
    try:
        from google.colab import drive  # type: ignore
        try:
            ip = get_ipython()  # type: ignore[name-defined]
        except NameError:
            ip = None
        if ip is None:
            raise RuntimeError(
                "Google Drive is not mounted yet. Run this in a Colab Python cell first:\n"
                "  from google.colab import drive\n"
                "  drive.mount('/content/drive')"
            )
        drive.mount(mount_point, force_remount=False)
        return Path(mount_point, "MyDrive").exists()
    except ImportError:
        return False


def parse_tracks_js(raw_text: str) -> List[dict]:
    start = raw_text.index("[")
    end = raw_text.rindex("]") + 1
    return json.loads(raw_text[start:end])


def load_tracks(drive_root: Path) -> List[dict]:
    """Load tracks.js from Drive root, falling back to GitHub Pages."""
    local_tracks = drive_root / "tracks.js"
    if local_tracks.is_file() and local_tracks.stat().st_size > 0:
        print(f"Loaded tracks catalog from Drive: {local_tracks}", flush=True)
        return parse_tracks_js(local_tracks.read_text(encoding="utf-8"))

    print(f"tracks.js not found in {drive_root}; fetching {TRACKS_FALLBACK_URL}", flush=True)
    req = urllib.request.Request(TRACKS_FALLBACK_URL, headers={"User-Agent": "rkm-colab-subtitles/2.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        text = resp.read().decode("utf-8")
    return parse_tracks_js(text)


def load_drive_api_key(drive_root: Path, explicit_key: str = "") -> str:
    """Find Google Drive API key from CLI/env, Drive config.js, or GitHub Pages config.js."""
    if explicit_key:
        return explicit_key
    env_key = os.environ.get("DRIVE_API_KEY", "").strip()
    if env_key:
        return env_key

    candidates: List[str] = []
    local_cfg = drive_root / "config.js"
    if local_cfg.is_file():
        candidates.append(local_cfg.read_text(encoding="utf-8"))
    else:
        try:
            req = urllib.request.Request(CONFIG_FALLBACK_URL, headers={"User-Agent": "rkm-colab-subtitles/2.0"})
            with urllib.request.urlopen(req, timeout=20) as resp:
                candidates.append(resp.read().decode("utf-8"))
        except Exception:
            pass

    for text in candidates:
        m = re.search(r"DRIVE_API_KEY\s*=\s*[\"']([^\"']+)", text)
        if m:
            return m.group(1)
    return ""


# ---------------------------------------------------------------------------
# Track Selection, Language Helpers & Path Helpers
# ---------------------------------------------------------------------------

def is_song_track(track: dict) -> bool:
    return track.get("c", "") in SONG_CATEGORIES


def is_instrumental_track(track: dict) -> bool:
    return (track.get("l") or "").strip().lower() == "instrumental"


def track_whisper_language(track: dict) -> Optional[str]:
    """Return Whisper language code ('bn', 'en', 'hi', 'sa') or None for auto-detect."""
    label = (track.get("l") or "").strip()
    return LANG_CODE_MAP.get(label, None)


def initial_prompt_for_language(lang_code: Optional[str]) -> str:
    return INITIAL_PROMPTS.get(lang_code, INITIAL_PROMPTS[None])


def track_in_scope(track: dict, scope: str) -> bool:
    lang = (track.get("l") or "").strip()
    cat = (track.get("c") or "").strip()

    if is_instrumental_track(track):
        return False

    if scope == "all_applicable":
        return True
    if scope == "bengali_applicable":
        return lang == "Bengali" or (lang == "" and cat in SONG_CATEGORIES)
    if scope == "bengali_only":
        return lang == "Bengali"
    if scope == "english_only":
        return lang == "English"
    if scope == "hindi_only":
        return lang == "Hindi"
    if scope == "songs_only":
        return cat in SONG_CATEGORIES
    if scope == "talks_only":
        return cat not in SONG_CATEGORIES
    raise ValueError(
        f"Unknown SCOPE '{scope}'. Expected one of: "
        "all_applicable, bengali_applicable, bengali_only, english_only, hindi_only, songs_only, talks_only"
    )


def subtitle_output_path(drive_root: Path, track: dict) -> Path:
    return drive_root / track["c"] / "subtitles" / f"{track['id']}.vtt"


def raw_subtitle_path(drive_root: Path, track: dict) -> Path:
    return drive_root / track["c"] / "subtitles" / ".raw" / f"{track['id']}.raw.vtt"


def is_nonempty_file(path: Path) -> bool:
    return path.is_file() and path.stat().st_size > 0


def select_tracks(
    all_tracks: Sequence[dict],
    drive_root: Path,
    scope: str = SCOPE,
    categories: Sequence[str] = CATEGORIES,
    match: str = MATCH,
    limit: int = LIMIT,
    overwrite: bool = False,
) -> Tuple[List[dict], int, int]:
    """Return (pending_tracks, total_in_scope, already_done_count)."""
    cat_set = {c.strip().lower() for c in categories if c.strip()}
    needle = match.strip().lower()

    scoped: List[dict] = []
    for t in all_tracks:
        if not track_in_scope(t, scope):
            continue
        if cat_set and t.get("c", "").strip().lower() not in cat_set:
            continue
        if needle:
            haystack = f"{t.get('t', '')} {t.get('a', '')} {t.get('c', '')} {t.get('l', '')} {t.get('id', '')}".lower()
            if needle not in haystack:
                continue
        scoped.append(t)

    pending: List[dict] = []
    already_done = 0
    for t in scoped:
        out_vtt = subtitle_output_path(drive_root, t)
        if not overwrite and is_nonempty_file(out_vtt):
            already_done += 1
            continue
        pending.append(t)

    if limit and limit > 0:
        pending = pending[:limit]

    return pending, len(scoped), already_done


def find_audio_file(
    track: dict,
    drive_root: Path,
    work_dir: Path,
    drive_api_key: str = "",
) -> Tuple[Optional[Path], bool]:
    """Locate a track's MP3 on Drive, or download via Drive API as fallback.

    Returns (audio_path, is_temporary_download).
    """
    cat_dir = drive_root / track["c"]
    num_prefix = f"{int(track['n']):03d} - "
    exact = cat_dir / f"{num_prefix}{track['t']}.mp3"
    if exact.is_file():
        return exact, False

    # Fallback 1: match by "<NNN> - " prefix in the category directory
    if cat_dir.is_dir():
        audio_exts = (".mp3", ".m4a", ".wav", ".ogg", ".flac")
        for candidate in sorted(cat_dir.iterdir()):
            if candidate.is_file() and candidate.suffix.lower() in audio_exts:
                if candidate.name.startswith(num_prefix):
                    return candidate, False

        # Fallback 2: looser prefix match (e.g. "014 -" without trailing space or unpadded number)
        loose_prefixes = (f"{int(track['n']):03d}-", f"{int(track['n']):03d} ", f"{int(track['n'])} - ")
        for candidate in sorted(cat_dir.iterdir()):
            if candidate.is_file() and candidate.suffix.lower() in audio_exts:
                if candidate.name.startswith(loose_prefixes):
                    return candidate, False

    # Fallback 3: download via Google Drive API into local work_dir
    if drive_api_key:
        dl_dir = work_dir / "downloads"
        dl_dir.mkdir(parents=True, exist_ok=True)
        dest = dl_dir / f"{track['id']}.mp3"
        if is_nonempty_file(dest):
            return dest, True
        url = f"https://www.googleapis.com/drive/v3/files/{track['id']}?alt=media&key={drive_api_key}"
        req = urllib.request.Request(url, headers={"Referer": SITE_URL, "User-Agent": "rkm-colab-subtitles/2.0"})
        tmp = dest.with_suffix(".mp3.tmp")
        try:
            with urllib.request.urlopen(req, timeout=120) as resp, open(tmp, "wb") as f:
                while True:
                    chunk = resp.read(1 << 20)
                    if not chunk:
                        break
                    f.write(chunk)
            os.replace(tmp, dest)
            return dest, True
        except Exception as exc:
            tmp.unlink(missing_ok=True)
            print(f"  [WARN] Drive API download failed for {track['id']}: {str(exc).replace(drive_api_key, 'KEY')}", flush=True)

    return None, False


# ---------------------------------------------------------------------------
# WebVTT Formatting, Parsing & Hallucination Filtering
# ---------------------------------------------------------------------------

def format_timestamp(seconds: float) -> str:
    ms = max(0, round(seconds * 1000))
    hours = ms // 3_600_000
    minutes = (ms // 60_000) % 60
    secs = (ms // 1_000) % 60
    millis = ms % 1_000
    return f"{hours:02d}:{minutes:02d}:{secs:02d}.{millis:03d}"


def parse_timestamp(ts: str) -> float:
    parts = ts.strip().replace(",", ".").split(":")
    total = 0.0
    for p in parts:
        total = total * 60.0 + float(p)
    return total


def write_vtt_atomic(path: Path, cues: Sequence[Cue], lang_note: Optional[str] = None) -> None:
    """Write a valid WebVTT file atomically (with optional NOTE lang=<code> for raw staging)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    lines = ["WEBVTT", ""]
    if lang_note:
        lines.append(f"NOTE lang={lang_note}")
        lines.append("")
    for cue in cues:
        text = cue.text.strip()
        if not text:
            continue
        lines.append(f"{format_timestamp(cue.start)} --> {format_timestamp(cue.end)}")
        lines.append(text)
        lines.append("")
    content = "\n".join(lines)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(content, encoding="utf-8")
    os.replace(tmp, path)


def read_vtt_with_lang(path: Path) -> Tuple[List[Cue], Optional[str]]:
    """Read cues and optional `NOTE lang=<code>` metadata from a WebVTT file."""
    raw = path.read_text(encoding="utf-8").replace("\r\n", "\n").replace("\r", "\n")
    lang_code: Optional[str] = None
    cues: List[Cue] = []
    for block in re.split(r"\n\n+", raw):
        stripped = block.strip()
        if stripped.startswith("NOTE "):
            m_lang = re.search(r"\blang=([a-zA-Z_-]+)", stripped)
            if m_lang:
                lang_code = m_lang.group(1).lower()
            continue
        m = re.search(r"([\d:.,]+)\s*-->\s*([\d:.,]+)[^\n]*\n([\s\S]+)", block)
        if not m:
            continue
        start = parse_timestamp(m.group(1))
        end = parse_timestamp(m.group(2))
        text = re.sub(r"<[^>]+>", "", m.group(3)).replace("\n", " ").strip()
        if text:
            cues.append(Cue(start=start, end=end, text=text))
    return cues, lang_code


def read_vtt(path: Path) -> List[Cue]:
    cues, _ = read_vtt_with_lang(path)
    return cues


def clean_asr_text(text: str) -> str:
    """Remove music symbols, bracketed non-speech tags, and Whisper repetition loops."""
    # Remove bracketed annotations like [music], (সঙ্গীত), music notes, asterisks
    s = re.sub(r"[\[(][^\])]*[\])]|[♪♫♬*]", " ", text)
    # Collapse repeated phrase loops (3+ consecutive repetitions of a 2..60 char span)
    s = re.sub(r"(.{2,60}?)(?:[\s,.।!?;:-]*\1){2,}", r"\1", s)
    # Collapse repeated single words 4+ times in a row
    s = re.sub(r"(\S+)(?:\s+\1){3,}", r"\1 \1", s)
    s = re.sub(r"\s+", " ", s).strip(" -–—•·\t\n")

    if not s:
        return ""

    # Must contain at least one letter or digit (Latin, Bengali, Devanagari, etc.)
    if not re.search(r"[\w\u0900-\u097F\u0980-\u09FF]", s):
        return ""

    low = s.lower().strip(".।!? ")
    if low in HALLUCINATION_EXACT:
        return ""
    for sub in HALLUCINATION_SUBSTRINGS:
        if sub in low:
            return ""
    return s


def filter_cues(raw_cues: Sequence[Cue], is_song: bool) -> List[Cue]:
    """Apply hallucination & consecutive-repeat filtering to Whisper segments."""
    cleaned: List[Cue] = []
    max_consecutive = 2 if is_song else 1
    repeat_count = 0
    prev_norm = ""

    for cue in raw_cues:
        text = clean_asr_text(cue.text)
        if not text:
            continue
        norm = re.sub(r"[\s,.।!?]+", " ", text).strip().lower()
        if norm == prev_norm:
            repeat_count += 1
            if repeat_count > max_consecutive:
                continue
        else:
            prev_norm = norm
            repeat_count = 1
        cleaned.append(Cue(start=cue.start, end=cue.end, text=text))
    return cleaned


# ---------------------------------------------------------------------------
# Stage 1: Vocal Separation (Demucs) — Songs & Cultural Program Only
# ---------------------------------------------------------------------------

def downsample_to_16k_mono(src_wav: Path, dst_wav: Path) -> Path:
    """Downsample separated vocals to 16 kHz mono WAV (~10x smaller for Colab disk)."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return src_wav
    cmd = [
        ffmpeg, "-y", "-loglevel", "error",
        "-i", str(src_wav),
        "-ac", "1", "-ar", "16000",
        str(dst_wav),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode == 0 and is_nonempty_file(dst_wav):
        src_wav.unlink(missing_ok=True)
        return dst_wav
    return src_wav


def separate_vocals_demucs(
    audio_path: Path,
    track_id: str,
    work_dir: Path,
    model_name: str = DEMUCS_MODEL,
    segment_seconds: int = DEMUCS_SEGMENT_SECONDS,
) -> Optional[Path]:
    """Run Demucs in an isolated subprocess so VRAM is 100% freed when it exits."""
    vocals_cache = work_dir / "vocals_16k" / f"{track_id}.wav"
    if is_nonempty_file(vocals_cache):
        return vocals_cache

    vocals_cache.parent.mkdir(parents=True, exist_ok=True)
    demucs_out = work_dir / "demucs_tmp" / track_id
    demucs_out.mkdir(parents=True, exist_ok=True)

    device = "cuda" if has_cuda() else "cpu"
    cmd = [
        sys.executable, "-m", "demucs",
        "-n", model_name,
        "--two-stems=vocals",
        "-d", device,
        "--segment", str(segment_seconds),
        "-o", str(demucs_out),
        str(audio_path),
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            err_tail = (res.stderr or res.stdout or "").strip().splitlines()[-3:]
            print(f"  [WARN] Demucs failed ({' | '.join(err_tail)}); falling back to original audio.", flush=True)
            return None

        found = list(demucs_out.rglob("vocals.wav"))
        if not found:
            print("  [WARN] Demucs completed but vocals.wav not found; falling back to original audio.", flush=True)
            return None

        final_wav = downsample_to_16k_mono(found[0], vocals_cache)
        if final_wav != vocals_cache:
            shutil.move(str(final_wav), str(vocals_cache))
        return vocals_cache
    finally:
        shutil.rmtree(demucs_out, ignore_errors=True)


def run_stage1_vocal_separation(
    batch_items: List[dict],
    work_dir: Path,
    separate_vocals: bool = SEPARATE_VOCALS,
) -> None:
    """Stage 1: Separate vocals for Songs & Cultural Program tracks only."""
    if not separate_vocals:
        print("Stage 1 (Vocal Separation): skipped (SEPARATE_VOCALS=False).", flush=True)
        return

    song_items = [item for item in batch_items if item["is_song"] and not item["has_raw_vtt"]]
    if not song_items:
        print("Stage 1 (Vocal Separation): no pending Songs/Cultural Program tracks in this batch.", flush=True)
        return

    print(f"\n=== Stage 1: Vocal Separation (Demucs {DEMUCS_MODEL}) for {len(song_items)} song(s) ===", flush=True)
    for idx, item in enumerate(song_items, 1):
        t = item["track"]
        print(f"  [Demucs {idx}/{len(song_items)}] #{t['n']:03d} {t['t']} ({t['c']})", flush=True)
        t0 = time.time()
        vocals_path = separate_vocals_demucs(item["audio_path"], t["id"], work_dir)
        if vocals_path:
            item["asr_input_path"] = vocals_path
            item["temp_vocals_path"] = vocals_path
            print(f"    -> vocals isolated in {time.time() - t0:.1f}s", flush=True)
        else:
            item["asr_input_path"] = item["audio_path"]

    free_vram(label="after Stage 1 Demucs")


# ---------------------------------------------------------------------------
# Stage 2: Whisper Large-v3 Multi-Language ASR
# ---------------------------------------------------------------------------

def preload_cuda12_libs() -> None:
    """Preload pip-installed NVIDIA CUDA 12 cublas/cudnn shared libs for ctranslate2 on Colab."""
    import ctypes
    import site

    search_dirs: List[Path] = []
    for base in site.getsitepackages() + [site.getusersitepackages()]:
        b = Path(base)
        if b.exists():
            search_dirs.extend(sorted(b.glob("nvidia/*/lib")))
    for sys_dir in (Path("/usr/local/cuda-12/lib64"), Path("/usr/local/cuda/lib64")):
        if sys_dir.exists():
            search_dirs.append(sys_dir)

    patterns = (
        "libcublasLt.so.12",
        "libcublas.so.12",
        "libcudnn.so.9",
        "libcudnn_ops.so.9",
        "libcudnn_cnn.so.9",
    )
    loaded = set()
    for pat in patterns:
        for d in search_dirs:
            cand = d / pat
            if cand.exists() and pat not in loaded:
                try:
                    ctypes.CDLL(str(cand), mode=ctypes.RTLD_GLOBAL)
                    loaded.add(pat)
                    break
                except OSError:
                    pass


def detect_gpu_profile() -> Tuple[str, int]:
    """Return (recommended_compute_type, recommended_asr_batch_size) based on GPU VRAM."""
    if not has_cuda():
        return ("int8", 1)
    try:
        import torch

        vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
        if vram_gb >= 36:      # A100 40/80 GB
            return ("float16", 48)
        if vram_gb >= 20:      # L4 22-24 GB / A10G
            return ("float16", 32)
        if vram_gb >= 12:      # T4 16 GB / P100
            return ("int8_float16", 16)
        return ("int8_float16", 8)
    except Exception:
        return (WHISPER_COMPUTE_TYPE, 16)


def load_whisper_model(
    model_name: str = WHISPER_MODEL,
    compute_type: str = "",
    asr_batch_size: int = 0,
):
    if has_cuda():
        preload_cuda12_libs()
    from faster_whisper import WhisperModel

    auto_compute, auto_batch = detect_gpu_profile()
    ct = compute_type or auto_compute
    bs = asr_batch_size if asr_batch_size > 0 else auto_batch

    if has_cuda():
        print(f"Loading faster-whisper '{model_name}' on CUDA ({ct}, batch_size={bs})...", flush=True)
        model = WhisperModel(model_name, device="cuda", compute_type=ct)
    else:
        print(f"Loading faster-whisper '{model_name}' on CPU (int8)...", flush=True)
        model = WhisperModel(model_name, device="cpu", compute_type="int8")
        bs = 1

    batched = None
    if bs > 1:
        try:
            from faster_whisper import BatchedInferencePipeline

            batched = BatchedInferencePipeline(model=model)
            print(f"BatchedInferencePipeline enabled (batch_size={bs}).", flush=True)
        except Exception as e:
            print(f"BatchedInferencePipeline unavailable ({e}); using sequential transcribe.", flush=True)
            bs = 1

    print_gpu_status("Whisper loaded")
    return model, batched, bs


def load_audio_16k_mono(path: Path):
    """Decode any audio file to 16 kHz mono float32 numpy array via ffmpeg (avoids PyAV version issues)."""
    import numpy as np

    cmd = [
        "ffmpeg",
        "-nostdin",
        "-threads",
        "2",
        "-i",
        str(path),
        "-f",
        "s16le",
        "-ac",
        "1",
        "-acodec",
        "pcm_s16le",
        "-ar",
        "16000",
        "-",
    ]
    res = subprocess.run(cmd, capture_output=True)
    if res.returncode != 0:
        err = (res.stderr.decode("utf-8", errors="replace") or "").strip().splitlines()
        raise RuntimeError(f"ffmpeg decode failed: {err[-1] if err else res.returncode}")
    return np.frombuffer(res.stdout, np.int16).flatten().astype(np.float32) / 32768.0


def run_stage2_whisper_asr(
    batch_items: List[dict],
    drive_root: Path,
    use_llm_cleanup: bool = USE_LLM_CLEANUP,
    whisper_model_name: str = WHISPER_MODEL,
    beam_size: int = WHISPER_BEAM_SIZE,
    asr_batch_size: int = 0,
    prefetch_workers: int = 4,
    gpu_workers: int = 1,
) -> None:
    """Stage 2: Multi-worker GPU Whisper ASR fed by a parallel CPU/RAM ffmpeg prefetch queue."""
    import queue
    import threading
    from concurrent.futures import ThreadPoolExecutor

    need_asr = [item for item in batch_items if not item["has_raw_vtt"]]
    if not need_asr:
        print("Stage 2 (Whisper ASR): all tracks in this batch already have raw VTTs.", flush=True)
        return

    gw = max(1, min(gpu_workers if has_cuda() else 1, len(need_asr)))
    pw = max(gw, min(prefetch_workers, len(need_asr)))
    q_size = max(pw + gw, 16)

    print(
        f"\n=== Stage 2: Multi-Language ASR (faster-whisper {whisper_model_name}, beam={beam_size}, "
        f"gpu_workers={gw}, prefetch={pw}) for {len(need_asr)} track(s) ===",
        flush=True,
    )

    # Load worker 0 first so HuggingFace model files are downloaded/cached cleanly once
    models: List = []
    batched_pipes: List = []
    bs = 1
    try:
        for w in range(gw):
            m, b, bs = load_whisper_model(whisper_model_name, asr_batch_size=asr_batch_size)
            models.append(m)
            batched_pipes.append(b)
            if gw > 1:
                print(f"  [GPU Worker {w + 1}/{gw}] ready (batch_size={bs})", flush=True)

        audio_q: "queue.Queue" = queue.Queue(maxsize=q_size)
        print_lock = threading.Lock()
        done_counter = [0]
        total_n = len(need_asr)
        SENTINEL = None

        def decode_one(idx_item):
            i, it = idx_item
            inp = it.get("asr_input_path") or it["audio_path"]
            try:
                return (i, it, load_audio_16k_mono(inp), None)
            except Exception as exc:
                return (i, it, None, exc)

        def producer():
            with ThreadPoolExecutor(max_workers=pw) as dec_pool:
                pending_futs = []
                next_submit = 0
                # Keep up to (pw + gw) decode jobs in flight, feeding bounded RAM queue
                while next_submit < total_n or pending_futs:
                    while next_submit < total_n and len(pending_futs) < pw + gw:
                        pending_futs.append(dec_pool.submit(decode_one, (next_submit, need_asr[next_submit])))
                        next_submit += 1
                    fut = pending_futs.pop(0)
                    audio_q.put(fut.result())
            for _ in range(gw):
                audio_q.put(SENTINEL)

        def gpu_consumer(worker_id: int):
            w_model = models[worker_id]
            w_batched = batched_pipes[worker_id]
            while True:
                pkt = audio_q.get()
                if pkt is SENTINEL:
                    audio_q.task_done()
                    break
                i, item, audio_np, dec_err = pkt
                t = item["track"]
                is_song = item["is_song"]
                req_lang = track_whisper_language(t)
                prompt = initial_prompt_for_language(req_lang)
                t0 = time.time()
                try:
                    if dec_err is not None:
                        raise dec_err
                    if w_batched is not None and bs > 1:
                        batched_kwargs = dict(
                            batch_size=bs,
                            language=req_lang,
                            beam_size=beam_size,
                            vad_filter=True,
                            initial_prompt=prompt,
                            no_speech_threshold=0.6,
                            compression_ratio_threshold=2.4,
                            log_prob_threshold=-1.0,
                        )
                        if is_song:
                            batched_kwargs["vad_parameters"] = {
                                "threshold": 0.15,
                                "min_silence_duration_ms": 1500,
                            }
                        segments, info = w_batched.transcribe(audio_np, **batched_kwargs)
                    else:
                        segments, info = w_model.transcribe(
                            audio_np,
                            language=req_lang,
                            beam_size=beam_size,
                            condition_on_previous_text=False,
                            vad_filter=not is_song,
                            initial_prompt=prompt,
                            no_speech_threshold=0.6,
                            compression_ratio_threshold=2.4,
                            log_prob_threshold=-1.0,
                        )
                    detected_lang = req_lang or getattr(info, "language", None) or "unknown"
                    item["detected_lang"] = detected_lang

                    raw_cues: List[Cue] = []
                    for seg in segments:
                        txt = seg.text.strip()
                        if txt:
                            raw_cues.append(Cue(start=float(seg.start), end=float(seg.end), text=txt))
                    cues = filter_cues(raw_cues, is_song=is_song)

                    # Fallback for musical/choral songs where batched VAD or strict thresholds dropped all cues
                    if not cues and w_batched is not None:
                        segments, info = w_model.transcribe(
                            audio_np,
                            language=req_lang,
                            beam_size=beam_size,
                            condition_on_previous_text=False,
                            vad_filter=False,
                            initial_prompt=prompt,
                            no_speech_threshold=0.95,
                            compression_ratio_threshold=2.6,
                            log_prob_threshold=-2.0,
                        )
                        detected_lang = req_lang or getattr(info, "language", None) or detected_lang
                        item["detected_lang"] = detected_lang
                        raw_cues = [
                            Cue(start=float(seg.start), end=float(seg.end), text=seg.text.strip())
                            for seg in segments
                            if seg.text.strip()
                        ]
                        cues = filter_cues(raw_cues, is_song=is_song)

                    if not cues:
                        item["failed"] = "no cues detected"
                        with print_lock:
                            done_counter[0] += 1
                            print(
                                f"  [W{worker_id + 1} | {done_counter[0]}/{total_n}] #{t['n']:03d} {t['t']} -> [WARN] no cues",
                                flush=True,
                            )
                        continue

                    if use_llm_cleanup:
                        target = raw_subtitle_path(drive_root, t)
                        write_vtt_atomic(target, cues, lang_note=detected_lang)
                        item["raw_vtt_path"] = target
                        item["has_raw_vtt"] = True
                    else:
                        target = subtitle_output_path(drive_root, t)
                        write_vtt_atomic(target, cues)
                        item["final_vtt_path"] = target
                        item["done"] = True

                    dur = getattr(info, "duration", 0.0) or 0.0
                    lang_prob = getattr(info, "language_probability", 0.0) or 0.0
                    with print_lock:
                        done_counter[0] += 1
                        print(
                            f"  [W{worker_id + 1} | {done_counter[0]}/{total_n}] #{t['n']:03d} {t['t']} "
                            f"| lang={detected_lang} ({lang_prob:.0%}) | {len(cues)} cues "
                            f"| audio {dur/60:.1f}m | took {time.time() - t0:.1f}s",
                            flush=True,
                        )
                except Exception as exc:
                    item["failed"] = f"ASR error: {exc}"
                    with print_lock:
                        done_counter[0] += 1
                        print(
                            f"  [W{worker_id + 1} | {done_counter[0]}/{total_n}] [ERROR] #{t['n']:03d} {t['id']}: {exc}",
                            flush=True,
                        )
                finally:
                    audio_np = None
                    temp_vocals = item.get("temp_vocals_path")
                    if temp_vocals and isinstance(temp_vocals, Path):
                        temp_vocals.unlink(missing_ok=True)
                    audio_q.task_done()

        prod_thread = threading.Thread(target=producer, daemon=True)
        prod_thread.start()

        consumer_threads = [
            threading.Thread(target=gpu_consumer, args=(w,), daemon=True)
            for w in range(gw)
        ]
        for th in consumer_threads:
            th.start()

        prod_thread.join()
        for th in consumer_threads:
            th.join()
    finally:
        free_vram(*batched_pipes, *models, label="after Stage 2 Whisper")


# ---------------------------------------------------------------------------
# Stage 3: Local 4-bit T4 LLM Multi-Language Cleanup (Qwen2.5-7B-Instruct)
# ---------------------------------------------------------------------------

def build_llm_system_prompt(lang_code: str) -> str:
    lang_name = LANG_DISPLAY_NAME.get(lang_code, lang_code or "the original")
    extra_hints = {
        "bn": (
            "Fix Bengali spelling, matras (কার/ফলা/যুক্তাক্ষর), and devotional proper nouns "
            "(শ্রী রামকৃষ্ণ, মা সারদা, স্বামী বিবেকানন্দ, কালী, শ্যামা, বেদান্ত, ভজন, কীর্তন, ধ্যান, প্রণাম, ঠাকুর)."
        ),
        "en": (
            "Fix English spelling, punctuation, capitalization, and Vedanta/Ramakrishna terminology "
            "(Sri Ramakrishna, Holy Mother Ma Sarada, Swami Vivekananda, Vedanta, Advaita, Upanishads, Bhagavad Gita, Belur Math)."
        ),
        "hi": (
            "Fix Hindi Devanagari spelling, matras, punctuation, and devotional terminology "
            "(श्री रामकृष्ण, माँ सारदा, स्वामी विवेकानन्द, वेदान्त, भजन, कीर्तन, रामचरितमानस, ध्यान, भक्ति, प्रणाम, ठाकुर)."
        ),
        "sa": (
            "Fix Sanskrit Devanagari spelling, visarga/anusvara, sandhi clarity, and shloka/stotra terminology "
            "(श्रीरामकृष्णः, वेदान्तः, उपनिषद्, भगवद्गीता, स्तोत्रम्, ध्यानम्, नमः, ॐ)."
        ),
    }.get(
        lang_code,
        "Fix spelling, punctuation, and Ramakrishna/Vedanta proper nouns in the original script.",
    )

    return (
        f"You are an expert {lang_name} proofreader for Ramakrishna Mission devotional audio subtitles "
        f"(talks, lectures, chants, bhajans, kirtans, and cultural programs).\n"
        f"Clean the ASR-generated subtitle lines below in {lang_name} (code: {lang_code}):\n"
        f"1. {extra_hints}\n"
        f"2. Remove obvious ASR hallucination loops or non-speech artifacts while preserving the authentic spoken/sung words.\n"
        f"3. CRITICAL: Keep every line in its EXACT original language ({lang_name}) and script — "
        f"do NOT translate into English or any other language, and do NOT add explanations.\n"
        f"4. CRITICAL: Output the EXACT same number of numbered lines `[1]` through `[N]` in the exact same order. "
        f"Never merge, split, skip, or add lines."
    )


def load_4bit_llm(model_name: str = LLM_MODEL):
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

    print(f"Loading 4-bit NF4 LLM '{model_name}' for subtitle cleanup...", flush=True)
    bnb_config = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_compute_dtype=torch.float16,
        bnb_4bit_use_double_quant=True,
    )
    tokenizer = AutoTokenizer.from_pretrained(model_name, trust_remote_code=False)
    model = AutoModelForCausalLM.from_pretrained(
        model_name,
        quantization_config=bnb_config,
        device_map="auto",
        torch_dtype=torch.float16,
        low_cpu_mem_usage=True,
    )
    model.eval()
    print_gpu_status("4-bit LLM loaded")
    return model, tokenizer


def parse_numbered_llm_output(output_text: str, expected_count: int) -> Optional[List[str]]:
    """Parse `[1] text` ... `[N] text` strictly matching expected_count."""
    matches: Dict[int, str] = {}
    for line in output_text.splitlines():
        m = re.match(r"^\s*\[(\d+)\]\s*(.*)$", line)
        if m:
            idx = int(m.group(1))
            if 1 <= idx <= expected_count and idx not in matches:
                matches[idx] = m.group(2).strip()
    if len(matches) != expected_count:
        return None
    return [matches[i] for i in range(1, expected_count + 1)]


def polish_cues_with_llm(
    cues: List[Cue],
    track: dict,
    lang_code: str,
    model,
    tokenizer,
    chunk_size: int = LLM_CHUNK_SIZE,
) -> Tuple[List[Cue], int, int]:
    """Proofread cues in chunks in their original language, preserving exact timestamps and cue count."""
    import torch

    polished: List[Cue] = []
    chunks_cleaned = 0
    chunks_fallback = 0

    lang_name = LANG_DISPLAY_NAME.get(lang_code, lang_code or "original")
    system_prompt = build_llm_system_prompt(lang_code)
    meta = (
        f"Title: {track.get('t', '')} | Category: {track.get('c', '')} | "
        f"Artist/Speaker: {track.get('a', '')} | Language: {lang_name} ({lang_code})"
    )

    for start_idx in range(0, len(cues), chunk_size):
        chunk = cues[start_idx: start_idx + chunk_size]
        numbered_input = "\n".join(f"[{i}] {c.text}" for i, c in enumerate(chunk, 1))
        user_msg = (
            f"Track context: {meta}\n\n"
            f"Proofread these {len(chunk)} {lang_name} subtitle lines (keep in {lang_name}, do NOT translate) "
            f"and return ONLY lines [1] to [{len(chunk)}]:\n"
            f"{numbered_input}"
        )

        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_msg},
        ]
        prompt = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
        inputs = tokenizer(prompt, return_tensors="pt").to(model.device)

        with torch.no_grad():
            generated = model.generate(
                **inputs,
                max_new_tokens=LLM_MAX_NEW_TOKENS,
                do_sample=False,
                temperature=None,
                top_p=None,
                pad_token_id=tokenizer.eos_token_id,
            )

        new_tokens = generated[0][inputs["input_ids"].shape[1]:]
        decoded = tokenizer.decode(new_tokens, skip_special_tokens=True).strip()
        parsed = parse_numbered_llm_output(decoded, len(chunk))

        if parsed is None:
            chunks_fallback += 1
            polished.extend(chunk)
        else:
            chunks_cleaned += 1
            for orig, cleaned_text in zip(chunk, parsed):
                final_text = cleaned_text if cleaned_text else orig.text
                polished.append(Cue(start=orig.start, end=orig.end, text=final_text))

        del inputs, generated
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    return polished, chunks_cleaned, chunks_fallback


def run_stage3_llm_cleanup(
    batch_items: List[dict],
    drive_root: Path,
    use_llm_cleanup: bool = USE_LLM_CLEANUP,
    llm_model_name: str = LLM_MODEL,
    chunk_size: int = LLM_CHUNK_SIZE,
) -> None:
    """Stage 3: Polish raw VTTs in their original language with 4-bit Qwen2.5-7B-Instruct, then free VRAM."""
    if not use_llm_cleanup:
        print("Stage 3 (LLM Cleanup): skipped (USE_LLM_CLEANUP=False).", flush=True)
        return

    need_polish = [
        item for item in batch_items
        if item.get("has_raw_vtt") and not item.get("done") and not item.get("failed")
    ]
    if not need_polish:
        print("Stage 3 (LLM Cleanup): no tracks pending LLM cleanup in this batch.", flush=True)
        return

    print(f"\n=== Stage 3: Multi-Language LLM Cleanup ({llm_model_name}, 4-bit NF4) for {len(need_polish)} track(s) ===", flush=True)
    model, tokenizer = load_4bit_llm(llm_model_name)
    try:
        for idx, item in enumerate(need_polish, 1):
            t = item["track"]
            raw_vtt = item["raw_vtt_path"]
            final_vtt = subtitle_output_path(drive_root, t)
            t0 = time.time()
            try:
                raw_cues, note_lang = read_vtt_with_lang(raw_vtt)
                if not raw_cues:
                    item["failed"] = "empty raw VTT"
                    continue
                lang_code = item.get("detected_lang") or note_lang or track_whisper_language(t) or "en"
                print(f"  [LLM {idx}/{len(need_polish)}] #{t['n']:03d} {t['t']} | lang={lang_code}", flush=True)
                polished_cues, ok_chunks, fb_chunks = polish_cues_with_llm(
                    raw_cues, t, lang_code, model, tokenizer, chunk_size=chunk_size
                )
                assert len(polished_cues) == len(raw_cues), "Cue count mismatch!"
                write_vtt_atomic(final_vtt, polished_cues)
                raw_vtt.unlink(missing_ok=True)
                item["final_vtt_path"] = final_vtt
                item["done"] = True
                print(
                    f"    -> {len(polished_cues)} cues polished ({ok_chunks} ok, {fb_chunks} fallback) "
                    f"in {time.time() - t0:.1f}s -> {final_vtt}",
                    flush=True,
                )
            except Exception as exc:
                item["failed"] = f"LLM error: {exc}"
                print(f"    [ERROR] LLM cleanup failed for {t['id']}: {exc}", flush=True)
    finally:
        free_vram(model, tokenizer, label="after Stage 3 LLM")


# ---------------------------------------------------------------------------
# Main Pipeline Orchestrator
# ---------------------------------------------------------------------------

def run_pipeline(
    drive_root: Path = Path(DRIVE_ROOT),
    work_dir: Path = Path(WORK_DIR),
    scope: str = SCOPE,
    categories: Sequence[str] = CATEGORIES,
    match: str = MATCH,
    limit: int = LIMIT,
    separate_vocals: bool = SEPARATE_VOCALS,
    use_llm_cleanup: bool = USE_LLM_CLEANUP,
    whisper_model: str = WHISPER_MODEL,
    beam_size: int = WHISPER_BEAM_SIZE,
    asr_batch_size: int = 0,
    prefetch_workers: int = 4,
    gpu_workers: int = 1,
    llm_model: str = LLM_MODEL,
    llm_chunk_size: int = LLM_CHUNK_SIZE,
    stage_batch_size: int = STAGE_BATCH_SIZE,
    overwrite: bool = False,
    drive_api_key: str = "",
    shard: str = "",
) -> dict:
    """Run the full resumable 3-stage pipeline in memory-safe batches."""
    mount_google_drive(DRIVE_MOUNT_POINT)
    work_dir.mkdir(parents=True, exist_ok=True)

    print_gpu_status("Startup")
    all_tracks = load_tracks(drive_root)
    api_key = load_drive_api_key(drive_root, explicit_key=drive_api_key)

    pending, total_in_scope, already_done = select_tracks(
        all_tracks=all_tracks,
        drive_root=drive_root,
        scope=scope,
        categories=categories,
        match=match,
        limit=0 if shard else limit,
        overwrite=overwrite,
    )

    if shard:
        m = re.fullmatch(r"(\d+)/(\d+)", shard.strip())
        if not m:
            raise ValueError(f"Invalid --shard '{shard}'; expected format K/N like 1/3")
        k, n = int(m.group(1)), int(m.group(2))
        if not (1 <= k <= n):
            raise ValueError(f"Invalid --shard '{shard}'; K must be between 1 and N")
        pending = [t for i, t in enumerate(pending) if i % n == (k - 1)]
        if limit and limit > 0:
            pending = pending[:limit]

    # When only Whisper is running (no Demucs / LLM VRAM swap), keep Whisper loaded for the whole run!
    if (not separate_vocals) and (not use_llm_cleanup) and pending:
        stage_batch_size = max(stage_batch_size, len(pending))

    print(
        f"\nTrack selection | scope='{scope}' | total in scope={total_in_scope} | "
        f"already done={already_done} | pending={len(pending)}"
        + (f" | shard={shard}" if shard else ""),
        flush=True,
    )
    if not pending:
        print("Nothing to do — all selected tracks already have subtitles!", flush=True)
        return {
            "total_in_scope": total_in_scope,
            "already_done": already_done,
            "processed": 0,
            "succeeded": 0,
            "succeeded_paths": [],
            "failed": [],
            "missing_audio": [],
        }

    succeeded: List[Path] = []
    failed: List[Tuple[str, str]] = []
    missing_audio: List[str] = []

    for batch_start in range(0, len(pending), stage_batch_size):
        batch_tracks = pending[batch_start: batch_start + stage_batch_size]
        batch_num = (batch_start // stage_batch_size) + 1
        total_batches = (len(pending) + stage_batch_size - 1) // stage_batch_size
        print(
            f"\n================ Batch {batch_num}/{total_batches} "
            f"({len(batch_tracks)} track(s)) ================",
            flush=True,
        )

        batch_items: List[dict] = []
        for t in batch_tracks:
            raw_vtt = raw_subtitle_path(drive_root, t)
            has_raw = use_llm_cleanup and (not overwrite) and is_nonempty_file(raw_vtt)

            audio_path: Optional[Path] = None
            is_temp_dl = False
            if not has_raw:
                audio_path, is_temp_dl = find_audio_file(t, drive_root, work_dir, drive_api_key=api_key)
                if not audio_path:
                    msg = f"#{t['n']:03d} {t['t']} ({t['c']}/{t['id']})"
                    print(f"  [SKIP] Audio not found on Drive or via API: {msg}", flush=True)
                    missing_audio.append(msg)
                    continue

            batch_items.append({
                "track": t,
                "is_song": is_song_track(t),
                "audio_path": audio_path,
                "is_temp_dl": is_temp_dl,
                "asr_input_path": audio_path,
                "temp_vocals_path": None,
                "raw_vtt_path": raw_vtt if has_raw else None,
                "has_raw_vtt": has_raw,
                "detected_lang": track_whisper_language(t),
                "final_vtt_path": None,
                "done": False,
                "failed": None,
            })

        if not batch_items:
            continue

        # Strictly sequential: Stage 1 -> free VRAM -> Stage 2 -> free VRAM -> Stage 3 -> free VRAM
        run_stage1_vocal_separation(batch_items, work_dir=work_dir, separate_vocals=separate_vocals)
        run_stage2_whisper_asr(
            batch_items,
            drive_root=drive_root,
            use_llm_cleanup=use_llm_cleanup,
            whisper_model_name=whisper_model,
            beam_size=beam_size,
            asr_batch_size=asr_batch_size,
            prefetch_workers=prefetch_workers,
            gpu_workers=gpu_workers,
        )
        run_stage3_llm_cleanup(
            batch_items,
            drive_root=drive_root,
            use_llm_cleanup=use_llm_cleanup,
            llm_model_name=llm_model,
            chunk_size=llm_chunk_size,
        )

        # Clean up any temporary API-downloaded MP3s and record stats
        for item in batch_items:
            if item.get("is_temp_dl") and item.get("audio_path"):
                Path(item["audio_path"]).unlink(missing_ok=True)
            t = item["track"]
            if item.get("done") and item.get("final_vtt_path"):
                succeeded.append(item["final_vtt_path"])
            elif item.get("failed"):
                failed.append((f"#{t['n']:03d} {t['t']} ({t['id']})", str(item["failed"])))

    summary = {
        "total_in_scope": total_in_scope,
        "already_done": already_done,
        "processed": len(pending),
        "succeeded": len(succeeded),
        "succeeded_paths": [str(p) for p in succeeded],
        "failed": failed,
        "missing_audio": missing_audio,
    }
    print("\n================ Summary ================", flush=True)
    print(
        f"In scope: {total_in_scope} | Previously done: {already_done} | "
        f"Newly generated: {len(succeeded)} | Failed: {len(failed)} | Missing audio: {len(missing_audio)}",
        flush=True,
    )
    if failed:
        print("Failed tracks:")
        for label, reason in failed:
            print(f"  - {label}: {reason}")
    if missing_audio:
        print("Missing audio tracks:")
        for label in missing_audio[:10]:
            print(f"  - {label}")
        if len(missing_audio) > 10:
            print(f"  ... and {len(missing_audio) - 10} more")
    return summary


# ---------------------------------------------------------------------------
# CLI Entrypoint
# ---------------------------------------------------------------------------

def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description="Resumable Google Colab T4 multi-language subtitle generator for rkm-library."
    )
    p.add_argument("--drive-root", default=DRIVE_ROOT, help="Path to rkm-library folder on Google Drive")
    p.add_argument("--work-dir", default=WORK_DIR, help="Local fast scratch directory for Demucs/downloads")
    p.add_argument(
        "--scope",
        default=SCOPE,
        choices=(
            "all_applicable",
            "bengali_applicable",
            "bengali_only",
            "english_only",
            "hindi_only",
            "songs_only",
            "talks_only",
        ),
        help="Which subset of tracks to process (default: all_applicable, skips only Instrumental)",
    )
    p.add_argument(
        "--categories",
        nargs="*",
        default=CATEGORIES,
        help="Optional list of category folder names to restrict to (e.g. Songs Vedanta)",
    )
    p.add_argument("--match", default=MATCH, help="Substring filter on title, artist, category, language, or ID")
    p.add_argument("--limit", type=int, default=LIMIT, help="Max pending tracks to process (0 = all)")
    p.add_argument("--fast", action="store_true", help="10x+ faster preset: large-v3-turbo, batched GPU inference, beam=1, skip Demucs & LLM cleanup")
    p.add_argument("--l4-max", action="store_true", help="Max-speed preset tuned for L4 (22 GB VRAM + 55 GB RAM): 4 parallel GPU Whisper workers, batch_size=32, 12 RAM prefetch workers, large-v3-turbo float16")
    p.add_argument("--no-separate-vocals", action="store_true", help="Disable Stage 1 Demucs vocal separation for songs")
    p.add_argument("--no-llm-cleanup", action="store_true", help="Disable Stage 3 4-bit Qwen2.5-7B-Instruct cleanup")
    p.add_argument("--whisper-model", default="", help="faster-whisper model name (default: large-v3, or large-v3-turbo with --fast/--l4-max)")
    p.add_argument("--beam-size", type=int, default=0, help="Whisper beam size (default: 5, or 1 with --fast/--l4-max)")
    p.add_argument("--asr-batch-size", type=int, default=0, help="Batched Whisper GPU batch size (0 = auto: 16 on T4, 32 on L4, 48 on A100)")
    p.add_argument("--gpu-workers", type=int, default=0, help="Concurrent Whisper GPU worker threads (default: 1, or 4 with --l4-max)")
    p.add_argument("--prefetch-workers", type=int, default=0, help="Parallel CPU/RAM ffmpeg audio prefetch workers (default: 4, or 12 with --l4-max)")
    p.add_argument("--llm-model", default=LLM_MODEL, help="HuggingFace 4-bit LLM model (default: Qwen/Qwen2.5-7B-Instruct)")
    p.add_argument("--llm-chunk-size", type=int, default=LLM_CHUNK_SIZE, help="Cues per LLM prompt chunk")
    p.add_argument("--batch-size", type=int, default=STAGE_BATCH_SIZE, help="Tracks per staged batch")
    p.add_argument("--shard", default="", help="Parallel multi-GPU shard K/N (e.g. 1/3, 2/3, 3/3)")
    p.add_argument("--overwrite", action="store_true", help="Regenerate even if <track_id>.vtt already exists")
    p.add_argument("--drive-api-key", default="", help="Optional Google Drive API key for audio download fallback")
    return p


def main() -> None:
    args = build_arg_parser().parse_args()
    fast_mode = args.fast or args.l4_max
    whisper_model = args.whisper_model or ("large-v3-turbo" if fast_mode else WHISPER_MODEL)
    beam_size = args.beam_size if args.beam_size > 0 else (1 if fast_mode else WHISPER_BEAM_SIZE)
    asr_batch_size = args.asr_batch_size if args.asr_batch_size > 0 else (32 if args.l4_max else 0)
    gpu_workers = args.gpu_workers if args.gpu_workers > 0 else (4 if args.l4_max else 1)
    prefetch_workers = args.prefetch_workers if args.prefetch_workers > 0 else (12 if args.l4_max else 4)
    separate_vocals = False if (fast_mode or args.no_separate_vocals) else True
    use_llm_cleanup = False if (fast_mode or args.no_llm_cleanup) else True
    run_pipeline(
        drive_root=Path(args.drive_root),
        work_dir=Path(args.work_dir),
        scope=args.scope,
        categories=args.categories,
        match=args.match,
        limit=args.limit,
        separate_vocals=separate_vocals,
        use_llm_cleanup=use_llm_cleanup,
        whisper_model=whisper_model,
        beam_size=beam_size,
        asr_batch_size=asr_batch_size,
        prefetch_workers=prefetch_workers,
        gpu_workers=gpu_workers,
        llm_model=args.llm_model,
        llm_chunk_size=args.llm_chunk_size,
        stage_batch_size=args.batch_size,
        overwrite=args.overwrite,
        drive_api_key=args.drive_api_key,
        shard=args.shard,
    )


if __name__ == "__main__":
    main()
