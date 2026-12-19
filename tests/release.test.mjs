import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { verifyRelease } from '../server/updates.mjs';
import locales from '../scripts/localize.cjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('one client defaults to English on every system and honors the saved language', () => {
  const bootstrap=locales.bootstrap();
  for(const [language, preference, expected] of [
    ['zh-CN',null,'en'],['zh-Hant',null,'en'],['en-US',null,'en'],
    ['fr-FR',null,'en'],['zh-CN','en','en'],['en-US','zh-CN','zh-CN']
  ]){
    const scope={
      window:{},navigator:{language},localStorage:{getItem:()=>preference},
      document:{documentElement:{style:{setProperty(){}}},body:{querySelectorAll:()=>[]},
        getElementById:()=>({setAttribute(){}})}
    };
    runInNewContext(bootstrap,scope);
    assert.equal(scope.document.documentElement.lang,expected);
    assert.equal(scope.window.Locale.en,expected==='en');
  }
});

test('both READMEs link the same clients and one server package', () => {
  const files=['README.md','README.zh-CN.md'];
  const downloads=files.map((name,index)=>{
    const source=read(name);
    assert.ok(source.includes(']('+files[1-index]+')'));
    return [...source.matchAll(/https:\/\/github\.com\/P1r2y\/Quinternion\/releases\/download\/[^)]+/g)].map(m=>m[0]).sort();
  });
  assert.deepEqual(downloads[0],downloads[1]);
  assert.equal(downloads[0].length,3);
  for(const ext of ['-Setup-x64.exe','.apk','-Server.zip']){
    const entries=downloads[0].filter(link=>link.endsWith(ext));
    assert.equal(entries.length,1);
    const channel={'-Setup-x64.exe':'windows','.apk':'android','-Server.zip':'server'}[ext];
    const tag=entries[0].split('/').at(-2);
    const version=entries[0].split('/').pop().slice('Quinternion-'.length,-ext.length);
    assert.equal(tag,channel+'-v'+version);
    assert.match(entries[0].split('/').pop().slice(0,-ext.length),/^Quinternion-\d+\.\d+\.\d+$/);
  }
});

test('a UI translation never touches user text or JS property names', () => {
  const source = "const book={正文:input}; result = ['正文', book.正文, " + String.fromCharCode(96) +
    '标题 $' + '{input}' + String.fromCharCode(96) + ']';
  for (const english of [true, false]) {
    const scope = { __qiEnglish: english, input: '正文' };
    runInNewContext(locales.js(source),scope);
    assert.deepEqual([...scope.result], [english?'Draft':'正文','正文',english?'Title 正文':'标题 正文']);
  }
});

test('rendering streams only above the virtual preview threshold', async () => {
  const messages = [];
  globalThis.self = {postMessage: msg => messages.push(msg)};
  try {
    await import('../Shared/render-worker.js');
    for (const size of [127999, 128000, 128001]) {
      messages.length=0;
      const text='Line\n\n'.repeat(Math.floor(size/6)).padEnd(size,'x');
      self.onmessage({data:text});
      assert.deepEqual(messages.pop(),{done:true});
      assert.equal(messages.reduce((n,item)=>n+item.size,0),size);
      assert.equal(messages.length>1,size>128000);
    }
  } finally { delete globalThis.self; }
});

test('the archived combined manifest remains verifiable', () => {
  const versions = readdirSync(new URL('../versions/',import.meta.url))
    .filter(name=>/^\d+\.\d+\.\d+$/.test(name)).sort((a,b)=>b.localeCompare(a,'en',{numeric:true}));
  const latest=versions.find(v=>readdirSync(new URL('../versions/'+v+'/',import.meta.url)).includes('Quinternion-update.json'));
  assert.ok(latest);
  const record=JSON.parse(read('versions/'+latest+'/Quinternion-update.json'));
  const release=verifyRelease(record);
  assert.equal(release.version,latest);
  assert.ok(release.releases.some(row=>row.version===latest&&row.en&&row['zh-CN']));
  assert.deepEqual(Object.keys(release.files).sort(),['android','server','windows']);
  for(const key of ['windows','android','server']){
    const file=release.files[key];
    assert.match(file.sha256,/^[a-f0-9]{64}$/);
    const suffix={windows:'.exe.gz',android:'.apk',server:'-server.json.gz'}[key];
    assert.equal(file.name,'Quinternion-'+file.version+suffix);
  }
  assert.throws(()=>verifyRelease({...record,payload:record.payload+' '}));
});

test('each update feed contains exactly one authenticated platform and its own notes',()=>{
  for(const [folder,source,suffix] of [
    ['Windows','Windows/src/updates.rs','.exe.gz'],
    ['Android','Android/src/Updates.java','.apk'],
    ['server','server/updates.mjs','-server.json.gz'],
  ]){
    const channel=folder.toLowerCase(), feed=read(folder+'/update.json');
    const record=JSON.parse(feed);
    const release=verifyRelease(record);
    assert.equal(release.channel,channel);
    assert.deepEqual(Object.keys(release.files),[channel]);
    const asset=release.files[channel];
    assert.equal(asset.version,release.version);
    assert.equal(asset.name,'Quinternion-'+asset.version+suffix);
    assert.match(asset.sha256,/^[0-9a-f]{64}$/);
    assert.ok(asset.size>0 && Buffer.byteLength(feed)<=65536);
    const history=folder+'/versions/'+asset.version+'/';
    assert.equal(read(history+'update.json'),feed);
    assert.ok(read(history+'SHA256SUMS.txt').includes(asset.sha256+'  '+asset.name+'\n'));
    assert.deepEqual(release.releases[0],JSON.parse(read(history+'notes.json')));
    assert.throws(()=>verifyRelease({...record,payload:record.payload+' '}));
    const checker=read(source);
    assert.ok(checker.includes('/main/'+folder+'/update.json'));
    assert.ok(checker.includes('/contents/'+folder+'/update.json?ref=main'));
    assert.ok(checker.includes('/download/'+channel+'-v'));
    assert.doesNotMatch(checker,/releases\/latest|\/latest\/download/);
  }
});

test('native builds select their own version and platform label',()=>{
  for(const target of ['Windows','Android']){
    const bootstrap=locales.bootstrap(target);
    const version=target==='Windows'?JSON.parse(read('Windows/tauri.conf.json')).version:
      read('Android/AndroidManifest.xml').match(/android:versionName="([^"]+)"/)[1];
    assert.ok(bootstrap.includes("platform:'"+target+"',version:'"+version+"'"));
  }
});

test('server checker rejects a different feed, retries the repository and coalesces parallel readers',async t=>{
  const calls=[];
  const {checkUpdate}=await import('../server/updates.mjs?test-feed');
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async(url,options)=>{
    calls.push(url.href);
    assert.equal(options.redirect,'manual');
    if(calls.length===1)return new Response(read('Android/update.json'));
    if(calls.length===2)return new Response('',{status:404});
    assert.equal(options.headers.accept,'application/vnd.github.raw+json');
    return new Response(read('server/update.json'));
  };
  await assert.rejects(checkUpdate());
  const results=await Promise.all([checkUpdate(),checkUpdate(),checkUpdate()]);
  assert.deepEqual(results.map(r=>r.status),['current','current','current']);
  await checkUpdate();
  assert.equal(calls.length,3);
  assert.ok(calls[0].endsWith('/main/server/update.json'));
  assert.ok(calls[2].endsWith('/contents/server/update.json?ref=main'));
});

test('failed checks can retry, repeated checks share a verified result, and other versions stay hidden',async()=>{
  const records=[];
  const el=()=>({style:{setProperty(){}},isConnected:true,closest(s){return s==='[inert]'&&this.inert?this:null;},
    setAttribute(){},append(...items){records.push(...items);}});
  let checks=0;
  const fields={'check-updates':el(),'update-status':el(),'install-update':el(),'update-notes':el()};
  const document={documentElement:el(),body:{querySelectorAll:()=>[]},getElementById:id=>fields[id]||el(),createElement:el,addEventListener(){}};
  let dialogs=0;
  const scope={document,localStorage:{getItem:()=>null},App:{modal(){dialogs++;}},N:{textButton:()=>''},
    matchMedia:()=>({matches:false,addEventListener(){}})};
  scope.window=scope;
  runInNewContext(read('Shared/ui.js'),scope);
  scope.__TAURI__={core:{invoke:async command=>{
    assert.equal(command,'update_check');
    if(++checks===1)throw Error('offline');
    return JSON.stringify({version:'1.0.2',size:1048576,releases:['1.0.1','0.0.1','1.0.2','1.0.3'].map(version=>({version,en:'Change '+version}))});
  }}};
  runInNewContext(locales.bootstrap('Android').replace(/version:'[0-9.]+'/,"version:'1.0.0'"),scope);
  await scope.Locale.update();
  assert.equal(fields['check-updates'].textContent,'Retry');
  assert.equal(fields['check-updates'].disabled,false);
  // A response returning during the exit animation can populate the cache
  // but must not reopen a dialog that is already on its way out.
  const reply=scope.Locale.update();
  fields['update-status'].inert=true;
  await reply;
  assert.equal(dialogs,0);
  fields['update-status'].inert=false;
  await scope.Locale.update();
  await scope.Locale.update();
  assert.equal(dialogs,2);
  assert.equal(checks,2);
  assert.deepEqual(records.slice(0,5).map(item=>item.textContent),
    ['Download · 1.00 MiB','v1.0.2','Change 1.0.2','v1.0.1','Change 1.0.1']);
});
