import { createHash } from 'node:crypto';
import { defaults } from './runtime.mjs';

export const imageScheme = 'quinternion-image:';

// Work from the same immutable record values as sync. A page contains only
// location labels, never chapter bodies or a copy of a historical revision.
const pageSize=32;
const order=['chapters','people','queue','story','boards','pins','title','trash','versions'];
function references(book,keys,hash,entry,last,offset) {
  const needle=imageScheme+hash;
  const digest=createHash('sha256').update(JSON.stringify([hash,entry,last]));
  const items=[];
  let total=0;
  const short=s=>typeof s==='string'?s.slice(0,100):'';
  function record(kind,row,trashId) {
    function search(value,field,part='',slot,property){
      if(typeof value==='string'){
        let pos=value.indexOf(needle);
        if(pos<0)return;
        let line=1,start=0;
        while(pos!==-1){
          const end=value.indexOf('\n',start);
          if(end>=0&&end<pos){line++;start=end+1;continue;}
          const from=pos;
          let count=0;
          do{count++;pos=value.indexOf(needle,pos+needle.length);}
          while(pos!==-1&&(end===-1||pos<end));
          const hit={kind,id:row.id,title:short(row.title||row.name||book['chapters/'+row.chapterId]?.title),
            field:short(field),part,slot,property,trash:!!trashId,trashId,line,from,count};
          if(kind==='versions'){hit.at=row.at;hit.chapterId=row.chapterId;}
          if(kind==='story'&&row.date)hit.date=short(row.date);
          digest.update(JSON.stringify(hit));
          if(total>=offset&&items.length<pageSize)items.push(hit);
          total++;
        }
      }else if(Array.isArray(value)){
        value.forEach((child,i)=>search(child,field,short(child?.key)||String(i+1),i));
      }else if(value&&typeof value==='object'){
        for(const key of Object.keys(value))search(value[key],field,part,slot,short(key));
      }
    }
    for(const key of Object.keys(row))search(row[key],key);
  }
  // Keep an identical order across restarts and when unrelated records change.
  const buckets=Object.fromEntries(order.map(kind=>[kind,[]]));
  for(const key of keys){
    const kind=key.split('/')[0];
    buckets[kind]?.push(key);
  }
  for(const kind of order){
    const list=buckets[kind];
    if(kind==='versions')list.sort((a,b)=>book[b].at-book[a].at||a.localeCompare(b));
    for(const key of list){
      const row=book[key];
      if(kind==='trash')for(const item of row.items)record(row.kind,item,row.id);
      else if(kind==='title')record(kind,{title:row});
      else record(kind,row);
    }
  }
  return {items,total,last,offset,previous:offset?Math.max(0,offset-pageSize):null,next:offset+pageSize<total?offset+pageSize:null,
    confirmation:digest.digest('hex')};
}

// Images live outside the manuscript and its revision log, but share its
// authentication, database transaction support and backup lifecycle.
function webp(data, limit, side, fail) {
  if (typeof data !== 'string' || data.length > Math.ceil(limit / 3) * 4) fail(413);
  const buf = Buffer.from(data, 'base64');
  if (buf.length > limit) fail(413);
  if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' ||
      buf.readUInt32LE(4) !== buf.length - 8 || buf.toString('ascii', 8, 12) !== 'WEBP') fail(422);
  let w, h;
  switch (buf.toString('ascii',12,16)) {
    case 'VP8 ':
      if (buf.readUIntBE(23, 3) !== 0x9d012a) fail(422);
      w = buf.readUInt16LE(26) & 16383;
      h = buf.readUInt16LE(28) & 16383;
      break;
    case 'VP8L': {
      if (buf[20] !== 0x2f) fail(422);
      const info = buf.readUInt32LE(21);
      w = 1 + (info & 16383);
      h = 1 + ((info >>> 14) & 16383);
      break;
    }
    case 'VP8X':
      if (buf[20] & 2) fail(422);
      w = buf.readUIntLE(24,3) + 1;
      h = buf.readUIntLE(27,3) + 1;
      break;
    default: fail(422);
  }
  if (!w || !h || w > side || h > side) fail(422);
  return { buf, w, h };
}

export function imageStore(db, fail, displayName, readBook, imageRows) {
  db.exec('CREATE TABLE IF NOT EXISTS pictures(seq INTEGER PRIMARY KEY, hash TEXT UNIQUE NOT NULL, name TEXT, w INTEGER, h INTEGER, bytes INTEGER, thumb TEXT, content BLOB NOT NULL)');
  db.exec(`CREATE TABLE IF NOT EXISTS picture_uploads(
    seq INTEGER PRIMARY KEY, hash TEXT NOT NULL REFERENCES pictures(hash), name TEXT NOT NULL,
    author TEXT NOT NULL, at INTEGER NOT NULL, originalBytes INTEGER, originalW INTEGER, originalH INTEGER,
    merged INTEGER NOT NULL DEFAULT 0
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS upload_hash ON picture_uploads(hash,seq); CREATE INDEX IF NOT EXISTS upload_parent ON picture_uploads(merged,seq)');
  const get = db.prepare('SELECT content FROM pictures WHERE hash=?');
  const exists = db.prepare('SELECT coalesce(bytes,length(content)) AS bytes FROM pictures WHERE hash=?');
  const record = db.prepare('INSERT INTO picture_uploads(hash,name,author,at,originalBytes,originalW,originalH) VALUES(?,?,?,?,?,?,?)');
  const history=db.prepare('SELECT name,author,at,seq,originalBytes,originalW,originalH FROM picture_uploads WHERE hash=? AND (seq=? OR merged=?) AND seq<? ORDER BY seq DESC LIMIT 51');
  const grouped=db.prepare('SELECT COUNT(*) AS n FROM picture_uploads WHERE merged=?');
  const duplicates=db.prepare('SELECT COUNT(*)-COUNT(DISTINCT hash) AS n FROM picture_uploads WHERE merged=0');
  const merge=db.prepare(`WITH keep AS MATERIALIZED (SELECT hash,max(seq) AS entry FROM picture_uploads GROUP BY hash)
    UPDATE picture_uploads AS u SET merged=keep.entry FROM keep
    WHERE keep.hash=u.hash AND keep.entry<>u.seq AND u.merged<>keep.entry`);
  const active=db.prepare('SELECT seq,name,at,author FROM picture_uploads WHERE hash=? AND seq=? AND merged=0');
  const remove=db.prepare('DELETE FROM picture_uploads WHERE hash=? AND (seq=? OR merged=?)');
  const other=db.prepare('SELECT 1 FROM picture_uploads WHERE hash=? AND merged=0 AND seq<>? LIMIT 1');
  const drop=db.prepare('DELETE FROM pictures WHERE hash=?');
  const list = db.prepare(`SELECT u.*,p.w,p.h,length(p.content) AS size,p.thumb FROM picture_uploads u
    JOIN pictures p ON p.hash=u.hash WHERE u.merged=0 AND u.seq<? AND
    (?='' OR instr(lower(u.name),lower(?)) OR instr(lower(u.author),lower(?)) OR
      EXISTS(SELECT 1 FROM picture_uploads a WHERE a.merged=u.seq AND
        (instr(lower(a.name),lower(?)) OR instr(lower(a.author),lower(?)))))
    ORDER BY u.seq DESC LIMIT 25`);
  const usage = db.prepare('SELECT coalesce(sum(coalesce(bytes,length(content))),0) AS galleryBytes,count(*) AS galleryCount FROM pictures').get();
  const insert = db.prepare('INSERT INTO pictures(hash,name,w,h,bytes,thumb,content) VALUES(?,?,?,?,?,?,?)');
  function handle({ op, data, thumb, name, hash, before, query='', device, uploader, original, seq, count,
    confirmation,offset=0,hashes,reportMissing },limits=defaults,reserve=()=>{}) {
    const cursor=Number.isSafeInteger(before)?before:Number.MAX_SAFE_INTEGER;
    if (op === 'list') {
      if(typeof query!=='string'||query.length>120)fail(422);
      const items = list.all(cursor,query,query,query,query,query);
      const more = items.length > 24;
      if (more) items.pop();
      for(const row of items)row.count=1+grouped.get(row.seq).n;
      return {items, next:more ? items.at(-1).seq : null,version:handle.version,duplicates:duplicates.get().n,imageScheme,referencePreview:true};
    }
    if(op==='merge') {
      const merged=duplicates.get().n;
      if(merged){reserve({merged,version:handle.version+1});merge.run();handle.version++;}
      return {merged,version:handle.version};
    }
    if(op==='status'){
      if(!Array.isArray(hashes)||hashes.length>100||hashes.some(h=>typeof h!=='string'||!/^[a-f0-9]{64}$/.test(h)))fail(422);
      return {missing:hashes.filter(h=>!exists.get(h)),version:handle.version};
    }
    if(op==='history'||op==='references'||op==='delete') {
      if(!Number.isSafeInteger(seq)||seq<1||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))fail(422);
      const entry=active.get(hash,seq);
      if(!entry&&op!=='history')return {stale:true};
      if(!entry)fail(404);
      if(op==='history'){
        const items=history.all(hash,seq,seq,cursor);
        const more=items.length>50;
        if(more)items.pop();
        return {items,next:more?items.at(-1).seq:null};
      }
      if(count!==1+grouped.get(seq).n)return {stale:true};
      const last=!other.get(hash,seq);
      if(!Number.isSafeInteger(offset)||offset<0)fail(422);
      // No await between the reference check and the transaction. A peer may
      // have changed references or removed another upload since the dialog opened.
      const review=references(readBook(),imageRows,hash,entry,last,op==='references'?offset:0);
      if(op==='references'){
        if(offset&&offset>=review.total)return references(readBook(),imageRows,hash,entry,last,0);
        return review;
      }
      if(confirmation!==undefined&&confirmation!==review.confirmation)return {changed:true,...review};
      // A legacy client cannot display the affected positions.
      if(last&&review.total&&!confirmation)return {blocked:true,...review};
      reserve({removed:true,last,version:handle.version+1});
      const released=last?exists.get(hash).bytes:0;
      db.exec('BEGIN IMMEDIATE');
      try {
        remove.run(hash,seq,seq);
        if(last)drop.run(hash);
        db.exec('COMMIT');
      } catch(e){db.exec('ROLLBACK');throw e;}
      if(last){usage.galleryBytes-=released;usage.galleryCount--;}
      return {removed:true,last,version:++handle.version};
    }
    if (op === 'get') {
      if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) fail(422);
      const row = get.get(hash);
      if(!row&&reportMissing===true)return {missing:true};
      if (!row) fail(404);
      return {data:Buffer.from(row.content.buffer,row.content.byteOffset,row.content.byteLength).toString('base64')};
    }
    if (op !== 'put' || typeof name !== 'string' || name.length > 120) fail(422);
    if(!limits.galleryBytes)fail(413,'galleryBytes');
    const {buf,w,h} = webp(data,limits.fileBytes,2560,code=>fail(code,code===413?'fileBytes':undefined));
    const key = createHash('sha256').update(buf).digest('hex');
    const author=displayName(device)||(typeof uploader==='string'&&uploader.trim().slice(0,40))||'作者';
    const valid = v=>Number.isSafeInteger(v)&&v>0&&v<=100000000?v:null;
    const at=Date.now();
    const reply={hash:key,w,h,at,author,size:buf.length,version:handle.version+1,imageScheme};
    let added=0;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!exists.get(key)) {
        if(limits.galleryCount&&usage.galleryCount>=limits.galleryCount)fail(413,'galleryCount');
        const small = webp(thumb, 64 * 1024, 192, fail);
        const bytes = buf.length + small.buf.length;
        if(usage.galleryBytes+bytes>limits.galleryBytes)fail(413,'galleryBytes');
        insert.run(key,name,w,h,bytes,small.buf.toString('base64'),buf);
        added=bytes;
      }
      reserve(reply);
      record.run(key,name,author,at,valid(original?.bytes),valid(original?.w),valid(original?.h));
      db.exec('COMMIT');
      if(added){usage.galleryBytes+=added;usage.galleryCount++;}
      handle.version++;
    } catch(e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return reply;
  }
  handle.usage=()=>({...usage});
  handle.version=Date.now();
  return handle;
}
