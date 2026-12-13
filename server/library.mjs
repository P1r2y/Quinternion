import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {mkdirSync,existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {backup,DatabaseSync} from 'node:sqlite';
import {openBook} from './book.mjs';
import {capacity} from './presence.mjs';
import {setting,storage} from './runtime.mjs';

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
      state=openBook(directory,database);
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
    for(const team of teams)for(const book of team.books)await snapshot(team,book);
  }
  async function request({action,team:teamId='default',book:bookId='main',name,id}){
    const [team,book]=identify(teamId,bookId);
    if(action==='create'){
      if(!slug(name)||find(name))throw Error('exists');
      change(()=>teams.push({id:name,paused:false,books:[{id:'main',paused:false,code:makeCode()}]}),()=>teams.pop());
      return {ok:true};
    }
    if(!team)throw Error('Missing team');
    if(action==='addBook'){
      if(!slug(name)||team.books.some(b=>b.id===name))throw Error('exists');
      change(()=>team.books.push({id:name,code:makeCode(),paused:false}),()=>team.books.pop());
      return {ok:true};
    }
    if(!book)throw Error('Missing book');
    const state=open.get(book);
    if(action==='status'){
      const devices=state?.deviceList()||[];
      const members=b=>open.get(b)?.deviceList().filter(d=>!d.paused).length||0;
      return {
        teams:teams.map(t=>({id:t.id,paused:t.paused,count:t.books.length,online:t.books.reduce((sum,b)=>sum+members(b),0)})),
        books:team.books.map(b=>({id:b.id,paused:b.paused,online:members(b)})),
        path:bookPath(team.id,book.id),devices,capacity,
        revision:state?.revision()??null,teamPaused:team.paused,bookPaused:book.paused
      };
    }
    if(action==='code')return {code:book.code||defaultCode};
    if(action==='backup')return snapshot(team,book);
    if(action==='pause'||action==='resume'){
      if(!state?.pauseDevice(id,action==='pause'))throw Error('Missing device');
      state.wake();return {ok:true};
    }
    if(['pauseTeam','resumeTeam','pauseBook','resumeBook'].includes(action)){
      const target=action.endsWith('Team')?team:book;
      const old=target.paused;
      change(()=>target.paused=action.startsWith('pause'),()=>target.paused=old);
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
  }
  return {serve,request,backupAll,close,wake(){closing=true;for(const state of open.values())state.wake();}};
}
