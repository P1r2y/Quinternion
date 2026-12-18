import {createLanRoom} from './lan-room.js';

const MAX=24*1024*1024;
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
function bytes64(bytes){
  const parts=[];
  for(let i=0;i<bytes.length;i+=24576)parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
  return parts.join('');
}
function binary(s){
  const raw=atob(s);
  const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return bytes;
}
export const secret=()=>bytes64(crypto.getRandomValues(new Uint8Array(16)))
  .replaceAll('+','-').replaceAll('/','_').slice(0,22);

export async function roomKey(code){
  if(!/^[A-Za-z0-9_-]{22}$/.test(code))throw Error('房间码无效');
  const raw=binary(code.replaceAll('-','+').replaceAll('_','/')+'==');
  if(bytes64(raw).replaceAll('+','-').replaceAll('/','_').slice(0,22)!==code)throw Error('房间码无效');
  return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
}
// Each TCP connection carries one RPC. Bind both directions to fresh host and
// guest challenges. Do not read a manuscript-sized frame before verifying proof.
export async function seal(key,context,value){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const plain=encoder.encode(JSON.stringify(value));
  if(plain.length>MAX*3/4-28)throw Error('作品超出局域网容量');
  const body=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(context)},key,plain);
  return bytes64(iv)+bytes64(new Uint8Array(body));
}
export async function open(key,context,frame){
  const iv=binary(frame.slice(0,16));
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:encoder.encode(context)},key,binary(frame.slice(16)));
  return JSON.parse(decoder.decode(plain));
}
function bridge(op,{address='',slot='',data='',limit=0}={}){
  return window.__TAURI__.core.invoke('lan',{op,address,slot,data,limit})
    .catch(e=>{throw Error(Locale.message(e));});
}
const io=(slot,data,limit)=>bridge('io',{slot,data,limit});
const drop=slot=>bridge('drop',{slot}).catch(()=>{});
export const addresses=async()=> (await bridge('addresses')).split(',').filter(Boolean);

export async function guestLink(address,code){
  const key=await roomKey(code);
  let closed=false;
  return {
    address,
    async request(action,input){
      if(closed)throw Error('房间已关闭');
      const slot=await bridge('connect',{address});
      try{
        const hello=await io(slot,'',128);
        if(!/^QL1\.[A-Za-z0-9_-]{22}$/.test(hello))throw Error('服务版本不匹配');
        const nonce=secret(), context=hello+'.'+nonce;
        try{
          const proof=await io(slot,await seal(key,'join:'+hello,nonce),256);
          if(await open(key,'host:'+context,proof)!==true)throw Error();
        }catch{throw Error('房间码无效');}
        if(closed)throw Error('房间已关闭');
        const response=await io(slot,await seal(key,'request:'+context,{action,input}),MAX);
        const result=await open(key,'reply:'+context,response);
        if(result.error)throw Error(result.error);
        return result.value;
      }finally{await drop(slot);}
    },
    async close(){closed=true;await bridge('stop');}
  };
}

export async function hostLink(ip,saved){
  const code=secret(), key=await roomKey(code);
  const address=await bridge('listen',{address:ip});
  let closed=false, hub, proving=0;
  async function serve(slot){
    proving++;
    let authenticated=false;
    try{
      const hello='QL1.'+secret();
      const proof=await io(slot,hello,256);
      const nonce=await open(key,'join:'+hello,proof);
      if(!/^[A-Za-z0-9_-]{22}$/.test(nonce)||closed)return;
      authenticated=true;
      proving--;
      const context=hello+'.'+nonce;
      const packet=await io(slot,await seal(key,'host:'+context,true),MAX);
      const {action,input}=await open(key,'request:'+context,packet);
      if(closed||!hub)return;
      let response;
      try{
        const value=await hub.handle(action,input);
        if(action==='sync'&&value.accepted)await saved(value.revision);
        response=await seal(key,'reply:'+context,{value});
      }catch(e){
        response=await seal(key,'reply:'+context,{error:e.message});
      }
      if(!closed)await io(slot,response,0);
    }catch{
      // Wrong keys, malformed frames and disconnected watches affect only this socket.
    }finally{
      if(!authenticated)proving--;
      await drop(slot);
    }
  }
  async function listen(){
    while(!closed){
      try{
        const slot=await bridge('accept');
        if(closed||proving>=4)await drop(slot);
        else void serve(slot);
      }catch{
        if(!closed)await new Promise(resolve=>setTimeout(resolve,300));
      }
    }
  }
  return {
    address,code,
    async request(action,input){
      if(closed)throw Error('房间已关闭');
      if(action==='init'&&!hub){
        // Reserve space for the sync envelope before opening the room.
        if(encoder.encode(JSON.stringify(input.book)).length>MAX*3/4-4096)throw Error('作品超出局域网容量');
        hub=createLanRoom(input.book);
        void listen();
        return hub.handle('info');
      }
      return hub.handle(action,input);
    },
    async close(){closed=true;hub?.close();await bridge('stop');}
  };
}
