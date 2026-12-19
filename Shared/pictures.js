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
export function forgetPicture(hash){
  const id=scope(),key=id+'/'+hash;
  bytes-=cache.get(key)?.length||0;
  cache.delete(key);
  disk('remove',id,hash).catch(()=>{});
}
async function picture(id,key,hash,version){
  let data=await disk('get',id,hash).catch(()=>'');
  if(version!==generation||id!==scope())throw Error('已切换作品');
  if(!data){
    ({data}=await Collaboration.images({op:'get',hash}));
    if(typeof data!=='string'||data.length>5700000)throw Error('无效图片');
    if(version!==generation||id!==scope())throw Error('已切换作品');
    disk('put',id,hash,data).catch(()=>{});
  }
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
    if(!pending.has(key)){
      const version=generation;
      pending.set(key,picture(id,key,hash,version).finally(()=>{if(version===generation)pending.delete(key);}));
    }
    pending.get(key).then(url=>{
      if(el.isConnected&&id===scope())el.src=url;
    }).catch(()=>{el.classList.add('picture-missing');el.title='点击重试';el.onclick=()=>{el.onclick=null;load(el)}})
      .finally(()=>{running--;pump()});
  }
}
function load(el){
  const hash=el.dataset.picture;
  const id=scope();
  if(!id){el.title='连接原作品后可查看';return;}
  const key=id+'/'+hash;
  if(cache.has(key)){el.src=cache.get(key);return;}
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
    data=encode(bitmap,2400,.88);
    if(data.length>5500000)data=encode(bitmap,1800,.78);
    thumb=encode(bitmap,144,.72);
  } finally {bitmap.close();}
  if (id!==scope()) throw Error('已切换作品');
  const {hash}=await Collaboration.images({op:'put',data,thumb,name,original,device:App.state.cloud.device,uploader:Presence.author('local').name});
  if(!/^[a-f0-9]{64}$/.test(hash))throw Error('图床不可用');
  if(id!==scope())throw Error('已切换作品');
  remember(id+'/'+hash,prefix+data);
  disk('put',id,hash,data).catch(()=>{});
  return markdown(name,hash);
}
