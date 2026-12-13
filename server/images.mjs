import { createHash } from 'node:crypto';

export const imageScheme = 'quinternion-image:';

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

export function imageStore(db, fail, displayName) {
  db.exec('CREATE TABLE IF NOT EXISTS pictures(seq INTEGER PRIMARY KEY, hash TEXT UNIQUE NOT NULL, name TEXT, w INTEGER, h INTEGER, bytes INTEGER, thumb TEXT, content BLOB NOT NULL)');
  db.exec(`CREATE TABLE IF NOT EXISTS picture_uploads(
    seq INTEGER PRIMARY KEY, hash TEXT NOT NULL REFERENCES pictures(hash), name TEXT NOT NULL,
    author TEXT NOT NULL, at INTEGER NOT NULL, originalBytes INTEGER, originalW INTEGER, originalH INTEGER,
    merged INTEGER NOT NULL DEFAULT 0
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS upload_hash ON picture_uploads(hash,seq); CREATE INDEX IF NOT EXISTS upload_parent ON picture_uploads(merged,seq)');
  const get = db.prepare('SELECT content FROM pictures WHERE hash=?');
  const exists = db.prepare('SELECT hash FROM pictures WHERE hash=?');
  const record = db.prepare('INSERT INTO picture_uploads(hash,name,author,at,originalBytes,originalW,originalH) VALUES(?,?,?,?,?,?,?)');
  const history=db.prepare('SELECT name,author,at,seq,originalBytes,originalW,originalH FROM picture_uploads WHERE hash=? AND (seq=? OR merged=?) AND seq<? ORDER BY seq DESC LIMIT 51');
  const grouped=db.prepare('SELECT COUNT(*) AS n FROM picture_uploads WHERE merged=?');
  const duplicates=db.prepare('SELECT COUNT(*)-COUNT(DISTINCT hash) AS n FROM picture_uploads WHERE merged=0');
  const merge=db.prepare(`WITH keep AS MATERIALIZED (SELECT hash,max(seq) AS entry FROM picture_uploads GROUP BY hash)
    UPDATE picture_uploads AS u SET merged=keep.entry FROM keep
    WHERE keep.hash=u.hash AND keep.entry<>u.seq AND u.merged<>keep.entry`);
  const active=db.prepare('SELECT 1 FROM picture_uploads WHERE hash=? AND seq=? AND merged=0');
  const remove=db.prepare('DELETE FROM picture_uploads WHERE hash=? AND (seq=? OR merged=?)');
  const other=db.prepare('SELECT 1 FROM picture_uploads WHERE hash=? AND merged=0 AND seq<>? LIMIT 1');
  // Existing manuscripts and older clients use the original image URI.
  const referenced=db.prepare('SELECT 1 FROM records WHERE instr(value,?)>0 LIMIT 1');
  const drop=db.prepare('DELETE FROM pictures WHERE hash=?');
  const list = db.prepare(`SELECT u.*,p.w,p.h,length(p.content) AS size,p.thumb FROM picture_uploads u
    JOIN pictures p ON p.hash=u.hash WHERE u.merged=0 AND u.seq<? AND
    (?='' OR instr(lower(u.name),lower(?)) OR instr(lower(u.author),lower(?)))
    ORDER BY u.seq DESC LIMIT 25`);
  const total = db.prepare('SELECT coalesce(sum(bytes),0) AS used FROM pictures');
  const insert = db.prepare('INSERT INTO pictures(hash,name,w,h,bytes,thumb,content) VALUES(?,?,?,?,?,?,?)');
  function handle({ op, data, thumb, name, hash, before, query='', device, uploader, original, seq, count }) {
    const cursor=Number.isSafeInteger(before)?before:Number.MAX_SAFE_INTEGER;
    if (op === 'list') {
      if(typeof query!=='string'||query.length>120)fail(422);
      const items = list.all(cursor,query,query,query);
      const more = items.length > 24;
      if (more) items.pop();
      for(const row of items)row.count=1+grouped.get(row.seq).n;
      return {items, next:more ? items.at(-1).seq : null,version:handle.version,duplicates:duplicates.get().n,imageScheme};
    }
    if(op==='merge') {
      const merged=duplicates.get().n;
      if(merged){merge.run();handle.version++;}
      return {merged,version:handle.version};
    }
    if(op==='history'||op==='delete') {
      if(!Number.isSafeInteger(seq)||seq<1||typeof hash!=='string'||!active.get(hash,seq))fail(404);
      if(op==='history'){
        const items=history.all(hash,seq,seq,cursor);
        const more=items.length>50;
        if(more)items.pop();
        return {items,next:more?items.at(-1).seq:null};
      }
      if(count!==1+grouped.get(seq).n)return {stale:true};
      const last=!other.get(hash,seq);
      if(last && referenced.get(imageScheme+hash))return {blocked:true};
      db.exec('BEGIN IMMEDIATE');
      try {
        remove.run(hash,seq,seq);
        if(last)drop.run(hash);
        db.exec('COMMIT');
      } catch(e){db.exec('ROLLBACK');throw e;}
      return {removed:true,version:++handle.version};
    }
    if (op === 'get') {
      if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) fail(422);
      const row = get.get(hash);
      if (!row) fail(404);
      return {data:Buffer.from(row.content.buffer,row.content.byteOffset,row.content.byteLength).toString('base64')};
    }
    if (op !== 'put' || typeof name !== 'string' || name.length > 120) fail(422);
    const {buf,w,h} = webp(data, 4 * 1024 * 1024, 2560, fail);
    const key = createHash('sha256').update(buf).digest('hex');
    const author=displayName(device)||(typeof uploader==='string'&&uploader.trim().slice(0,40))||'作者';
    const valid = v=>Number.isSafeInteger(v)&&v>0&&v<=100000000?v:null;
    const at=Date.now();
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!exists.get(key)) {
        const small = webp(thumb, 64 * 1024, 192, fail);
        const bytes = buf.length + small.buf.length;
        if (total.get().used + bytes > 512 * 1024 * 1024) fail(413);
        insert.run(key,name,w,h,bytes,small.buf.toString('base64'),buf);
      }
      record.run(key,name,author,at,valid(original?.bytes),valid(original?.w),valid(original?.h));
      db.exec('COMMIT');
      handle.version++;
    } catch(e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return {hash:key,w,h,at,author,size:buf.length,version:handle.version,imageScheme};
  }
  handle.version=Date.now();
  return handle;
}
