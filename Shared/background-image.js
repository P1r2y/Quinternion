// Backgrounds belong to the local profile. Only a generated filename goes in
// setting.json. Never pass a user-supplied path, URL or CSS to the renderer.
import {dataUri} from './agent-media.js';

const MiB=1024*1024,maxBytes=4*MiB;
export const imageKey='appearance.backgroundImage';
export const fileTypes='image/jpeg,image/png,image/webp';
export function imageSize(width,height,mobile){
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||
      Math.max(width,height)>16384||width*height>64e6)throw Error('图片过大');
  const scale=Math.min(1,(mobile?2048:2560)/Math.max(width,height),Math.sqrt(4.2e6/(width*height)));
  return [width,height].map(n=>Math.max(1,Math.round(n*scale)));
}
async function nameFor(blob){
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()));
  return 'qi-bg-'+Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')+'.webp';
}
async function withImage(blob,process){
  const url=URL.createObjectURL(blob),image=new Image();
  try{
    await new Promise((resolve,reject)=>{
      image.onload=resolve;image.onerror=()=>reject(Error('图片无效'));image.src=url;
    });
    return await process(image);
  }finally{URL.revokeObjectURL(url);}
}
export async function prepareBackground(file,mobile){
  if(!file.size||file.size>20*MiB)throw Error('请选择 20 MB 内的图片');
  if(!fileTypes.split(',').includes(file.type))throw Error('请选择 JPG、PNG 或 WebP 图片');
  const blob=await withImage(file,async image=>{
    const [w,h]=imageSize(image.naturalWidth,image.naturalHeight,mobile);
    const bitmap=await createImageBitmap(file,{resizeWidth:w,resizeHeight:h,resizeQuality:'high'})
      .catch(()=>{throw Error('图片无效')});
    const canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    try{
      const ctx=canvas.getContext('2d');
      if(!ctx)throw Error('无法压缩图片');
      ctx.drawImage(bitmap,0,0,w,h);
      const encode=q=>new Promise(resolve=>canvas.toBlob(resolve,'image/webp',q));
      let result=await encode(.9);
      if(result?.size>maxBytes)result=await encode(.75);
      if(!result?.size||result.type!=='image/webp'||result.size>maxBytes)throw Error('无法压缩图片');
      return result;
    }finally{bitmap.close();canvas.width=canvas.height=0;}
  });
  return {name:await nameFor(blob),blob};
}

// The web preview has no native settings directory. Keep a single binary
// blob here, outside the manuscript store and the tiny JSON mirror.
async function previewImage(blob){
  const cache=await caches.open('quinternion-background-v1'),key='/profile/background.webp';
  if(blob===undefined)return (await cache.match(key))?.blob();
  if(blob)await cache.put(key,new Response(blob));else await cache.delete(key);
}
export async function readBackground(name,nativeCall){
  if(!name)return null;
  let blob;
  if(nativeCall){
    const base64=await nativeCall('options_image',name);
    if(base64&&base64.length<=Math.ceil(maxBytes/3)*4){
      // Avoid building a multi-million-element string array on older WebViews.
      let bytes;
      if(Uint8Array.fromBase64)bytes=Uint8Array.fromBase64(base64);
      else{
        const raw=atob(base64);
        bytes=new Uint8Array(raw.length);
        for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
      }
      blob=new Blob([bytes],{type:'image/webp'});
    }
  }else blob=await previewImage();
  if(!blob||blob.size>maxBytes||await nameFor(blob)!==name)throw Error('背景图片不可用');
  await withImage(blob,image=>{
    const w=image.naturalWidth,h=image.naturalHeight;
    if(!w||!h||Math.max(w,h)>2560||w*h>4.21e6)throw Error('图片无效');
  });
  return {name,blob};
}
export async function writeBackground(asset,nativeCall){
  if(nativeCall)return asset?(await dataUri(asset.blob)).split(',')[1]:null;
  await previewImage(asset?.blob||null);
}
