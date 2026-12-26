import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {distribution} from '../server/updates.mjs';
import platforms from '../scripts/platform.cjs';

const file=path=>new URL('../'+path,import.meta.url);
const read=path=>readFileSync(file(path),'utf8');
const workspace=read('Shared/workspace.css'),layout=read('Shared/layout.css');
const consoleCSS=read('server/admin.css'),ui=read('Shared/ui.js');
function variables(css,selector){
  const start=css.indexOf('{',css.indexOf(selector));
  return new Map([...css.slice(start+1,css.indexOf('}',start)).matchAll(/--([\w-]+)\s*:\s*([^;}]+)/g)]
    .map(([,k,v])=>[k,v.trim().replaceAll(' ','')]));
}
test('server surfaces keep Quinternion client palette, controls and spacing',()=>{
  for(const theme of [':root{',':root[data-theme=dark]']){
    const app=variables(workspace,theme),admin=variables(consoleCSS,theme);
    for(const k of ['bg','paper','pop','ink','muted','line','edge','subtle','hover','accent-soft','button-face','button-text','shadow']){
      assert.ok(app.has(k),theme+k);assert.equal(admin.get(k),app.get(k),theme+k);
    }
  }
  const shared=variables(layout,':root {'),base=variables(workspace,':root{'),admin=variables(consoleCSS,':root{');
  for(const k of ['space-1','space-2','space-3','space-4','space-5','space-6','space-8','control','button-radius','surface-radius','page-gap','form-inset']){
    assert.ok(shared.has(k),k);assert.equal(admin.get(k),shared.get(k),k);
  }
  for(const k of ['sidebar-width','bar-height','motion','ease'])assert.equal(admin.get(k),base.get(k),k);
  assert.match(admin.get('round'),/^QuinternionRound,/);
  assert.match(admin.get('hand'),/^QuinternionHand,/);
});
test('console dialogs follow the shared surface timing and respect reduced motion',()=>{
  const [,exit,enter]=ui.match(/:\(exit\?(\d+):(\d+)\);/);
  for(const ms of [enter,exit])assert.ok(consoleCSS.includes('animation:enter '+String(Number(ms)/1000).slice(1)+'s'));
  assert.ok(consoleCSS.includes('scale:.975'));
  assert.ok(consoleCSS.includes('prefers-reduced-motion:reduce'));
  const html=read('server/admin.html');
  assert.doesNotMatch(html,/<small\b|class="(?:hint|metric-foot|brand-section|chart-caption)"/);
  assert.doesNotMatch(read('server/admin.js'),/el\('(?:small|span)','(?:hint|muted metric-foot)'/);
});
test('both server typefaces cover the UI and ship with their notices',()=>{
  const {characters,sha256}=JSON.parse(read('scripts/console-glyphs.json'));
  for(const [name,hash] of Object.entries(sha256)){
    assert.equal(createHash('sha256').update(readFileSync(file('assets/type/'+name))).digest('hex'),hash,name);
    assert.ok(read('scripts/release.ps1').includes("'"+name+"'"));
  }
  const page=read('server/admin.html')+read('server/admin.js')+consoleCSS;
  const missing=new Set([...page].filter(c=>c.codePointAt(0)>=32&&!characters.includes(c)));
  assert.equal([...missing].join(''),'','Check the source and license, then run scripts/console-font.py');
  for(const license of ['ChillRound-OFL.txt','Xiaolai-OFL.txt']){
    assert.match(read('assets/type/'+license),/SIL OPEN FONT LICENSE Version 1\.1/);
    assert.ok(read('NOTICE.md').includes(license));
  }
  assert.doesNotMatch(consoleCSS,/url\(['"]?https?:/);
});

test('code-only server updates include exact supplemental fonts and their licenses',()=>{
  const code=platforms.serverSources(distribution);
  assert.deepEqual(Object.keys(code),distribution);
  const encoded=JSON.stringify(code);
  assert.ok(Buffer.byteLength(encoded)<=8*1024*1024);
  assert.ok(gzipSync(encoded,{level:9}).length<=2*1024*1024);
  const embedded=new Map([...code['admin.mjs'].matchAll(/embedded\.set\('([^']+)',Buffer\.from\('([^']+)','base64'\)\)/g)]
    .map(([,name,bytes])=>[name,Buffer.from(bytes,'base64')]));
  for(const name of ['Console.woff2','ConsoleHand.woff2','ChillRound-OFL.txt','Xiaolai-OFL.txt'])
    assert.deepEqual(embedded.get(name),readFileSync(file('assets/type/'+name)));
});
