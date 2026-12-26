import {createServer} from 'node:http';
import {capacity,bounds,connectionCode,container,setting,storage,language} from './runtime.mjs';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {library} from './library.mjs';
import {adminHandler} from './admin.mjs';

const host=setting('BIND')||(container?'0.0.0.0':'127.0.0.1');
const port=Number(setting('PORT')||8787);
const token=connectionCode();
if(!/^[A-Za-z0-9_-]{32,256}$/.test(token))throw Error('Generate access.key first');
const provider=library(token);
const admin=adminHandler({token,provider});
const server=createServer({requestTimeout:90000,headersTimeout:12000},async(req,res)=>{
  try{
    if(stopping){res.writeHead(503,{Connection:'close'});res.end();return;}
    if(req.url==='/health'&&req.method==='GET'){
      res.writeHead(200,{'Content-Type':'application/json'});res.end('{"ok":true}');return;
    }
    if(req.url==='/'&&req.method==='GET'){
      res.writeHead(302,{Location:'/admin'});res.end();return;
    }
    if(req.url==='/admin'||req.url.startsWith('/admin/'))return await admin(req,res);
    await provider.serve(req,res);
  }catch(error){
    console.error('Service error:',error.code||error.name);
    if(!res.headersSent)res.writeHead(500);
    res.end();
  }
});
// Leave room for long polls, sync and administration even when a single book
// has a higher explicit capacity than the server's default.
server.maxConnections=Math.max(2*bounds.members[1]+64,8*capacity);
server.listen(port,host,()=>{
  writeFileSync(join(storage().directory,'running.pid'),String(process.pid),{mode:0o600});
  console.log((language()==='zh-CN'?'五纸帖同步服务监听端口 ':'Quinternion sync listening on port ')+server.address().port);
  process.send?.({type:'ready',port:server.address().port});
});
let stopping=false;
function shutdown(){
  if(stopping)return;
  stopping=true;
  const timeout=setTimeout(()=>server.closeAllConnections(),5000);
  timeout.unref();
  server.close(()=>{clearTimeout(timeout);provider.close();if(process.connected)process.disconnect();});
  provider.wake();
  server.closeIdleConnections();
}
process.once('SIGINT',shutdown);
process.once('SIGTERM',shutdown);
process.on('message',msg=>{if(msg?.type==='stop')shutdown();});
process.once('disconnect',shutdown);
