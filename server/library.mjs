import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {mkdirSync,existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {backup,DatabaseSync} from 'node:sqlite';
import {openBook} from './book.mjs';
import {management,setting,storage} from './runtime.mjs';

const digest=s=>createHash('sha256').update(s).digest();
const makeCode=()=>randomBytes(32).toString('hex');
const slug=value=>typeof value==='string'&&/^[a-z][a-z0-9-]{0,30}$/.test(value)
  && !/^(admin|health|v1|updates|con|prn|aux|nul|com\d|lpt\d)$/.test(value);
const bookPath=(team,book)=>team==='default'&&book==='main'?'':'/'+team+(book==='main'?'':'/'+book);
export function location(team,book){
  if(!slug(team)||!slug(book))throw Error('Invalid path');
  if(team==='default'&&book==='main')return storage();
  const directory=join(storage().directory,'teams',team,book);
  return {directory,database:join(directory,'quinternion.sqlite3')};
}

export function library(defaultCode){
  const root=storage().directory;
  mkdirSync(root,{recursive:true,mode:0o700});
  const registry=join(root,'library.json');
  const teams=existsSync(registry)?JSON.parse(readFileSync(registry,'utf8')):
    [{id:'default',paused:false,books:[{id:'main',paused:false}]}];
  const open=new Map();
  let closing=false;
  const max=Number(setting('ACTIVE_BOOKS')||24);
  if(!Number.isInteger(max)||max<1||max>256)throw Error('QUINTERNION_ACTIVE_BOOKS must be 1–256');
  for(const team of teams){
    if(!slug(team.id)||!team.books.some(b=>b.id==='main'))throw Error('Invalid team record');
    for(const book of team.books){
      if(!slug(book.id)||(!(team.id==='default'&&book.id==='main')&&!book.code))throw Error('Invalid book record');
    }
  }
  const control=management(root);
  const inactive=new WeakMap();
  const titles=new WeakMap();
  function label(team,book){
    const live=open.get(book);
    if(live)return live.usage().title.slice(0,160);
    if(inactive.has(book))return inactive.get(book).title;
    if(titles.has(book))return titles.get(book);
    // The sidebar needs only the name of a cold book. No BLOB scans or
    // active-book leases are involved, even on the first login after reboot.
    const {database}=location(team.id,book.id);
    let title='';
    if(existsSync(database)){
      let source;
      try{
        source=new DatabaseSync(database,{readOnly:true});
        const value=source.prepare("SELECT value FROM records WHERE key='title'").get()?.value;
        if(value)title=JSON.parse(value).slice(0,160);
      }catch{/* A missing label must not block access to the other books. */}
      finally{source?.close();}
    }
    titles.set(book,title);
    return title;
  }
  // Opening the management page must not displace an active writer or load a
  // full manuscript into the sync cache. Inspect each dormant book once.
  function usage(team,book){
    const state=open.get(book);
    if(state)return state.usage();
    if(inactive.has(book))return inactive.get(book);
    const {database}=location(team.id,book.id);
    const info={title:'',revision:0,bookBytes:0,galleryBytes:0,galleryCount:0};
    if(existsSync(database)){
      const source=new DatabaseSync(database,{readOnly:true});
      try{
        info.revision=source.prepare('SELECT revision FROM project WHERE singleton=1').get()?.revision||0;
        if(info.revision){
          const title=source.prepare("SELECT value FROM records WHERE key='title'").get()?.value;
          info.title=title?JSON.parse(title):'';
          info.bookBytes=source.prepare('SELECT 1+coalesce(sum(length(CAST(value AS BLOB))+length(key)+4),0) AS n FROM records').get().n;
        }
        if(source.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pictures'").get())
          Object.assign(info,source.prepare('SELECT coalesce(sum(coalesce(bytes,length(content))),0) AS galleryBytes,count(*) AS galleryCount FROM pictures').get());
      }finally{source.close();}
    }
    info.title=info.title.slice(0,160);
    inactive.set(book,info);
    return info;
  }
  function save(){
    writeFileSync(registry+'.new',JSON.stringify(teams),{mode:0o600,flush:true});
    renameSync(registry+'.new',registry);
  }
  function change(set,undo){
    set();
    try{save();}catch(e){undo();throw e;}
  }
  function evict(book){
    const state=open.get(book);
    if(!state||state.busy||state.db.isTransaction||state.deviceList().length)return false;
    const info=state.usage();
    inactive.set(book,{...info,title:info.title.slice(0,160)});
    open.delete(book);
    state.close();
    return true;
  }
  const timer=setInterval(()=>{
    const cutoff=Date.now()-90000;
    for(const [book,state] of open)if(state.last<cutoff)evict(book);
  },30000);
  timer.unref();

  function load(team,book){
    let state=open.get(book);
    if(!state){
      if(open.size>=max){
        const idle=[...open].sort((a,b)=>a[1].last-b[1].last);
        if(!idle.some(([other])=>evict(other)))return null;
      }
      const {directory,database}=location(team.id,book.id);
      state=openBook(directory,database,control.forBook(team,book));
      state.busy=0;
      open.set(book,state);
    }
    state.last=Date.now();
    return state;
  }
  const find=(id)=>teams.find(t=>t.id===id);
  function identify(team,book){
    const item=find(team);
    return [item,item?.books.find(b=>b.id===book)];
  }
  async function serve(req,res){
    const fail=code=>{res.writeHead(code,{'Content-Type':'application/json'});res.end('{"error":true}');};
    const parts=/^(?:\/([a-z][a-z0-9-]{0,30})(?:\/([a-z][a-z0-9-]{0,30}))?)?(\/v1\/(?:info|init|watch|sync|presence|images))$/.exec(req.url);
    if(req.method!=='POST'||!parts)return fail(404);
    const [team,book]=identify(parts[1]||'default',parts[2]||'main');
    if(!book||!timingSafeEqual(digest(req.headers.authorization||''),digest('Bearer '+(book.code||defaultCode))))return fail(401);
    const allowed=()=>!closing&&!team.paused&&!book.paused;
    if(!allowed())return fail(423);
    const state=load(team,book);
    if(!state)return fail(429);
    state.busy++;
    req.url=parts[3];
    try{await state.serve(req,res,allowed);}
    finally{state.busy--;state.last=Date.now();}
  }

  const snapshots=new Set();
  async function snapshot(team,book){
    if(snapshots.has(book))throw Error('Busy');
    const state=open.get(book);
    const {database,directory}=location(team.id,book.id);
    if(!existsSync(database))return {filename:null};
    snapshots.add(book);
    if(state)state.busy++;
    let db;
    try{
      db=state?.db||new DatabaseSync(database,{readOnly:true});
      const folder=join(directory,'backups');
      mkdirSync(folder,{recursive:true,mode:0o700});
      const filename=new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite3';
      await backup(db,join(folder,filename));
      return {filename};
    }finally{
      if(state)state.busy--;else db?.close();
      snapshots.delete(book);
    }
  }
  async function backupAll(){
    const dir=join(root,'backups');
    mkdirSync(dir,{recursive:true,mode:0o700});
    writeFileSync(join(dir,'library-'+Date.now()+'.json'),JSON.stringify(teams),{flag:'wx',mode:0o600});
    await control.backup(join(dir,'management-'+Date.now()+'.sqlite3'));
    for(const team of teams)for(const book of team.books)await snapshot(team,book);
  }
  async function request({action,team:teamId='default',book:bookId='main',name,id,limits,policyVersion,page=0}){
    const [team,book]=identify(teamId,bookId);
    if(action==='create'){
      if(!slug(name)||find(name))throw Error('exists');
      change(()=>teams.push({id:name,paused:false,books:[{id:'main',paused:false,code:makeCode()}]}),()=>teams.pop());
      const created=find(name);
      control.forBook(created,created.books[0]).event(action);
      return {ok:true};
    }
    if(!team)throw Error('Missing team');
    if(action==='addBook'){
      if(!slug(name)||team.books.some(b=>b.id===name))throw Error('exists');
      change(()=>team.books.push({id:name,code:makeCode(),paused:false}),()=>team.books.pop());
      control.forBook(team,team.books.at(-1)).event(action);
      return {ok:true};
    }
    if(!book)throw Error('Missing book');
    const state=open.get(book);
    const meter=control.forBook(team,book);
    const members=b=>open.get(b)?.deviceList().filter(d=>!d.paused).length||0;
    if(action==='overview'){
      const size=20;
      if(!Number.isSafeInteger(page)||page<0||page>=Math.ceil(team.books.length/size))throw Error('page');
      const rows=team.books.slice(page*size,(page+1)*size).map(b=>{
        const {limits,trafficBytes}=control.forBook(team,b).report(true);
        const {title,...stats}=usage(team,b);
        return {id:b.id,title:title.slice(0,160),paused:team.paused||b.paused,limits,
          usage:{...stats,members:members(b),trafficBytes}};
      });
      return {rows,page,pages:Math.ceil(team.books.length/size)};
    }
    if(action==='status'){
      const devices=state?.deviceList()||[];
      const stats=usage(team,book);
      return {
        teams:teams.map(t=>({id:t.id,paused:t.paused,count:t.books.length,online:t.books.reduce((sum,b)=>sum+members(b),0)})),
        books:team.books.map(b=>({id:b.id,paused:b.paused,online:members(b),title:label(team,b)})),
        path:bookPath(team.id,book.id),devices,capacity:meter.limits.members,
        revision:stats.revision,title:stats.title.slice(0,160),teamPaused:team.paused,bookPaused:book.paused,
        usage:{members:devices.filter(d=>!d.paused).length,bookBytes:stats.bookBytes,
          galleryBytes:stats.galleryBytes,galleryCount:stats.galleryCount},
        ...meter.report()
      };
    }
    if(action==='setLimits'||action==='resetLimits'){
      const result=meter.configure(limits,policyVersion,action==='resetLimits');
      state?.applyLimits();
      return result;
    }
    if(action==='code')return {code:book.code||defaultCode};
    if(action==='backup'){
      const result=await snapshot(team,book);
      if(result.filename)meter.event(action);
      return result;
    }
    if(action==='pause'||action==='resume'){
      if(!state?.pauseDevice(id,action==='pause'))throw Error('Missing device');
      meter.event(action,{device:id.slice(-6)});
      state.wake();return {ok:true};
    }
    if(['pauseTeam','resumeTeam','pauseBook','resumeBook'].includes(action)){
      const target=action.endsWith('Team')?team:book;
      const old=target.paused;
      change(()=>target.paused=action.startsWith('pause'),()=>target.paused=old);
      for(const b of target===team?team.books:[book])control.forBook(team,b).event(action);
      if(target.paused)for(const item of target===team?team.books:[book]){
        const current=open.get(item);
        current?.disconnect();
      }
      return {ok:true};
    }
    throw Error('Unknown action');
  }
  function close(){
    clearInterval(timer);
    for(const state of open.values())state.close();
    open.clear();
    control.close();
  }
  return {serve,request,backupAll,close,wake(){closing=true;for(const state of open.values())state.wake();}};
}
