import {bookSnapshot,backupOptions} from './backup-format.js';
import {dataUri} from './agent-media.js';
const label=code=>code==='backup.large'?'文件过大':code==='backup.unsupported'?'当前设备不支持压缩，请使用 JSON':'备份格式无效';
const createWorker=()=>new Worker('assets/backup-worker.js');
function perform(payload,signal){
  return new Promise((resolve,reject)=>{
    const worker=createWorker();
    const abort=()=>{worker.terminate();reject(new DOMException('Cancelled','AbortError'));};
    if(signal?.aborted){abort();return;}
    signal?.addEventListener('abort',abort,{once:true});
    const clean=()=>{signal?.removeEventListener('abort',abort);worker.terminate();};
    const fail=code=>{clean();reject(Error(label(code)));};
    worker.onerror=()=>fail();
    worker.onmessageerror=()=>fail();
    worker.onmessage=({data})=>{
      clean();
      if(data.error)reject(Error(label(data.error)));else resolve(data.result);
    };
    try{worker.postMessage(payload)}catch(e){clean();reject(e)}
  });
}
export const readBackup=file=>perform({action:'read',file});
export function estimateController(publish){
  let work,serial=0,stamp=-1,timer,closed=false,owner,selection,ready;
  function stop(){clearTimeout(timer);work?.terminate();work=null;stamp=-1;owner=ready=null;}
  function fail(code){stop();if(!closed)publish(null,label(code));}
  function update(state,revision,settings,local=false){
    if(closed)return;
    const id=++serial;
    ready=null;
    clearTimeout(timer);
    timer=setTimeout(()=>{
      try{
        if(!work){
          work=createWorker();
          work.onerror=()=>fail();
          work.onmessageerror=()=>fail();
          work.onmessage=({data})=>{
            if(idle(data.id))return;
            if(data.error){fail(data.error);return;}
            const {blob,...summary}=data.result;
            ready=blob;
            publish(summary);
          };
        }
        const book=stamp===revision&&state===owner?undefined:bookSnapshot(state);
        const options=local?{'history.perChapter':settings['history.perChapter'],'history.maxMB':settings['history.maxMB']}:backupOptions(settings);
        owner=state;selection=JSON.stringify(options);
        work.postMessage({id,book,action:local?'history':'estimate',options});
        stamp=revision;
      }catch{fail()}
    },180);
  }
  const idle=id=>closed||id!==serial;
  // The estimate is already a complete compressed backup. Keep one bounded
  // Blob only while this panel, book revision and exact selection are live.
  function prepared(state,revision,settings){
    if(!closed&&owner===state&&stamp===revision&&selection===JSON.stringify(backupOptions(settings)))return ready;
  }
  return {update,prepared,dispose(){closed=true;stop();}};
}
export function prettySize(n){
  return n<1000?n+' B':n<100000?(n/1000).toFixed(1)+' KB':(n/1e6).toFixed(2)+' MB';
}
let saving=false;
export async function saveBook(state,filename,settings,signal,prepared){
  if(saving)return;
  saving=true;
  try{
    const options=backupOptions(settings),type=options['backup.format'];
    if(prepared&&type==='qbook'&&!window.desktop){
      if(signal?.aborted||App.state!==state)return false;
      N.download(prepared,filename+'.qbook','application/octet-stream');return true;
    }
    const {content,compressed}=prepared&&type==='qbook'?
      {content:(await dataUri(prepared)).split(',')[1]}:
      await perform({action:'export',book:bookSnapshot(state),options,windows:!!window.desktop?.rust},signal);
    if(signal?.aborted||App.state!==state)return false;
    if(window.desktop)return await App.exportFile(content,filename+'.'+type,compressed?'json+gzip':type);
    if(type==='json')N.download(content,filename+'.json');
    else N.download(Uint8Array.from(atob(content),c=>c.charCodeAt(0)),filename+'.qbook','application/octet-stream');
    return true;
  }finally{saving=false;}
}
