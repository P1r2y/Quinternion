'use strict';
globalThis.__qiEnglish=location.search==='?en';
// Keep both IndexedDB names stable so updates retain books and local backups.
const request=r=>new Promise((resolve,reject)=>{
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});
async function snapshot(){
  const db=await request(indexedDB.open('quinternion-mobile'));
  try {
    const tx=db.transaction(['meta','rows']);
    const [meta,rows]=await Promise.all(['meta','rows'].map(k=>request(tx.objectStore(k).getAll())));
    const state=Object.fromEntries(meta.filter(([key])=>key!=='cloud'&&key!=='team'));
    if(!state.id)throw Error('作品为空');
    for(const key of ['chapters','people','queue','story','boards','maps','trash','versions'])state[key]=[];
    for(const row of rows.sort((a,b)=>a.position-b.position))state[row.kind].push(row.value);
    const raw=new Blob([JSON.stringify(state)]);
    // Never rotate out a usable backup for one that the importer will reject.
    const limit=150*1024*1024;
    if(raw.size>limit)throw Error('archive.tooLarge');
    const zipped=await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).blob();
    if(zipped.size>limit)throw Error('archive.tooLarge');
    return zipped;
  } finally{db.close();}
}
async function archive({action,id,keep=12}){
  if(!Number.isSafeInteger(keep)||keep<1||keep>50)keep=12;
  const open=indexedDB.open('quinternion-archives',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('snapshots',{autoIncrement:true,keyPath:'id'});
  const db=await request(open);
  try {
    const blob=action==='save'?await snapshot():null;
    const tx=db.transaction('snapshots',blob?'readwrite':'readonly');
    const store=tx.objectStore('snapshots');
    if(blob){
      const at=Date.now();
      const done=new Promise((resolve,reject)=>{
        tx.oncomplete=()=>resolve(at);
        tx.onabort=()=>reject(tx.error||Error('空间不足'));
      });
      store.add({at,blob});
      const keys=store.getAllKeys();
      keys.onsuccess=()=>{for(const key of keys.result.slice(0,-keep))store.delete(key)};
      return {result:await done,bytes:blob};
    }
    if(action==='read'){
      const item=await request(store.get(id));
      return await new Response(item.blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
    }
    return (await request(store.getAll())).reverse().map(({at,blob,id})=>({at,id,bytes:blob.size}));
  }finally{db.close();}
}
onmessage=({data})=>archive(data).then(result=>postMessage(data.action==='save'?result:{result}),e=>postMessage({error:String(e.message||e)}));
