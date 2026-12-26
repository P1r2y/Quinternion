import { DatabaseSync,backup } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const setting = name => process.env['QUINTERNION_' + name];
export const capacity = Number(setting('MAX_MEMBERS') || 64);
if (!Number.isInteger(capacity) || capacity < 1 || capacity > 128)
  throw Error('QUINTERNION_MAX_MEMBERS must be between 1 and 128');
export const container = setting('CONTAINER') === '1';

// Book limits may be lower than the protocol ceilings. In particular, do not
// promise files that the Windows/Android readers or image cache cannot open.
const MiB=1024**2;
export const defaults=Object.freeze({
  members:capacity,period:'month',trafficBytes:0,bookBytes:150*MiB,
  fileBytes:4*MiB,galleryBytes:512*MiB,galleryCount:0,
});
export const bounds=Object.freeze({
  members:[1,128],trafficBytes:[0,1024**5],bookBytes:[1,defaults.bookBytes],
  fileBytes:[1,defaults.fileBytes],galleryBytes:[0,1024**4],galleryCount:[0,1000000],
});
export function validateLimits(input){
  if(!input||Array.isArray(input)||typeof input!=='object')throw Error('limits');
  for(const [name,n] of Object.entries(input)){
    if(name==='period'){
      if(n!=='day'&&n!=='month')throw Error('limits');
    }else{
      if(!Object.hasOwn(bounds,name)||!Number.isSafeInteger(n))throw Error('limits');
      const [lo,hi]=bounds[name];
      if(n<lo||n>hi)throw Error('limits');
    }
  }
  return input;
}

// Code updates run in a versioned folder. Site preferences stay with the launcher.
export function language() {
  const path=resolve('language.txt');
  const choice=setting('LANGUAGE') || (existsSync(path)?readFileSync(path,'utf8').trim():'en');
  return choice==='zh-CN'?'zh-CN':'en';
}

export function connectionCode() {
  const code = setting('TOKEN');
  if (code) return code.trim();
  return readFileSync(setting('TOKEN_FILE') || './access.key', 'utf8').trim();
}

export function storage() {
  const directory = resolve(setting('DATA') || (container ? '/var/lib/quinternion' : './data'));
  return { directory, database: join(directory, 'quinternion.sqlite3') };
}

// Administration is independent of book revisions. Restoring a manuscript or
// evicting its in-memory working set must not reset limits or traffic counters.
export function management(directory){
  const db=new DatabaseSync(join(directory,'management.sqlite3'));
  db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL");
  db.exec(
    'CREATE TABLE IF NOT EXISTS policies(book TEXT PRIMARY KEY, version INTEGER NOT NULL, config TEXT NOT NULL);'+
    'CREATE TABLE IF NOT EXISTS traffic(book TEXT NOT NULL, day TEXT NOT NULL, rx INTEGER NOT NULL, tx INTEGER NOT NULL, requests INTEGER NOT NULL, PRIMARY KEY(book,day)) WITHOUT ROWID;'+
    'CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY, book TEXT NOT NULL, at INTEGER NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL);'+
    'CREATE INDEX IF NOT EXISTS activity_book ON activity(book,id)'
  );
  const read=db.prepare('SELECT version,config FROM policies WHERE book=?');
  const write=db.prepare('INSERT INTO policies VALUES(?,?,?) ON CONFLICT(book) DO UPDATE SET version=excluded.version,config=excluded.config');
  const series=db.prepare('SELECT day,rx,tx,requests FROM traffic WHERE book=? AND day>=? AND day<=? ORDER BY day');
  const increment=db.prepare('INSERT INTO traffic VALUES(?,?,?,?,?) ON CONFLICT(book,day) DO UPDATE SET rx=rx+excluded.rx,tx=tx+excluded.tx,requests=requests+excluded.requests');
  const prune=db.prepare('DELETE FROM traffic WHERE book=? AND day<?');
  const addEvent=db.prepare('INSERT INTO activity(book,at,action,details) VALUES(?,?,?,?)');
  const trimEvents=db.prepare('DELETE FROM activity WHERE book=? AND id <= (SELECT id FROM activity WHERE book=? ORDER BY id DESC LIMIT 1 OFFSET 80)');
  const history=db.prepare('SELECT at,action,details FROM activity WHERE book=? ORDER BY id DESC LIMIT 40');
  const date=ms=>new Date(ms).toISOString().slice(0,10);
  const dayMS=86400000;
  const policies=new WeakMap();
  // Unmetered books only need statistics. Coalesce their small presence and
  // watch messages, but persist each charge synchronously for a capped book.
  const pending=new Map();
  let buffered=0;
  function flush(){
    if(!pending.size)return;
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const [book,entry] of pending)increment.run(book,entry.day,entry.rx,entry.tx,entry.requests);
      db.exec('COMMIT');pending.clear();buffered=0;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  const timer=setInterval(()=>{
    try{flush();}catch(e){console.error('Could not persist traffic statistics',e.code||e.name);}
  },1000);
  timer.unref();
  function forBook(team,book){
    if(policies.has(book))return policies.get(book);
    const key=team.id+'/'+book.id;
    const saved=read.get(key);
    let version=saved?.version||0;
    let overrides=saved?validateLimits(JSON.parse(saved.config)):{};
    let limits={...defaults,...overrides};
    let day='',dayNumber=-1,today,month,held=0;
    const empty=()=>({rx:0,tx:0,requests:0});
    const deniedAt=new Map();
    function advance(){
      const now=Date.now(),number=Math.floor(now/dayMS);
      if(dayNumber===number)return;
      if(pending.has(key))flush();
      const next=date(now);
      const rows=series.all(key,next.slice(0,7)+'-01',next);
      const totals=empty();
      for(const row of rows){
        totals.rx+=row.rx;totals.tx+=row.tx;totals.requests+=row.requests;
      }
      prune.run(key,date(now-89*dayMS));
      month=totals;today=rows.at(-1)?.day===next?rows.at(-1):empty();
      day=next;dayNumber=number;
    }
    function remaining(){
      if(!limits.trafficBytes)return Infinity;
      advance();
      const current=limits.period==='day'?today:month;
      return limits.trafficBytes-current.rx-current.tx-held;
    }
    function spend(direction,bytes){
      advance();
      if(bytes>remaining())return false;
      const incoming=direction==='rx';
      if(limits.trafficBytes)increment.run(key,day,incoming?bytes:0,incoming?0:bytes,incoming?1:0);
      else{
        if(buffered+bytes>=1024*1024||pending.size>=128)flush();
        if(bytes>=1024*1024)increment.run(key,day,incoming?bytes:0,incoming?0:bytes,incoming?1:0);
        else{
          if(!pending.has(key))pending.set(key,{day,...empty()});
          const row=pending.get(key);
          row[direction]+=bytes;
          if(incoming)row.requests++;
          buffered+=bytes;
        }
      }
      for(const window of [today,month]){
        window[direction]+=bytes;
        if(incoming)window.requests++;
      }
      return true;
    }
    function event(action,details={}){
      addEvent.run(key,Date.now(),action,JSON.stringify(details));
      trimEvents.run(key,key);
    }
    function configure(input,expected,reset){
      if(!Number.isSafeInteger(expected)||expected!==version)throw Error('conflict');
      flush();
      const values=reset?{}:{...overrides,...validateLimits(input)};
      const next={...defaults,...values};
      const changes={};
      for(const name of Object.keys(defaults)){
        if(next[name]!==limits[name])changes[name]=[limits[name],next[name]];
      }
      db.exec('BEGIN IMMEDIATE');
      try{
        if((read.get(key)?.version||0)!==version)throw Error('conflict');
        write.run(key,version+1,JSON.stringify(values));
        event(reset?'defaults':'limits',changes);
        db.exec('COMMIT');
      }catch(e){db.exec('ROLLBACK');throw e;}
      overrides=values;limits=next;version++;deniedAt.clear();
      return {limits,policyVersion:version};
    }
    function report(compact=false){
      advance();
      if(compact){
        const period=limits.period==='day'?today:month;
        return {limits,trafficBytes:period.rx+period.tx};
      }
      if(pending.has(key))flush();
      return {
        limits,policyVersion:version,defaults,bounds,custom:Object.keys(overrides),
        traffic:{day,today,month,series:series.all(key,date(Date.parse(day)-29*dayMS),day)},
        activity:history.all(key).map(row=>({...row,details:JSON.parse(row.details)})),
      };
    }
    const policy={
      get limits(){return limits;},
      remaining,spend,event,configure,report,
      denied(limit){
        const now=Date.now();
        if(deniedAt.has(limit)&&now-deniedAt.get(limit)<60000)return;
        event('denied',{limit});
        deniedAt.set(limit,now);
      },
      reserve(bytes){
        if(bytes>remaining())return null;
        held+=bytes;
        return ()=>{held-=bytes;};
      },
    };
    policies.set(book,policy);
    return policy;
  }
  return {forBook,backup(file){flush();return backup(db,file);},close(){
    clearInterval(timer);
    try{flush();}finally{db.close();}
  }};
}
