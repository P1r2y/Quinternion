// Build signed, cumulative release metadata without checking binaries into Git.
import {readFileSync,writeFileSync,readdirSync,copyFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {distribution,verifyRelease} from '../server/updates.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
const component=process.argv[2]||'all';
assert.ok(['all','windows','android','server'].includes(component));
const read=f=>readFileSync(f,'utf8');
const json=f=>JSON.parse(read(f));
const version=json('package.json').version;
const rank=s=>s.split('.').reduce((n,x)=>n*100+Number(x),0);
const fmt=/^(0|[1-9]\d?)\.(0|[1-9]\d?)\.(0|[1-9]\d?)$/;
const digest=b=>createHash('sha256').update(b).digest('hex');
assert.match(version,fmt);
const selected=c=>component==='all'||component===c;
const release=resolve('release',version);
const prefix='Quinternion-'+version;
const history=resolve('versions',version);
const scratch=resolve('Tclear_','temp');
mkdirSync(scratch,{recursive:true});
const versions=readdirSync('versions').filter(f=>fmt.test(f)).sort((a,b)=>rank(b)-rank(a));
assert.equal(versions[0],version,'Only build the newest release');
const notes=versions.map(v=>{
  const note=json(join('versions',v,'notes.json'));
  assert.ok(note.en?.trim() && note['zh-CN']?.trim() && note.version===v);
  return note;
});
const previous=versions[1];
const prior=previous && verifyRelease(json(join('versions',previous,'Quinternion-update.json')));
const files={...(prior?.files||{})};
const outputs=new Set();
function add(key,name){
  const bytes=readFileSync(join(release,name));
  assert.ok(bytes.length>0);
  files[key]={version,name,size:bytes.length,sha256:digest(bytes)};
  outputs.add(name);
}
function save(name,bytes){
  writeFileSync(join(release,name),bytes);
}
for(const lang of ['en','zh-CN']){
  const label=prefix+'-'+lang;
  if(selected('windows')){
    assert.equal(json('src-tauri/tauri.conf.json').version,version);
    assert.ok(read('src-tauri/Cargo.toml').includes('version = "'+version+'"'));
    const exe=readFileSync(join(release,label+'.exe'));
    assert.equal(exe.toString('ascii',0,2),'MZ');
    save(label+'.exe.gz',gzipSync(exe,{level:9}));
    add('windows-'+lang,label+'.exe.gz');
    outputs.add(label+'.exe');
  }
  if(selected('android')){
    const manifest=read('android/AndroidManifest.xml');
    assert.ok(manifest.includes('android:versionName="'+version+'"'));
    assert.ok(manifest.includes('android:versionCode="'+rank(version)*100+'"'));
    add('android-'+lang,label+'.apk');
  }
  if(component!=='server')outputs.add(prefix+'-Widgets-'+lang+'.html');
}
if(selected('server')){
  assert.equal(json('server/version.json').version,version);
  const code=Object.fromEntries(distribution.map(f=>[f,read(join('server',f)).replaceAll('\r\n','\n')]));
  save(prefix+'-server.json.gz',gzipSync(JSON.stringify(code),{level:9}));
  add('server',prefix+'-server.json.gz');
  outputs.add(prefix+'-Server.zip');
}
for(const key of ['windows-en','windows-zh-CN','android-en','android-zh-CN','server'])
  assert.ok(files[key],'A first release must include all components');
if(component==='all')outputs.add(prefix+'.zip');
const payload=JSON.stringify({project:'P1r2y/Quinternion',version,files,releases:notes});
const name='Quinternion-update.json';
const target=join(release,name);
const input=join(scratch,'update-'+version+'.json');
writeFileSync(input,payload);
execFileSync('pwsh',['-NoProfile','-File','scripts/sign-update.ps1','-Payload',input,'-OutputFile',target],{windowsHide:true,stdio:'inherit'});
assert.equal(verifyRelease(json(target)).version,version);
assert.ok(readFileSync(target).length<=65536,'Condense historical notes before publishing');
outputs.add(name);
const hashes=[...outputs].sort().map(file=>digest(readFileSync(join(release,file)))+'  '+file).join('\n')+'\n';
save('SHA256SUMS.txt',hashes);
for(const f of [name,'SHA256SUMS.txt'])copyFileSync(join(release,f),join(history,f));
for(const f of readdirSync(release)){
  if(f!=='SHA256SUMS.txt'&&!outputs.has(f))throw Error('Remove unrelated artifact from publish directory: '+f);
}
console.log('Verified '+files.server.version+' server. Release assets: '+release);
