"""Write good subtitles for the library on your own computer, once, for everyone.

Setup (Windows, in this repository's folder):
    py -m pip install faster-whisper nvidia-cublas-cu12 nvidia-cudnn-cu12

Try three talks first:
    py tools/make_subtitles.py --match "Vedanta" --limit 3

Then everything (stop with Ctrl+C at any time, it carries on where it left off):
    py tools/make_subtitles.py

Songs are left out, because speech models get sung words wrong. For a song, write
subs/<id>.vtt by hand from the real lyrics, then run this once to list it. To try songs
anyway, add --songs and read the result before you publish it.

Each recording becomes subs/<id>.vtt and is listed in subs/index.json.
Commit and push the subs folder, and the site shows them to anyone who turns subtitles on.
"""
import argparse, json, os, re, site, sys, tempfile, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SUBS = ROOT / "subs"
SITE = "https://sohamm10.github.io/rkm-library/"
CODE = {"English": "en", "Bengali": "bn", "Hindi": "hi", "Sanskrit": "sa"}

if sys.platform == "win32":  # let Windows find the NVIDIA libraries that pip installed
    for base in site.getsitepackages() + [site.getusersitepackages()]:
        for d in Path(base).glob("nvidia/*/bin"):
            os.add_dll_directory(str(d))
            os.environ["PATH"] = str(d) + os.pathsep + os.environ["PATH"]


def tracks():
    text = (ROOT / "tracks.js").read_text(encoding="utf-8")
    return json.loads(text[text.index("["): text.rindex("]") + 1])


def stamp(s):
    ms = round(s * 1000)
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02}.{ms % 1000:03}"


def language(t):
    if t["l"] in CODE:
        return CODE[t["l"]]
    return None  # let the model detect it


def relist():
    (SUBS / "index.json").write_text(json.dumps(sorted(f.stem for f in SUBS.glob("*.vtt"))) + "\n", encoding="utf-8")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--match", default="", help="only recordings whose title, speaker or collection has this text")
    p.add_argument("--limit", type=int, default=0, help="stop after this many")
    p.add_argument("--model", default="large-v3-turbo", help="medium or small if you run out of memory")
    p.add_argument("--lang", default="", help="force a language: en, bn, hi or sa")
    p.add_argument("--songs", action="store_true", help="also try songs and cultural programmes")
    a = p.parse_args()
    key = re.search(r"DRIVE_API_KEY\s*=\s*[\"']([^\"']+)", (ROOT / "config.js").read_text(encoding="utf-8"))
    if not key:
        sys.exit("No Drive API key in config.js")
    SUBS.mkdir(exist_ok=True)
    todo = [t for t in tracks() if not (SUBS / f"{t['id']}.vtt").exists()
            and (a.songs or t["c"] not in ("Songs", "Cultural Program"))
            and a.match.lower() in f"{t['t']} {t['a']} {t['c']}".lower()]
    todo = todo[: a.limit] if a.limit else todo
    relist()
    print(len(todo), "to do")
    if not todo:
        return

    from faster_whisper import WhisperModel
    try:
        model = WhisperModel(a.model, device="cuda", compute_type="int8_float16")
    except Exception as e:
        print("No usable NVIDIA card, using the processor (slow):", e)
        model = WhisperModel(a.model, device="cpu", compute_type="int8")

    for n, t in enumerate(todo, 1):
        print(f"[{n}/{len(todo)}] {t['t']}", flush=True)
        mp3 = Path(tempfile.gettempdir()) / "rkm-subtitle.mp3"
        try:
            url = f"https://www.googleapis.com/drive/v3/files/{t['id']}?alt=media&key={key[1]}"
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Referer": SITE})) as r, open(mp3, "wb") as f:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            song = t["c"] in ("Songs", "Cultural Program")
            segs, _ = model.transcribe(str(mp3), language=a.lang or language(t), vad_filter=not song,
                                       condition_on_previous_text=False)
            out = ["WEBVTT\n"]
            for s in segs:
                if s.text.strip():
                    out.append(f"{stamp(s.start)} --> {stamp(s.end)}\n{s.text.strip()}\n")
                print(f"\r  {stamp(s.end)[:8]}", end="", flush=True)
            print()
            (SUBS / f"{t['id']}.vtt").write_text("\n".join(out), encoding="utf-8")
        except Exception as e:
            print("  skipped:", str(e).replace(key[1], "KEY"))
            continue
        finally:
            mp3.unlink(missing_ok=True)
        relist()


if __name__ == "__main__":
    main()
