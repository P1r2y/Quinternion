import { createHash, createPublicKey, verify } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { readFileSync, mkdirSync, existsSync, writeFileSync, renameSync, mkdtempSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { storage } from './runtime.mjs';

export const {version,stage} = JSON.parse(readFileSync(new URL('version.json', import.meta.url)));
export const distribution = ['admin.mjs','admin.html','admin.js','admin.css','server.mjs','book.mjs','library.mjs','runtime.mjs',
  'presence.mjs','images.mjs','validate.mjs','wire.mjs','updates.mjs','version.json','update-public.hex','backup.mjs','restore.mjs'];
const point = Buffer.from(readFileSync(new URL('update-public.hex',import.meta.url),'utf8').trim(),'hex');
const key = createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:point.subarray(0,32).toString('base64url'),y:point.subarray(32).toString('base64url')}});
const channel='https://raw.githubusercontent.com/P1r2y/Quinternion/main/server/update.json';
const mirror='https://api.github.com/repos/P1r2y/Quinternion/contents/server/update.json?ref=main';
const base='https://github.com/P1r2y/Quinternion/releases';
const origin=new Set(['https://github.com','https://release-assets.githubusercontent.com','https://objects.githubusercontent.com']);
const maxSize=2*1024*1024;
const check=ok=>{if(!ok)throw new Error('Invalid release');};
const rank=v=>{
  check(typeof v==='string'&&/^(0|[1-9]\d?)\.(0|[1-9]\d?)\.(0|[1-9]\d?)$/.test(v));
  return v.split('.').reduce((a,x)=>a*100+Number(x),0);
};
export function verifyRelease(envelope){
  const {payload,signature}=envelope;
  check(typeof payload==='string'&&Buffer.byteLength(payload)<=65536&&/^[\da-f]{128}$/.test(signature));
  check(verify('sha256',Buffer.from(payload),{key,dsaEncoding:'ieee-p1363'},Buffer.from(signature,'hex')));
  const release=JSON.parse(payload);
  check(release.project==='P1r2y/Quinternion'&&rank(release.version)>0);
  const asset=release.files.server;
  if(asset){
    check(/^[a-f0-9]{64}$/.test(asset.sha256));
    check(rank(asset.version)<=rank(release.version));
    check(asset.name==='Quinternion-'+asset.version+'-server.json.gz');
    check(Number.isSafeInteger(asset.size)&&asset.size>0&&asset.size<=maxSize);
  }
  return release;
}
async function get(path,limit){
  const checking=path===channel||path===mirror;
  let url=new URL(checking?path:base+path);
  const signal=AbortSignal.timeout(checking?10000:35000);
  for(let i=0;i<5;i++){
    check((checking && i===0)||origin.has(url.origin));
    const res=await fetch(url,{signal,redirect:'manual',headers:{accept:checking?'application/vnd.github.raw+json':'*/*','user-agent':'Quinternion updater','accept-encoding':'identity'}});
    if(res.status===404){await res.body?.cancel();return null;}
    if(res.status>=300&&res.status<400){
      await res.body?.cancel();
      url=new URL(res.headers.get('location'),url);continue;
    }
    if(!res.ok||Number(res.headers.get('content-length'))>limit){await res.body?.cancel();throw Error('Download failed');}
    const chunks=[];let size=0;
    for await(const chunk of res.body){size+=chunk.length;check(size<=limit);chunks.push(chunk);}
    return Buffer.concat(chunks);
  }
  throw Error('Too many redirects');
}

function unpack(envelope,content){
  const release=verifyRelease(envelope),asset=release.files.server;
  check(release.channel==='server' && release.version===asset?.version && Object.keys(release.files).length===1);
  check(asset && content.length===asset.size && createHash('sha256').update(content).digest('hex')===asset.sha256);
  const files=JSON.parse(gunzipSync(content,{maxOutputLength:8*1024*1024}));
  check(Object.keys(files).length===distribution.length && distribution.every(f=>typeof files[f]==='string'));
  check(JSON.parse(files['version.json']).version===asset.version);
  check(files['update-public.hex'].trim()===point.toString('hex'));
  return {release,files};
}
export function updateDir(){
  const dir=join(storage().directory,'updates');
  mkdirSync(dir,{recursive:true,mode:0o700});
  return dir;
}
export function loadBundle(file){
  check(lstatSync(file).isFile()&&lstatSync(file).size<4*1024*1024);
  const {envelope,content}=JSON.parse(readFileSync(file,'utf8'));
  const {release,files}=unpack(envelope,Buffer.from(content,'base64'));
  if(rank(release.files.server.version)<=rank(version))return null;
  const root=updateDir(),dest=join(root,release.files.server.version);
  if(!existsSync(dest)){
    const temp=mkdtempSync(join(root,'stage-'));
    for(const f of distribution)writeFileSync(join(temp,f),files[f],{flag:'wx',mode:0o600});
    renameSync(temp,dest);
  }
  check(lstatSync(dest).isDirectory());
  for(const f of distribution){
    const p=join(dest,f);
    check(lstatSync(p).isFile()&&readFileSync(p,'utf8')===files[f]);
  }
  return join(dest,'server.mjs');
}
let cache, pendingCheck;
export async function checkUpdate(){
  if(cache&&cache.expires>Date.now())return cache.info;
  if(pendingCheck)return pendingCheck;
  pendingCheck=(async()=>{
    const data=await get(channel,65536).catch(()=>null) || await get(mirror,65536);
    check(data);
    const envelope=JSON.parse(data);
    const release=verifyRelease(envelope);
    const target=release.files.server?.version;
    check(release.channel==='server' && target===release.version && Object.keys(release.files).length===1);
    const info=rank(target)<=rank(version)?{status:'current'}:{
      status:'available',version:target,
      releases:release.releases.filter(row=>rank(row.version)>rank(version)&&rank(row.version)<=rank(target))
    };
    if(info.status==='available')check(info.releases.some(row=>row.version===info.version));
    cache={expires:Date.now()+300000,envelope,release,info};
    return info;
  })();
  try{return await pendingCheck;}finally{pendingCheck=null;}
}
export async function stageUpdate(requested,backup){
  const info=await checkUpdate();
  check(info.status==='available'&&requested===info.version);
  const {envelope,release}=cache, asset=release.files.server;
  const bytes=await get('/download/server-v'+asset.version+'/'+asset.name,asset.size);
  unpack(envelope,bytes);
  const root=updateDir(),temp=join(root,'pending.tmp');
  await backup();
  writeFileSync(temp,JSON.stringify({envelope,content:bytes.toString('base64')}),{mode:0o600,flush:true});
  renameSync(temp,join(root,'pending.json'));
}
