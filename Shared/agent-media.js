import {mediaKind,suffix} from './agent-file-format.js';

const MiB=1024*1024,maxText=64000;
const error=key=>{throw Error('agent.'+key)};
const allowed={text:2,office:16,image:24,pdf:7,video:192};
export function checkFile(file){
  const type=mediaKind(file.name);
  if(!type)error('fileUnsupported');
  if(!file.size||file.size>allowed[type]*MiB)error('fileLimit');
  return type;
}
export function dataUri(blob){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=reader.onabort=()=>reject(Error('agent.file'));
    reader.readAsDataURL(blob);
  });
}
export async function decodeText(file){
  const bytes=new Uint8Array(await file.arrayBuffer());
  let codec=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
  let text;
  try{text=new TextDecoder(codec,{fatal:true}).decode(bytes);}
  catch{text=new TextDecoder('gb18030').decode(bytes);}
  if(text.includes('\0'))error('fileUnsupported');
  return text;
}

// Read only text-bearing Office XML parts. No filesystem extraction, external
// relationships, HTML, embedded objects, formulas or macros are executed.
export async function officeText(file){
  const bytes=new Uint8Array(await file.arrayBuffer()),view=new DataView(bytes.buffer);
  const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
  let end=bytes.length-22;
  while(end>=Math.max(0,bytes.length-65557)&&u32(end)!==0x06054b50)end--;
  if(end<0||u32(end)!==0x06054b50||u16(end+10)>4096)error('fileUnsupported');
  const type=suffix(file.name);
  const relevant=type==='docx'?/^word\/document\.xml$/:type==='pptx'?/^ppt\/slides\/slide\d+\.xml$/:/^xl\/(?:sharedStrings|worksheets\/sheet\d+)\.xml$/;
  const parts=[];
  let total=0;
  for(let at=u32(end+16),i=0;i<u16(end+10);i++){
    if(u32(at)!==0x02014b50)error('fileUnsupported');
    const n=u16(at+28),name=new TextDecoder().decode(bytes.subarray(at+46,at+46+n));
    if(relevant.test(name)){
      const pos=u32(at+42),size=u32(at+24),packed=u32(at+20);
      if((u16(at+8)&1)||u32(pos)!==0x04034b50)error('fileUnsupported');
      total+=size;
      if(total>12*MiB||parts.length>=128)error('fileLimit');
      const start=pos+30+u16(pos+26)+u16(pos+28);
      if(start+packed>bytes.length)error('fileUnsupported');
      parts.push({name,size,method:u16(at+10),blob:file.slice(start,start+packed)});
    }
    at+=46+n+u16(at+30)+u16(at+32);
  }
  let shared=[],result='',sections=0;
  for(const part of parts.sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}))){
    let stream=part.blob.stream();
    if(part.method===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
    else if(part.method!==0)error('fileUnsupported');
    const reader=stream.getReader(),data=new Uint8Array(part.size);
    let used=0;
    try{
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        if(used+value.length>data.length)error('fileLimit');
        data.set(value,used);used+=value.length;
      }
    }finally{await reader.cancel().catch(()=>{});}
    const source=new TextDecoder().decode(data);
    if(used!==data.length||/<!DOCTYPE|<!ENTITY/i.test(source))error('fileUnsupported');
    const doc=new DOMParser().parseFromString(source,'application/xml');
    if(doc.querySelector('parsererror'))error('fileUnsupported');
    const items=(n,tag)=>Array.from(n.getElementsByTagNameNS('*',tag));
    const text=node=>items(node,'t').map(t=>t.textContent).join('');
    if(part.name==='xl/sharedStrings.xml'){shared=items(doc,'si').map(text);continue;}
    if(sections++)result+='\n\n';
    if(type==='xlsx'){
      for(const row of items(doc,'row')){
        result+=items(row,'c').map(cell=>{
          const value=items(cell,'v')[0]?.textContent??text(cell);
          return cell.getAttribute('t')==='s'?shared[Number(value)]||'':value;
        }).join('\t')+'\n';
        if(result.length>maxText)break;
      }
    }else result+=items(doc,'p').map(text).join('\n');
    if(result.length>maxText)break;
  }
  if(!result.trim())error('fileUnsupported');
  return result;
}

function capture(source,w,h,side,quality){
  if(!w||!h)error('media');
  const scale=Math.min(1,side/Math.max(w,h));
  const c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));
  const g=c.getContext('2d',{alpha:false});
  g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);
  g.drawImage(source,0,0,c.width,c.height);
  const result=c.toDataURL('image/jpeg',quality);
  c.width=c.height=0;
  if(!result.startsWith('data:image/jpeg;base64,'))error('media');
  return result;
}
function wait(video,event,signal){
  return new Promise((resolve,reject)=>{
    const done=()=>{
      clearTimeout(timeout);video.removeEventListener(event,ok);video.removeEventListener('error',bad);
      signal?.removeEventListener('abort',cancel);
    };
    const ok=()=>{done();resolve()},bad=()=>{done();reject(Error('agent.media'))};
    const cancel=()=>{done();reject(Error('agent.cancelled'))};
    const timeout=setTimeout(bad,12000);
    video.addEventListener(event,ok);video.addEventListener('error',bad);signal?.addEventListener('abort',cancel);
    if(signal?.aborted)cancel();
  });
}
async function sample(file,signal){
  const video=document.createElement('video'),url=URL.createObjectURL(file);
  video.muted=true;video.playsInline=true;video.preload='auto';
  try{
    const ready=wait(video,'loadeddata',signal);video.src=url;await ready;
    const duration=video.duration;
    if(!(duration>0&&Number.isFinite(duration)))error('media');
    const count=Math.min(12,Math.max(3,Math.ceil(duration/4)));
    const images=[];
    for(let n=0;n<count;n++){
      const at=duration*(n+.5)/count;
      const seek=wait(video,'seeked',signal);
      video.currentTime=at;await seek;
      images.push({at:+video.currentTime.toFixed(2),data:capture(video,video.videoWidth,video.videoHeight,896,.78)});
    }
    return {images,note:'Sampled '+count+' still frames from '+duration.toFixed(2)+' s. No audio. Order is chronological.'};
  }finally{
    video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);
  }
}
export async function prepareFile(row,file,signal){
  const type=checkFile(file),out={name:row.name,id:row.id,type};
  if(signal?.aborted)error('cancelled');
  if(type==='video')return {...out,...await sample(file,signal)};
  if(type==='image'){
    const source=await createImageBitmap(file).catch(()=>error('media'));
    try{
      out.images=[{data:capture(source,source.width,source.height,1920,.9)}];
      if(suffix(file.name)==='gif')out.note='Only the first frame is provided.';
    }finally{source.close();}
  }else if(type==='pdf'){
    const head=await file.slice(0,1024).text();
    if(!head.includes('%PDF-'))error('fileUnsupported');
    out.pdf=await dataUri(file.slice(0,file.size,'application/pdf'));
  }else{
    const text=type==='office'?await officeText(file):await decodeText(file);
    if(!text.trim())error('fileUnsupported');
    out.text=text.slice(0,maxText);
    if(text.length>maxText)out.note='Partial extract. Only the first '+maxText+' characters are supplied.';
  }
  return out;
}
