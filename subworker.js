/* Runs a Whisper speech model on the listener's device. Nothing is sent to a server. */
import{pipeline,env}from'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
env.allowLocalModels=false;
let asr=null,which='';
const got={};
const progress=p=>{if(p.status!=='progress'||!p.total)return;got[p.file]=[p.loaded,p.total];let a=0,b=0;for(const[x,y]of Object.values(got)){a+=x;b+=y}if(b>1e6)postMessage({type:'load',pct:Math.min(99,Math.round(a/b*100))})};
onmessage=async e=>{const{audio,language,model}=e.data;try{
  if(which!==model){await asr?.dispose?.();asr=await pipeline('automatic-speech-recognition','onnx-community/whisper-'+model,{dtype:'q8',device:'wasm',progress_callback:progress});which=model}
  const r=await asr(audio,{language,task:'transcribe',return_timestamps:true,no_repeat_ngram_size:6});
  postMessage({type:'text',chunks:r.chunks||[]})
}catch(x){postMessage({type:'error',message:String(x&&x.message||x).slice(0,160)})}};
