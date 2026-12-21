// The original 38-class PlantVillage model runs only after a farmer requests a scan.
// Check both downloaded binaries before any inference. The provider sees no photo.
import * as ort from 'onnxruntime-web/wasm';
import wasmLoader from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url';

let session;
async function checked(url, expected) {
  const r = await fetch(url,{cache:'force-cache',credentials:'omit',referrerPolicy:'no-referrer'});
  if (!r.ok) throw Error('model');
  const bytes = await r.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  if (Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('') !== expected) throw Error('model');
  return bytes;
}
async function load() {
  const [binary, model] = await Promise.all([
    checked('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.wasm','71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4'),
    checked('https://huggingface.co/onnx-community/mobilenet_v2_1.0_224-plant-disease-identification-ONNX/resolve/95110a1ffcc188d1b5a36524d52e303e40c2403d/onnx/model.onnx','c209f96f0a87a265b0ff6765c2e84d48038a7d8b8692d7629445b4513c344eb7')
  ]);
  ort.env.wasm.numThreads=1;
  ort.env.wasm.wasmPaths={mjs:new URL(wasmLoader,location.href).href};
  ort.env.wasm.wasmBinary=binary;
  return ort.InferenceSession.create(model,{executionProviders:['wasm']});
}
export async function leaf(file,slot,note) {
  const bitmap=await createImageBitmap(file);
  const size=Math.min(bitmap.width,bitmap.height);
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=224;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(bitmap,(bitmap.width-size)/2,(bitmap.height-size)/2,size,size,0,0,224,224);
  bitmap.close();
  const data=ctx.getImageData(0,0,224,224).data;
  const n=224*224,pixels=new Float32Array(3*n);
  for(let i=0;i<n;i++) for(let c=0;c<3;c++) {
    pixels[c*n+i]=(data[4*i+c]/255-[.485,.456,.406][c])/[.229,.224,.225][c];
  }
  const net=await (session??=load().catch(e=>{session=null;throw e}));
  const output=await net.run({pixel_values:new ort.Tensor('float32',pixels,[1,3,224,224])});
  const logits=Array.from(output[net.outputNames[0]].data);
  const max=Math.max(...logits),scores=logits.map(x=>Math.exp(x-max)),sum=scores.reduce((a,b)=>a+b,0);
  const predictions=scores.map((s,index)=>({index,confidence:s/sum})).sort((a,b)=>b.confidence-a.confidence).slice(0,3);
  return JSON.stringify({slot,note,predictions,jpeg:canvas.toDataURL('image/jpeg',.82).split(',')[1]});
}
