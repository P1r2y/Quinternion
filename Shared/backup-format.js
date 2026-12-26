import {textEdit} from './client-changes.js';

export const parts=['chapters','people','queue','story','boards','maps','trash','stats'];
export const maxBackupBytes=150*1024*1024;
const encoder=new TextEncoder();
const bytes=value=>encoder.encode(value).byteLength;
const lengths=new WeakMap();
const check=ok=>{if(!ok)throw Error('backup.invalid')};
const checkSize=n=>{if(n>maxBackupBytes)throw Error('backup.large')};
function versionSize(v){
  const cached=lengths.get(v);
  if(cached&&cached.text===v.text&&cached.title===v.title)return cached.bytes;
  const n=bytes(JSON.stringify(v));
  lengths.set(v,{text:v.text,title:v.title,bytes:n});return n;
}
// Newest first for both limits, chronological order on disk. Never mutate a
// record or truncate the text of an individual snapshot to meet a byte cap.
export function selectHistory(list,perChapter=0,maxMB=0){
  if(!perChapter&&!maxMB)return list;
  const counts=new Map(),keep=[];
  let used=0;
  for(let i=list.length-1;i>=0;i--){
    const v=list[i],n=counts.get(v.chapterId)||0;
    if(perChapter&&n>=perChapter)continue;
    if(maxMB&&(used+=versionSize(v))>maxMB*1e6)break;
    keep.push(v);counts.set(v.chapterId,n+1);
  }
  return keep.reverse();
}
export function historyBytes(list){
  return list.reduce((n,v)=>n+versionSize(v),0);
}
export function backupOptions(settings){
  const fields=['backup.format','backup.history','backup.perChapter','backup.historyMB','backup.include'];
  return Object.fromEntries(fields.map(k=>[k,settings[k]]));
}
// The worker must never receive a collaboration token or a cloud shadow.
export function bookSnapshot(state){
  const {cloud,team,backupInfo,...snapshot}=state;
  return snapshot;
}
export function selectBook(state,options){
  const book=bookSnapshot(state),included=new Set(options['backup.include']||parts);
  included.add('chapters');
  const omitted=parts.filter(key=>!included.has(key));
  for(const key of omitted)book[key]=key==='stats'?{}:[];
  if(omitted.length){
    const clean=row=>{
      const next={...row};
      if(Array.isArray(row.links))next.links=row.links.filter(link=>included.has(link.kind));
      if(Array.isArray(row.pins))next.pins=row.pins.map(clean);
      return next;
    };
    for(const key of ['chapters','people','story','queue','maps','boards'])book[key]=book[key].map(clean);
    book.trash=book.trash.filter(t=>included.has(t.kind)).map(t=>({...t,items:t.items.map(clean)}));
    if(!included.has('maps')||!included.has('boards')){
      book.prefs={...book.prefs};
      if(!included.has('maps'))delete book.prefs.mapViews;
      if(!included.has('boards'))delete book.prefs.boardViews;
    }
  }
  const history=options['backup.history'];
  let versions=state.versions;
  if(!included.has('trash')){
    const active=new Set(book.chapters.map(c=>c.id));
    versions=versions.filter(v=>active.has(v.chapterId));
  }
  book.versions=history==='none'?[]:selectHistory(versions,
    history==='count'?options['backup.perChapter']:0,history==='size'?options['backup.historyMB']:0);
  if(book.versions.length!==state.versions.length||history==='none')omitted.push('versions');
  if(omitted.length)book.backupInfo={omitted};
  return book;
}
// A .qbook contains one gzip stream with a versioned JSON envelope. The
// latest text is always present. Each older version is either a full string
// or one reversible replacement relative to the next text in that chapter.
export function pack(book){
  const recent=new Map(book.chapters.map(c=>[c.id,c.text]));
  const versions=new Array(book.versions.length);
  for(let i=versions.length-1;i>=0;i--){
    const {text,...fields}=book.versions[i],current=recent.get(fields.chapterId);
    let payload=text;
    if(text===current)payload=null;
    else if(typeof current==='string'){
      const edit=textEdit(current,text);
      // Even a fully escaped UTF-16 unit occupies at most six JSON bytes.
      // Small edits do not require serializing the whole chapter again.
      if(edit.insert.length*6+64<text.length||bytes(JSON.stringify(edit))<bytes(JSON.stringify(text)))payload=edit;
    }
    versions[i]=[fields,payload];
    recent.set(fields.chapterId,text);
  }
  return {format:'Quinternion',version:1,book:{...book,versions}};
}
function boundary(s,i){
  return Number.isSafeInteger(i)&&i>=0&&i<=s.length&&
    !(i&&i<s.length&&/[\uD800-\uDBFF]/.test(s[i-1])&&/[\uDC00-\uDFFF]/.test(s[i]));
}
export function unpack(envelope){
  check(envelope?.format==='Quinternion'&&envelope.version===1);
  const book=envelope.book;
  check(Array.isArray(book?.chapters)&&Array.isArray(book.versions));
  const recent=new Map(book.chapters.map(c=>[c.id,c.text]));
  const versions=new Array(book.versions.length);
  // Compressed history may expand far beyond the size of its envelope.
  let expanded=bytes(JSON.stringify({...book,versions:[]}));
  for(let i=versions.length-1;i>=0;i--){
    const row=book.versions[i];
    check(Array.isArray(row)&&row.length===2);
    const [fields,payload]=row;
    check(typeof fields?.chapterId==='string'&&!Object.hasOwn(fields,'text'));
    let text=payload;
    if(typeof text!=='string'){
      const current=recent.get(fields.chapterId);
      check(typeof current==='string');
      if(payload===null)text=current;
      else{
        const {from,to,insert}=payload;
        check(typeof insert==='string'&&boundary(current,from)&&boundary(current,to)&&from<=to);
        checkSize(expanded+current.length-(to-from)+insert.length);
        text=current.slice(0,from)+insert+current.slice(to);
      }
    }
    versions[i]={...fields,text};
    expanded+=versionSize(versions[i])+1;checkSize(expanded);
    recent.set(fields.chapterId,text);
  }
  return {...book,versions};
}
async function collect(stream,measure){
  let size=0;
  let keep=!measure||measure==='preview';
  const reader=stream.getReader(),chunks=[];
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;checkSize(size);
      if(keep&&measure==='preview'&&size>8*1024*1024){chunks.length=0;keep=false;}
      if(keep)chunks.push(value);
    }
  }catch(error){await reader.cancel().catch(()=>{});throw error}
  finally{reader.releaseLock()}
  return {size,blob:keep?new Blob(chunks):null};
}
export async function encodeBackup(state,options,measure=false){
  const book=selectBook(state,options),packed=options['backup.format']==='qbook';
  const summary={kept:book.versions.length,total:state.versions.length,history:historyBytes(book.versions),
    omitted:book.backupInfo?.omitted||[]};
  if(!packed){
    const content=JSON.stringify(book),size=bytes(content);checkSize(size);
    return {...summary,size,content:measure?null:content};
  }
  if(typeof CompressionStream==='undefined')throw Error('backup.unsupported');
  checkSize(bytes(JSON.stringify({...book,versions:[]}))+summary.history+summary.kept);
  const raw=new Blob([JSON.stringify(pack(book))]);
  checkSize(raw.size);
  const output=await collect(raw.stream().pipeThrough(new CompressionStream('gzip')),measure);
  return {...summary,size:output.size,blob:output.blob};
}
export async function decodeBackup(file){
  checkSize(file.size);
  const header=new Uint8Array(await file.slice(0,2).arrayBuffer());
  let data;
  if(header[0]===31&&header[1]===139){
    if(typeof DecompressionStream==='undefined')throw Error('backup.unsupported');
    const {blob}=await collect(file.stream().pipeThrough(new DecompressionStream('gzip')),false);
    const value=JSON.parse(await blob.text());
    // Android also keeps a gzip copy of a regular JSON snapshot.
    data=value?.format==null&&value?.version===1?value:unpack(value);
  }else data=JSON.parse(await file.text());
  check(data&&typeof data==='object'&&!Array.isArray(data));
  check(data.prefs==null||typeof data.prefs==='object'&&!Array.isArray(data.prefs));
  const omitted=Array.isArray(data.backupInfo?.omitted)?data.backupInfo.omitted.filter(k=>parts.includes(k)||k==='versions'):[];
  delete data.backupInfo;
  data.cloud=null;data.team=null;
  return {book:data,omitted};
}
