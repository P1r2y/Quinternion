import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { setting, language } from './runtime.mjs';
import { version, stage, checkUpdate, stageUpdate } from './updates.mjs';

const digest = value=>createHash('sha256').update(value).digest();
const files = new Map([
  ['/admin/Heading.woff2',['Heading.woff2','font/woff2']],['/admin/Interface.woff2',['Interface.woff2','font/woff2']],
  ['/admin/Console.woff2',['Console.woff2','font/woff2']],['/admin/ConsoleHand.woff2',['ConsoleHand.woff2','font/woff2']],
  ['/admin/ChillRound-OFL.txt',['ChillRound-OFL.txt','text/plain']],['/admin/Xiaolai-OFL.txt',['Xiaolai-OFL.txt','text/plain']],
  ['/admin',['admin.html','text/html']],['/admin/',['admin.html','text/html']],
  ['/admin/app.js',['admin.js','text/javascript']],['/admin/app.css',['admin.css','text/css']]
]);
// Code-only updates run under data/updates/<version>. The release builder
// embeds the UI fallback so deployments with an older type/ folder also work.
const embedded=new Map();
function assetFor(file) {
  if (!file.endsWith('.woff2')&&!file.endsWith('-OFL.txt')) return new URL(file, import.meta.url);
  return [
    new URL('type/'+file,import.meta.url),
    new URL('../assets/type/'+file,import.meta.url),
    resolve('type',file), resolve('../assets/type',file),
  ].find(path=>existsSync(path));
}
export function adminHandler({token,provider}) {
  const locale=language();
  const configured=setting('ADMIN_TOKEN') || (existsSync('admin.key')?readFileSync('admin.key','utf8').trim():'');
  const enabled=/^[a-zA-Z0-9_-]{32,256}$/.test(configured)&&configured!==token;
  const access=digest('Bearer '+configured);
  let busy=false;
  return async function admin(req,res){
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    const send=(body,code=200)=>{
      res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(body));
    };
    if(!enabled)return send({error:'disabled'},404);
    if(req.method==='GET'&&files.has(req.url)){
      const [file,mime]=files.get(req.url);
      if(embedded.has(file)){
        res.setHeader('Content-Type',mime);
        res.end(embedded.get(file));
        return;
      }
      const asset=assetFor(file);
      if (!asset) return send({error:'missing'},404);
      res.setHeader('Content-Type',mime.startsWith('text/')?mime+'; charset=utf-8':mime);
      if(file==='admin.html'){
        const lang=locale==='zh-CN'?'zh-CN':'en';
        res.end(readFileSync(asset,'utf8').replace('<html lang="en">','<html lang="'+lang+'" data-language="'+locale+'">'));
      }else res.end(readFileSync(asset));
      return;
    }
    if(req.method!=='POST'||req.url!=='/admin/api')return send({error:'missing'},404);
    if(req.headers['sec-fetch-site']==='cross-site'||!timingSafeEqual(access,digest(req.headers.authorization||'')))
      return send({error:'auth'},401);
    if(!req.headers['content-type']?.startsWith('application/json'))return send({error:'format'},400);
    const parts=[];
    let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>4096)return send({error:'size'},413);parts.push(chunk);}
    let args;
    try{args=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return send({error:'format'},400);}
    if(!args||typeof args!=='object'||Array.isArray(args))return send({error:'format'},400);
    const action=args?.action;
    if(busy&&action!=='status')return send({error:'busy'},409);
    if(!['check','install'].includes(action)){
      try{
        const result=await provider.request(args);
        return send({...result,version,stage,managed:!!process.send,busy});
      }catch(e){
        if(e.message==='limits')return send({error:'limits'},422);
        if(e.message==='conflict')return send({error:'conflict'},409);
        return send({error:e.message==='exists'?'exists':action==='backup'?'backup':'team'},409);
      }
    }
    if(action==='check'){
      try{return send(await checkUpdate());}catch{return send({error:'check'},502);}
    }
    if(action!=='install')return send({error:'action'},400);
    busy=true;
    try{
      if(!process.send)return send({error:'manual'},409);
      await stageUpdate(args.version,provider.backupAll);
      res.once('finish',()=>process.send?.({type:'apply'}));
      return send({ok:true},202);
    }catch{return send({error:action},500);}
    finally{busy=false;}
  };
}
