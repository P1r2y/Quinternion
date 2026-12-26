import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { capture, pinsFor, apply, restoreItems } from '../Shared/team-model.js';

import { textEdit } from '../Shared/client-changes.js';
import { validate } from '../server/validate.mjs';
import { checkBook } from '../server/wire.mjs';
import { expression } from '../Shared/widgets.js';

test('concurrent chapter edits survive deletion in either arrival order',()=>{
  const key='chapters/c',order='chapters/@',base={id:'c',text:'draft',title:'Chapter'};
  const edited={...base,text:'draft plus another writer'};
  const deleted={id:'t',kind:'chapters',items:[base]};
  const trash={'trash/t':deleted,'trash/@':['t']};
  for(const remoteDelete of [true,false]){
    const remote=remoteDelete?{[order]:[],...trash}:{[order]:['c'],[key]:edited};
    const ops=remoteDelete?[{key,before:base,after:edited}]:[
      {key:order,before:['c'],after:[]},{key,before:base,after:null},
      {key:'trash/t',before:null,after:deleted},{key:'trash/@',before:null,after:['t']}];
    const {result,conflicts}=apply(remote,ops);
    assert.deepEqual(result[key],edited);
    assert.deepEqual(result[order],['c']);
    assert.deepEqual(result['trash/t'],deleted);
    assert.ok(conflicts.some(c=>c.key===key&&c.field==='deletion'));
  }
  assert.equal(apply({[key]:base,[order]:['c']},[{key,before:base,after:null}]).result[key],undefined);
});
function fresh() {
  const window = { validateWork: validate };
  const source = readFileSync(new URL('../Shared/store.js', import.meta.url), 'utf8');
  runInNewContext(source, { window, N: { uid: randomUUID } });
  return structuredClone(window.Store.fresh());
}

test('restore keeps both drafts and remaps the parent of a colliding child',()=>{
  const book=fresh();
  book.chapters=[{id:'parent',title:'Live parent',text:''},{id:'child',title:'Live child',text:'new',parentId:'parent'}];
  const entry={kind:'chapters',items:[{id:'parent',text:'old parent',links:[{kind:'chapters',id:'child'}]},
    {id:'child',text:'old child',parentId:'parent'}]};
  assert.ok(restoreItems(book,entry,randomUUID));
  const [a,b,c,d]=validate(book).chapters;
  assert.equal(b.text,'new');assert.equal(d.text,'old child');
  assert.notEqual(a.id,c.id);assert.notEqual(b.id,d.id);
  assert.equal(d.parentId,c.id);assert.equal(c.links[0].id,d.id);
  assert.equal(entry.items[1].parentId,'parent');
});

test('overwriting or removing a concurrently edited nested field reports a conflict only once',()=>{
  const key='people/p',row=v=>({id:'p',fields:[{id:'f',key:'Origin',value:v}]});
  for(const after of [row('local'),{id:'p',fields:[]}]){
    const out=apply({[key]:row('remote')},[{key,before:row('initial'),after}]);
    assert.deepEqual(out.conflicts,[{key,field:'fields'}]);
    assert.deepEqual(out.result[key],after);
  }
  const independent=row('initial');independent.fields[0].key='Place';
  const out=apply({[key]:row('remote')},[{key,before:row('initial'),after:independent}]);
  assert.deepEqual(out.conflicts,[]);
  assert.deepEqual(out.result[key].fields,[{id:'f',key:'Place',value:'remote'}]);
});

test('duplicate history and trash identifiers cannot overwrite rows during import',()=>{
  const s=fresh(),v={id:'v',chapterId:s.chapters[0].id,title:'',text:'one',at:1};
  assert.throws(()=>validate({...s,versions:[v,{...v,text:'two'}]}));
  const t={id:'t',kind:'chapters',items:[{id:'c',text:'one'}],at:2};
  assert.throws(()=>validate({...s,trash:[t,{...t,items:[{id:'x',text:'two'}]}]}));
});

test('hosted images count as zero words without suppressing adjacent text',()=>{
  const window={};
  runInNewContext(readFileSync(new URL('../Shared/core.js',import.meta.url),'utf8'),{window});
  const tag='![山](quinternion-image:'+'d'.repeat(64)+')';
  assert.equal(window.N.count('北'+tag+'山 '+tag+'河'),3);
  assert.equal(window.N.count(tag),0);
  assert.ok(window.N.count(tag.slice(0,-1))>0);
});

test('a new workspace has no manuscript content or maps', () => {
  const book = validate(fresh());
  assert.equal(book.title, '');
  assert.equal(book.chapters.length, 1);
  assert.equal(book.chapters[0].text, '');
  assert.equal(book.chapters[0].title, '');
  assert.equal(book.boards[0].nodes.length, 0);
  for (const key of ['people', 'story', 'queue', 'maps', 'versions', 'trash']) {
    assert.deepEqual(book[key], []);
  }
  assert.equal(book.cloud, undefined);
  checkBook(capture(book));
});

test('pins follow image content and the original image stays local', () => {
  const book = fresh();
  const pin = { id: 'p', x: 5, y: 10, name: 'A', body: '', links: [] };
  const src = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
  const map = { id: 'm', kind: 'image', name: 'Map', src, pins: [pin] };
  book.maps.push(map);
  const shared = checkBook(capture(validate(book), false, null, null, true));
  assert.ok(!JSON.stringify(shared).includes(src));
  assert.deepEqual(pinsFor({ ...map, name: 'Other', pins: [] }, shared), [pin]);
  assert.deepEqual(pinsFor({ ...map, src: src + 'AA', pins: [] }, shared), []);
});

test('an unsupported map cannot enter an imported backup', () => {
  const book = fresh();
  book.maps.push({ id: 'm', kind: 'unknown', pins: [] });
  assert.throws(() => validate(book));
});

test('independent edits survive a multi-revision catch-up', () => {
  const key = 'chapters/c';
  const row = text => ({ id: 'c', text });
  const base = { [key]: row('AstoneZ') };
  const ops = [{ key, before: row('stone'), after: row('st-one') }];
  const batches = [[{ key, from: 0, to: 0, insert: 'A' }], [{ key, from: 6, to: 6, insert: 'Z' }]];
  const { result, conflicts } = apply(base, ops, batches);
  assert.deepEqual(conflicts, []);
  assert.equal(result[key].text, 'Ast-oneZ');
  assert.equal(base[key].text, 'AstoneZ');
});

test('an overlapping replacement is reported as a conflict', () => {
  const key = 'chapters/c';
  const row = text => ({ id: 'c', text });
  const ops = [{ key, before: row('abc'), after: row('axc') }];
  const { conflicts } = apply({ [key]: row('ayc') }, ops);
  assert.deepEqual(conflicts, [{ key, field: 'text' }]);
});

test('text patches never split a surrogate pair', () => {
  const edit = textEdit('a📕b', 'a📘b');
  assert.deepEqual(edit, { from: 1, to: 3, insert: '📘' });
});

test('widget expressions resolve named inputs and reject unknown functions', () => {
  const values = new Map([['hours', 3]]);
  assert.equal(expression('hours*5')(values), 15);
  assert.equal(expression('if(hours>2,hours^2,0)')(values), 9);
  assert.throws(() => expression('unknown(1)'));
});
