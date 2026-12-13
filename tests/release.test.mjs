import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { verifyRelease } from '../server/updates.mjs';
import locales from '../scripts/localize.cjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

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
  for(const key of ['windows-en','windows-zh-CN','android-en','android-zh-CN','server']){
    const file=release.files[key];
    assert.match(file.sha256,/^[a-f0-9]{64}$/);
    assert.equal(file.name.startsWith('Quinternion-'+file.version+'-'),true);
  }
  assert.throws(()=>verifyRelease({...record,payload:record.payload+' '}));
});
