import {fileLabel,validFileId,mediaKind} from './agent-file-format.js';
import {checkFile,dataUri,decodeText} from './agent-media.js';

const block=384*1024;
export const randomId=()=>Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>n.toString(16).padStart(2,'0')).join('');
const indexId='0'.repeat(24);
const native=()=>!!window.desktop?.rust||typeof window.QuinternionAndroid?.invoke==='function';
export async function bookKey(id){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('Quinternion/chat/'+id));
  return Array.from(new Uint8Array(hash).slice(0,12),n=>n.toString(16).padStart(2,'0')).join('');
}
function bytes(text){
  const raw=atob(text),out=new Uint8Array(raw.length);
  for(let i=0;i<out.length;i++)out[i]=raw.charCodeAt(i);
  return out;
}
function typeFor(name){
  const ext=name.split('.').pop().toLowerCase();
  return ({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',
    mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',m4v:'video/mp4',pdf:'application/pdf'})[ext]||'application/octet-stream';
}
export function fileRecord(row){
  if(!row||!validFileId(row.id)||!validFileId(row.session)||!['uploads','downloads'].includes(row.kind)||
     typeof row.name!=='string'||fileLabel(row.name)!==row.name||!mediaKind(row.name)||!Number.isSafeInteger(row.size)||row.size<1)return null;
  return {id:row.id,session:row.session,name:row.name,kind:row.kind,size:row.size,at:row.at};
}
export function library(identity,invoke){
  const book=bookKey(identity);
  const call=async(action,args={})=>{
    const request={...args,book:await book,action};
    try{
      if(invoke)return await invoke(request);
      if(!window.__TAURI__?.core?.invoke)throw Error('agent.storage');
      return await window.__TAURI__.core.invoke('agent_files',{request});
    }catch(e){throw Error(String(e?.message||e));}
  };
  async function store(session,file,kind='uploads',signal){
    checkFile(file);
    const row={session,id:randomId(),name:fileLabel(file.name),kind,size:file.size,at:Date.now()};
    try{
      for(let offset=0;offset<file.size;offset+=block){
        if(signal?.aborted)throw Error('agent.cancelled');
        const data=(await dataUri(file.slice(offset,offset+block))).split(',')[1];
        await call('put',{...row,offset,data});
      }
      return row;
    }catch(e){await call('abort',row).catch(()=>{});throw e;}
  }
  async function read(row,signal){
    if(!fileRecord(row))throw Error('agent.fileMissing');
    checkFile(row);
    const chunks=[];
    for(let offset=0;offset<row.size;offset+=block){
      if(signal?.aborted)throw Error('agent.cancelled');
      const data=bytes(await call('get',{...row,offset}));
      if(data.length!==Math.min(block,row.size-offset))throw Error('agent.fileMissing');
      chunks.push(data);
    }
    return new File(chunks,row.name,{type:typeFor(row.name)});
  }
  async function list(session){
    const rows=await call('list',{session});
    return rows.map(fileRecord).filter(Boolean).sort((a,b)=>b.at-a.at);
  }
  async function find(session,query,signal){
    const term=query.toLocaleLowerCase().trim();
    if(!term||term.length>120)throw Error('agent.file');
    const rows=await list(session),matches=rows.filter(r=>r.name.toLocaleLowerCase().includes(term)).slice(0,8);
    let budget=4*1024*1024,count=0;
    for(const row of rows){
      if(matches.length===8||count>=32||signal?.aborted)break;
      if(mediaKind(row.name)!=='text'||row.size>budget)continue;
      budget-=row.size;count++;
      let text;
      try{text=await decodeText(await read(row,signal));}catch{continue;}
      const pos=text.toLocaleLowerCase().indexOf(term);
      if(matches.includes(row))row.excerpt=text.slice(0,320);
      else if(pos>=0)matches.push({...row,excerpt:text.slice(Math.max(0,pos-90),pos+term.length+130)});
    }
    return matches;
  }
  async function clipboard(){
    if(window.QuinternionAndroid){
      const {type,data}=await call('clipboard');
      return new File([bytes(data)],'image.'+type.split('/')[1],{type});
    }
    const items=await navigator.clipboard.read();
    for(const item of items){
      const type=item.types.find(t=>/^image\/(png|jpeg|webp|gif)$/.test(t));
      if(type)return new File([await item.getType(type)],'image.'+type.split('/')[1],{type});
    }
    throw Error('agent.file');
  }
  return {store,read,list,find,clipboard,call,
    folder:session=>call('folder',{session}),exportFile:row=>call('export',row),remove:row=>call('remove',row)};
}

export function conversations(files,onError){
  const catalogue=new Map(),pending=new Map();
  let last='',queue=Promise.resolve(),failed=false;
  const pinned=()=>JSON.stringify({version:1,last,items:[...catalogue.values()]});
  const write=(session,value)=>files.call('save_chat',{session,value});
  const push=fn=>queue=queue.then(fn).catch(e=>{onError(e);});
  async function load(){
    if(!native())return;
    try{
      const raw=await files.call('load_chat',{session:indexId});
      if(raw){
        const value=JSON.parse(raw);
        if(value.version!==1||!Array.isArray(value.items))throw Error('agent.storage');
        for(const item of value.items)if(validFileId(item.id)&&item.id!==indexId)catalogue.set(item.id,item);
        last=value.last;
      }
    }catch(e){failed=true;onError(e);}
  }
  function select(t){
    if(!native()||failed||last===t.id||!catalogue.has(t.id))return;
    last=t.id;
    push(()=>write(indexId,pinned()));
  }
  async function get(id){
    await queue;
    const raw=await files.call('load_chat',{session:id});
    if(!raw)throw Error('agent.fileMissing');
    const data=JSON.parse(raw);
    if(data.version!==1||data.id!==id||!Array.isArray(data.records))throw Error('agent.storage');
    return data;
  }
  function save(t,active,eager=false){
    if(!native()||failed||t.deleted)return;
    if(!t.records.length&&!t.draft&&!t.files.length&&!catalogue.has(t.id))return;
    const previous=pending.get(t.id);if(previous)clearTimeout(previous.timer);
    const at=Date.now(),item={id:t.id,title:t.records.length?t.title:t.draft.trim().slice(0,40)||t.files[0]?.name||t.title,at};
    catalogue.set(t.id,item);if(active)last=t.id;
    const commit=()=>{
      pending.delete(t.id);
      const data={version:1,id:t.id,title:t.title,draft:t.draft,model:t.model,effort:t.effort,
        fast:t.fast,rights:t.rights,mode:t.mode==='ask'?'ask':'review',scope:t.scope==='none'?'none':'near',
        files:t.files.map(x=>x.row).filter(Boolean),records:t.records};
      let value;
      try{value=JSON.stringify(data);}catch(e){onError(e);return;}
      push(async()=>{
        if(t.deleted)return;
        await write(t.id,value);
        await write(indexId,pinned());
      });
    };
    if(eager)commit();else pending.set(t.id,{commit,timer:setTimeout(commit,350)});
  }
  function flush(){
    for(const task of [...pending.values()]){clearTimeout(task.timer);task.commit();}
    return queue;
  }
  async function drop(id){
    if(!validFileId(id)||id===indexId)throw Error('agent.file');
    if(pending.has(id)){clearTimeout(pending.get(id).timer);pending.delete(id);}
    await queue;
    if(native()&&!failed&&catalogue.has(id))await files.call('delete_chat',{session:id});
    catalogue.delete(id);
    if(last===id)last='';
    if(native()&&!failed)await push(()=>write(indexId,pinned()));
  }
  return {catalogue,load,save,flush,get,select,drop,get last(){return last;}};
}
