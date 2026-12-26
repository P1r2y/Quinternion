const invoke=(command,args)=>window.__TAURI__.core.invoke(command,args);
const callbacks=new Map();
let unlisten;
export const preferences='quinternion-agent.config.v1';
export const loadSettings=()=>{try{return JSON.parse(localStorage.getItem(preferences))||{};}catch{return {};}};
export function endpoint(value,kind){
  let url;
  try{url=new URL(value.trim());}catch{throw Error('agent.address');}
  const local=['127.0.0.1','localhost','[::1]'].includes(url.hostname);
  if(url.username||url.password||url.hash||url.search||(!local&&url.protocol!=='https:')||
     !['https:','http:'].includes(url.protocol)||url.href.length>2000)throw Error('agent.address');
  if(kind==='search')return url.href;
  const base=url.href.replace(/\/+$/,'').replace(/\/(responses|chat\/completions)$/,'');
  return base+(url.pathname==='/'?'/v1':'')+(kind==='responses'?'/responses':'/chat/completions');
}
export async function seal(value,kind,token,prior){
  const url=endpoint(value,kind);
  if(!token&&prior?.url===url&&prior.kind===kind&&prior.auth)return prior;
  const auth=await invoke('agent_seal',{url,kind,token});
  return {auth,url,kind};
}
async function subscribe(){
  if(window.__TAURI__.event){
    if(!unlisten)unlisten=window.__TAURI__.event.listen('agent:chunk',({payload:[id,text]})=>callbacks.get(id)?.(text));
    const listener=unlisten;
    try{await listener;}
    catch(e){
      if(unlisten===listener)unlisten=null;
      throw e;
    }
  }else if(window.QuinternionAndroid){
    window.agentChunk=(id,data)=>{
      if(callbacks.has(id))callbacks.get(id)(new TextDecoder().decode(Uint8Array.from(atob(data),c=>c.charCodeAt(0))));
    };
  }
}
export function disconnect(){
  if(unlisten)unlisten.then(fn=>fn()).catch(()=>{});
  unlisten=null;delete window.agentChunk;
}
// A task can span many model and local requests. Move the idle deadline on
// real traffic, including reasoning keepalives, without scheduling per token.
export function watchRun(signal,expire,now=()=>performance.now()){
  const idle=5*60*1000,started=now(),end=started+30*60*1000;
  let due=started+idle;
  function check(){
    if(signal.aborted)return;
    const time=now();
    if(time>=end||time>=due){
      expire(Error(time>=end?'agent.duration':'agent.timeout'));
      return;
    }
    timer=setTimeout(check,Math.min(end,due)-time);
  }
  let timer=setTimeout(check,idle);
  signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  return ()=>{due=now()+idle;};
}
export async function request(config,body,signal,onChunk,meta=''){
  if(!config?.url)throw Error('agent.config');
  if(onChunk)await subscribe();
  if(signal.aborted)throw Error('agent.cancelled');
  const ticket=N.uid();
  const cancel=()=>invoke('agent_cancel',{ticket}).catch(()=>{});
  if(onChunk)callbacks.set(ticket,onChunk);
  signal.addEventListener('abort',cancel,{once:true});
  try{
    const input={...config,ticket,meta,body:JSON.stringify(body||{})};
    if(new Blob([input.body]).size>12*1024*1024)throw Error('agent.fileRequest');
    const value=await invoke('agent_request',{input});
    if(signal.aborted)throw Error('agent.cancelled');
    return value;
  }finally{
    callbacks.delete(ticket);signal.removeEventListener('abort',cancel);
  }
}
export function openSource(url){
  if(/^https:\/\//i.test(url))return invoke('agent_link',{url});
  throw Error('agent.address');
}
export function quotaWindows(reply,model){
  const windows=[];
  for(const row of reply.data||[]){
    if(row.provider&&model.includes('/')&&row.provider!==model.split('/')[0])continue;
    for(const w of row.windows||[]){
      if(!Number.isFinite(w.remaining)||w.remaining<0||w.remaining>100)continue;
      windows.push({name:String(w.name||'').slice(0,32),remaining:w.remaining,reset:Date.parse(w.resetsAt)});
    }
  }
  return windows.slice(0,16);
}
