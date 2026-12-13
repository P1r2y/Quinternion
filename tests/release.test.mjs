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
  assert.equal(downloads[0].length,4);
  for(const ext of ['.exe','.apk','-Server.zip']){
    const entries=downloads[0].filter(link=>link.endsWith(ext));
    assert.equal(entries.length,1);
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
    await import('../render-worker.js');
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

test('the latest published manifest authenticates component versions and rejects edits', () => {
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
