const cache=new Map(), pending=new Map();
let bytes=0, running=0,generation=0;
const jobs=[];
const native=()=>!!window.desktop?.rust||typeof window.QuinternionAndroid?.invoke==='function';
const scope=()=>App.state.cloud?.id?JSON.stringify([App.state.id,App.state.cloud.id,App.state.cloud.device]):'';
const disk=(action,scope,hash,data)=>native()?window.__TAURI__.core.invoke('image_cache',{action,scope,hash,data}):Promise.resolve('');
export async function clearPictures(){
  generation++;jobs.length=0;pending.clear();cache.clear();bytes=0;
  return disk('clear');
}
// A missing asset is a confirmed server state. Leave the original Markdown
// and alt text intact so re-uploading identical content restores the image.
const placeholders=new WeakMap();
function present(el,src){
  placeholders.get(el)?.remove();placeholders.delete(el);
  el.hidden=false;el.onclick=null;el.removeAttribute('title');
  el.src=src;
  const insert=el.closest('.modal,.parked-dialog')?.querySelector('#picture-insert');
  if(insert)insert.disabled=false;
}
function placeholder(el,missing){
  if(!el.isConnected)return;
  const label=document.createElement(missing?'span':'button');
  label.className='picture-missing';
  label.innerHTML=N.icon('image');
  label.append(missing?'图像缺失':'点击重试');
  if(!missing){
    label.type='button';
    label.onclick=()=>{label.disabled=true;load(el)};
  }
  placeholders.get(el)?.remove();
  placeholders.set(el,label);
  el.hidden=true;el.removeAttribute('src');el.after(label);
  const insert=el.closest('.modal,.parked-dialog')?.querySelector('#picture-insert');
  if(insert&&missing)insert.disabled=true;
}
export function forgetPicture(hash){
  const id=scope(),key=id+'/'+hash;
  if(!id||!/^[a-f0-9]{64}$/.test(hash))return;
  bytes-=cache.get(key)?.length||0;
  cache.delete(key);pending.delete(key);
  if(checks?.id===id)note(checks,hash,false);
  disk('remove',id,hash).catch(()=>{});
  for(const el of document.querySelectorAll('img[data-picture="'+hash+'"]')){
    lazy.unobserve(el);placeholder(el,true);
  }
}

// Validate only cached or displayed images when the library changes. The
// watch already carries a version, so no polling or full image downloads.
let checks;
function note(state,hash,present){
  if(state.known.size>=512)state.known.delete(state.known.keys().next().value);
  state.known.set(hash,present);
}
function verify(hash){
  const state=checks;
  if(!state||state.id!==scope()||state.known.has(hash))return;
  state.queue.add(hash);
  if(state.running)return;
  state.running=true;
  setTimeout(async()=>{
    try{
      while(checks===state&&state.id===scope()&&state.queue.size){
        const hashes=[];
        for(const key of state.queue){
          hashes.push(key);state.queue.delete(key);
          if(hashes.length===100)break;
        }
        let missing;
        for(let attempt=0;attempt<3;attempt++){
          if(checks!==state||state.id!==scope())return;
          try{
            ({missing}=await Collaboration.images({op:'status',hashes}));
            break;
          }catch{
            if(attempt<2)await new Promise(done=>setTimeout(done,250*2**attempt));
          }
        }
        if(checks!==state||state.id!==scope())return;
        if(!Array.isArray(missing)){state.failed=true;return;}
        const gone=new Set(missing);
        for(const hash of hashes){
          if(gone.has(hash))forgetPicture(hash);
          else{
            note(state,hash,true);
            for(const el of document.querySelectorAll('img:not([src])[data-picture="'+hash+'"]'))load(el);
          }
        }
      }
    }catch{/* A connection error does not mean a cached image was deleted. */}
    finally{state.running=false;}
  },30);
}
export function checkPictures(supported){
  checks=supported?{id:scope(),known:new Map(),queue:new Set(),running:false}:null;
  if(!checks)return;
  for(const el of document.querySelectorAll('img[data-picture][src],img[data-picture][hidden]'))verify(el.dataset.picture);
}
export function retryChecks(){
  if(checks?.failed&&checks.id===scope())checkPictures(true);
}
async function picture(id,key,hash,live){
  const start=checks;
  let data=await disk('get',id,hash).catch(()=>'');
  if(!live())return;
  if(!data){
    const result=await Collaboration.images({op:'get',hash,reportMissing:true});
    if(!live())return;
    if(result.missing===true){
      if(start===checks)forgetPicture(hash);
      else{
        // A later watch may already describe a replacement. Do not apply an
        // obsolete miss, or leave the first render stuck without a source.
        if(checks)checks.known.delete(hash);
        verify(hash);
      }
      return;
    }
    data=result.data;
    if(typeof data!=='string'||data.length>5700000)throw Error('无效图片');
    disk('put',id,hash,data).catch(()=>{});
  }else verify(hash);
  if(start!==checks)verify(hash);
  return remember(key,prefix+data);
}
const prefix='data:image/webp;base64,';
function remember(key,value){
  if(!cache.has(key)){
    cache.set(key,value);bytes+=value.length;
    while(bytes>20*1024*1024) {
      const oldest=cache.keys().next().value;
      bytes-=cache.get(oldest).length;
      cache.delete(oldest);
    }
  }
  return value;
}
function pump(){
  while(jobs.length&&running<3){
    const {el,key,id,hash}=jobs.shift();
    if(!el.isConnected||scope()!==id)continue;
    running++;
    let task=pending.get(key);
    if(!task){
      const version=generation;
      const live=()=>version===generation&&id===scope()&&pending.get(key)===task;
      task=picture(id,key,hash,live);
      pending.set(key,task);
    }
    task.then(url=>{
      if(url&&el.isConnected&&id===scope()&&pending.get(key)===task)present(el,url);
    }).catch(()=>{if(id===scope()&&pending.get(key)===task)placeholder(el,false)})
      .finally(()=>{if(pending.get(key)===task)pending.delete(key);running--;pump()});
  }
}
export function load(el){
  const hash=el.dataset.picture;
  const id=scope();
  if(!id){el.title='连接原作品后可查看';return;}
  if(checks?.id===id&&checks.known.get(hash)===false){placeholder(el,true);return;}
  const key=id+'/'+hash;
  if(cache.has(key)){present(el,cache.get(key));verify(hash);return;}
  jobs.push({el,key,id,hash});pump();
}
const lazy=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
    if(!target.isConnected || isIntersecting)lazy.unobserve(target);
    if(isIntersecting && target.isConnected)load(target);
  }
},{rootMargin:'700px'});
export function pictures(root) {
  for(const el of root.querySelectorAll('img[data-picture]'))lazy.observe(el);
}
export function forgetPictures(root) {
  for(const el of root?.querySelectorAll('img[data-picture]')||[])lazy.unobserve(el);
}
function encode(bitmap,side,quality) {
  const scale=Math.min(1,side/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  const uri=canvas.toDataURL('image/webp',quality);
  if(!uri.startsWith(prefix))throw Error('无法压缩图片');
  return uri.slice(prefix.length);
}
export function markdown(name,hash){
  // Older servers protect the original URI from deletion only.
  const scheme=Collaboration.imageScheme||'quinternion-image:';
  return '!['+name.replace(/[\[\]\\\r\n]/g,'')+']('+scheme+hash+')';
}
export async function upload(file) {
  const id=scope();
  if(!id)throw Error('请先连接云端');
  if(!file||file.size>20*1024*1024 || !/^image\/(png|jpeg|webp|gif)$/.test(file.type))throw Error('请选择 20 MB 内的图片');
  const name=file.name.replace(/\.[a-z0-9]+$/i,'').slice(0,100)||'图片';
  const bitmap=await createImageBitmap(file);
  const original={bytes:file.size,w:bitmap.width,h:bitmap.height};
  let data,thumb;
  try {
    // A saved WebP from this shelf must keep its content identity on re-upload.
    if(file.type==='image/webp'&&file.size<=4*1024*1024&&Math.max(bitmap.width,bitmap.height)<=2560){
      const header=new DataView(await file.slice(0,21).arrayBuffer());
      if(header.byteLength===21&&header.getUint32(0)===0x52494646&&header.getUint32(8)===0x57454250&&
        header.getUint32(4,true)===file.size-8&&[0x56503820,0x5650384c].includes(header.getUint32(12))&&
        Math.ceil(header.getUint32(16,true)/2)*2+20===file.size){
        data=await new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(reader.result.split(',')[1]);
          reader.onerror=reader.onabort=()=>reject(Error('图片读取失败'));
          reader.readAsDataURL(file);
        });
      }
    }
    if(!data)data=encode(bitmap,2400,.88);
    if(data.length>5500000)data=encode(bitmap,1800,.78);
    thumb=encode(bitmap,144,.72);
  } finally {bitmap.close();}
  if (id!==scope()) throw Error('已切换作品');
  const {hash}=await Collaboration.images({op:'put',data,thumb,name,original,device:App.state.cloud.device,uploader:Presence.author('local').name});
  if(!/^[a-f0-9]{64}$/.test(hash))throw Error('图床不可用');
  if(checks?.id===id)note(checks,hash,true);
  if(id!==scope())throw Error('已切换作品');
  remember(id+'/'+hash,prefix+data);
  for(const el of document.querySelectorAll('img[hidden][data-picture="'+hash+'"]'))present(el,prefix+data);
  disk('put',id,hash,data).catch(()=>{});
  return markdown(name,hash);
}
