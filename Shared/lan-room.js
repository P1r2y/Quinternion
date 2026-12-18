import {checkBook,checkedPatch,expandText} from '../server/wire.mjs';
import {createPresence} from '../server/presence.mjs';

const uuid=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const invalid=()=>{throw Error('服务器拒绝了无效数据');};

// The host is also a client. Every writer uses the same revision check, patch
// validation and replay format as the self-hosted sync service.
export function createLanRoom(initial) {
  let book=checkBook(initial), revision=1, closed=false, weight=0;
  const id=crypto.randomUUID(), log=[], receipts=new Map(), waiting=new Set();
  const peers=createPresence(16);
  const stamp=()=>({id,revision,compact:true,delta:true,sharedPins:true,presence:true});
  function wake(sender) {
    for(const finish of [...waiting])finish(sender);
  }
  async function handle(action,input={}) {
    if(closed)throw Error('房间已关闭');
    if(action==='info')return {protocol:1,title:book.title,project:{id,revision}};
    if(input.id!==id)throw Error('云端作品已更换');
    const {device,revision:since,request,changes,awareness}=input;
    if(typeof device!=='string'||!uuid.test(device))invalid();
    if(action==='presence'){
      const receipt=peers.announce(input);
      wake(device);
      return receipt;
    }
    if(!Number.isSafeInteger(since)||since<0||since>revision)invalid();
    if(action==='watch'){
      if(waiting.size>=32)throw Error('请求繁忙');
      const roster=()=>peers.roster(device,awareness?.cursor,awareness?.known);
      if(since===revision && !roster().members){
        await new Promise(resolve=>{
          const finish=sender=>{
            if(sender===device && since===revision)return;
            waiting.delete(finish);
            clearTimeout(timer);
            resolve();
          };
          const timer=setTimeout(finish,10000);
          waiting.add(finish);
        });
      }
      if(closed)throw Error('房间已关闭');
      const reply={...stamp(),roster:roster()};
      const last=log.at(-1);
      if(last && revision===since+1){
        if(last.device===device)reply.own=true;
        else reply.batches=[last.changes];
      }
      return reply;
    }
    if(action!=='sync'||!Array.isArray(changes)||
       (changes.length && (typeof request!=='string'||!uuid.test(request))))invalid();
    const duplicate=!!request && receipts.get(device)===request;
    if(!changes.length || duplicate || since!==revision){
      const data=since===0||revision-since>log.length ? {book} :
        {batches:log.slice(log.length-(revision-since)).map(entry=>entry.changes)};
      return {...stamp(),accepted:duplicate,...data};
    }
    const full=input.delta?expandText(book,changes):changes;
    const next=checkedPatch(book,full);
    const size=JSON.stringify(full).length;
    if(!receipts.has(device) && receipts.size>=256)throw Error('人数超限');
    book=next;
    revision++;
    receipts.set(device,request);
    log.push({changes:full,device,size});
    weight+=size;
    while(log.length>512 || weight>4*1024*1024)weight-=log.shift().size;
    wake();
    return {...stamp(),accepted:true};
  }
  return {handle,close(){closed=true;wake();peers.reset();log.length=0;receipts.clear();book=null;}};
}
