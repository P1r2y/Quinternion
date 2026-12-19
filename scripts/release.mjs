// A release advances one signed channel. No other component's assets or history are required.
import {readFileSync,writeFileSync,readdirSync,copyFileSync,mkdirSync,existsSync,renameSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {distribution,verifyRelease} from '../server/updates.mjs';
import platforms from './platform.cjs';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const platform=process.argv[2];
assert.ok(['Windows','Android','server'].includes(platform));
const channel=platform.toLowerCase();
const version=platforms.version(platform);
const fmt=/^(0|[1-9]\d?)\.(0|[1-9]\d?)\.(0|[1-9]\d?)$/;
const rank=s=>s.split('.').reduce((n,x)=>n*100+Number(x),0);
const digest=b=>createHash('sha256').update(b).digest('hex');
const read=f=>readFileSync(f,'utf8');
assert.match(version,fmt);
const release=resolve('release',platform,version);
const history=resolve(platform,'versions');
const prefix='Quinternion-'+version;
const versions=readdirSync(history).filter(f=>fmt.test(f)).sort((a,b)=>rank(b)-rank(a));
assert.equal(versions[0],version,'Build the newest version on this channel');
assert.ok(!existsSync(join(history,version,'update.json')),'Version already signed');
const releases=versions.map(v=>{
  const note=JSON.parse(read(join(history,v,'notes.json')));
  assert.ok(note.version===v && note.en?.trim() && note['zh-CN']?.trim());
  return note;
}).filter(note=>!note.withdrawn);
assert.equal(releases[0].version,version);
const current=join(platform,'update.json');
if(existsSync(current)){
  const prior=verifyRelease(JSON.parse(read(current)));
  assert.ok(prior.channel===channel && rank(version)>rank(prior.version));
}

const assets=new Set();
let name,limit;
if(platform==='Windows'){
  assert.ok(read('Windows/Cargo.toml').includes('version = "'+version+'"'));
  const exe=readFileSync(join(release,prefix+'.exe'));
  assert.equal(exe.toString('ascii',0,2),'MZ');
  assets.add(prefix+'.exe');
  // The installer is a separate first-install asset. Existing applications
  // verify and download the single executable through the original feed.
  const installer=prefix+'-Setup-x64.exe';
  if(existsSync(join(release,installer))){
    assert.equal(readFileSync(join(release,installer)).toString('ascii',0,2),'MZ');
    assets.add(installer);
  }
  name=prefix+'.exe.gz';
  limit=48*1024*1024;
  assert.ok(exe.length<=limit);
  writeFileSync(join(release,name),gzipSync(exe,{level:9}));
}else if(platform==='Android'){
  assert.ok(read('Android/AndroidManifest.xml').includes('android:versionCode="'+rank(version)*100+'"'));
  name=prefix+'.apk';
  limit=32*1024*1024;
  assert.equal(readFileSync(join(release,name)).toString('ascii',0,2),'PK');
}else{
  const code=Object.fromEntries(distribution.map(f=>[f,read(join('server',f)).replaceAll('\r\n','\n')]));
  assets.add(prefix+'-Server.zip');
  name=prefix+'-server.json.gz';
  limit=2*1024*1024;
  writeFileSync(join(release,name),gzipSync(JSON.stringify(code),{level:9}));
}
assets.add(name);
for(const file of readdirSync(release))assert.ok(assets.has(file)||file==='SHA256SUMS.txt','Unexpected asset: '+file);
const bytes=readFileSync(join(release,name));
assert.ok(bytes.length>0 && bytes.length<=limit);
const files={[channel]:{name,version,size:bytes.length,sha256:digest(bytes)}};
const payload=JSON.stringify({project:'P1r2y/Quinternion',channel,version,files,releases});
const scratch=resolve('Tclear_','temp');
mkdirSync(scratch,{recursive:true});
const input=join(scratch,channel+'-update-'+version+'.json');
const signed=input+'.signed';
writeFileSync(input,payload);
execFileSync('pwsh',['-NoProfile','-File','scripts/sign-update.ps1','-Payload',input,'-OutputFile',signed],{windowsHide:true,stdio:'inherit'});
assert.deepEqual(verifyRelease(JSON.parse(read(signed))),JSON.parse(payload));
assert.ok(readFileSync(signed).length<=65536,'Condense historical notes before signing');
const hashes=[...assets].sort().map(file=>digest(readFileSync(join(release,file)))+'  '+file).join('\n')+'\n';
writeFileSync(join(release,'SHA256SUMS.txt'),hashes);
writeFileSync(join(history,version,'SHA256SUMS.txt'),hashes,{flag:'wx'});
copyFileSync(signed,join(history,version,'update.json'));
renameSync(signed,current);
console.log('Signed '+channel+'-v'+version+' · '+release);
