import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {parts,bookSnapshot,selectBook,selectHistory,historyBytes,pack,unpack,encodeBackup,decodeBackup,maxBackupBytes} from '../Shared/backup-format.js';
import {validate} from '../server/validate.mjs';
import {defaults} from '../Shared/setting-schema.js';

function fixture(){
  const text='雨落在码头，来往的船停泊在此。'.repeat(120);
  const s={version:1,id:'story',title:'潮汐',stats:{},prefs:{theme:'dark',boardViews:{a:2}},chapters:[
    {id:'a',title:'第一章',text,links:[{kind:'people',id:'p'},{kind:'chapters',id:'b'}]},
    {id:'b',title:'第二章',text:'第二章',parentId:'a'}],
    people:[{id:'p',name:'水手',links:[{kind:'chapters',id:'a'}]}],
    queue:[],story:[{id:'e',title:'潮汐',date:'2026-12-01'}],
    boards:[{id:'b1',name:'图',nodes:[],edges:[]}],
    maps:[{id:'m',name:'港口',kind:'image',src:'data:image/png;base64,AQID',pins:[{id:'x',name:'桥',x:10,y:10,links:[{kind:'people',id:'p'}]}]}],
    trash:[{id:'z',at:4,kind:'people',items:[{id:'del',name:'删除'}]}],versions:[],cloud:{token:'never'},team:{key:'private'}};
  for(let i=0;i<18;i++)s.versions.push({id:'v'+i,chapterId:i%3?'a':'b',title:'旧名',text:i%3?text.slice(0,410)+'🌧️'+i+text.slice(420):'第二章'+i,at:1000+i});
  s.versions.push({id:'stray',chapterId:'no-longer-here',title:'旧章',text:'未删除的记录',at:1111});
  s.versions.push({id:'same',chapterId:'a',title:'与正文相同',text,at:1112});
  return s;
}
test('qbook and compact JSON estimates are byte-exact and do not change the book',async()=>{
  const s=fixture(),original=structuredClone(s);
  for(const format of ['qbook','json']){
    const opts={...defaults(),'backup.format':format};
    const estimate=await encodeBackup(s,opts,true);
    const data=await encodeBackup(s,opts);
    const file=format==='qbook'?data.blob:new Blob([data.content]);
    assert.equal(file.size,estimate.size);
    assert.equal(estimate.blob??estimate.content??null,null);
    assert.equal(estimate.total,20);assert.equal(estimate.kept,20);
    const decoded=await decodeBackup(file);
    assert.deepEqual(decoded.omitted,[]);
    assert.deepEqual(validate(decoded.book),{...original,cloud:null,team:null});
    assert.deepEqual(s,original);
    if(format==='qbook')assert.ok(file.size<JSON.stringify(original).length/4);
    else assert.doesNotMatch(data.content,/never|private/);
  }
});
test('a reusable estimate decodes to precisely the same selected content as export',async()=>{
  const s=fixture();
  const opts={...defaults(),'backup.history':'count','backup.perChapter':2};
  const preview=await encodeBackup(s,opts,'preview');
  const data=await encodeBackup(s,opts);
  assert.equal(preview.size,preview.blob.size);
  assert.deepEqual(await decodeBackup(preview.blob),await decodeBackup(data.blob));
});
test('partial exports keep mandatory chapters, drop missing references and preserve originals',async()=>{
  const s=fixture(),original=structuredClone(s);
  const options={...defaults(),'backup.include':['maps','trash'],'backup.history':'count','backup.perChapter':1};
  const selected=selectBook(s,options);
  assert.deepEqual(selected.chapters[0].links,[{kind:'chapters',id:'b'}]);
  assert.equal(selected.maps[0].pins[0].links.length,0);
  assert.equal(selected.trash.length,0);
  assert.equal(selected.prefs.boardViews,undefined);
  assert.deepEqual(selected.versions.map(v=>v.id),['v15','stray','same']);
  for(const type of ['qbook','json']){
    const file=await encodeBackup(s,{...options,'backup.format':type});
    const {book,omitted}=await decodeBackup(file.blob||new Blob([file.content]));
    validate(book);
    assert.ok(omitted.includes('people')&&omitted.includes('versions'));
    assert.ok(!Object.hasOwn(book,'backupInfo'));
    assert.deepEqual(s,original);
  }
});
test('history limits count whole versions newest first, do not split multi-byte characters',()=>{
  const s=fixture(),list=s.versions;
  assert.equal(selectHistory(list),list);
  const cap=historyBytes(list.slice(-3));
  assert.deepEqual(selectHistory(list,0,(cap+.5)/1e6),list.slice(-3));
  assert.deepEqual(selectHistory(list,0,.000001),[]);
  assert.equal(selectHistory(list,2).length,5);
  assert.equal(selectBook(s,{'backup.history':'none'}).versions.length,0);
  assert.deepEqual(selectBook(s,{'backup.history':'size','backup.historyMB':(cap+.5)/1e6}).versions,list.slice(-3));
  assert.equal(list.length,20);
  assert.ok(parts.every(k=>Object.hasOwn(bookSnapshot(s),k)));
});
test('excluding the trash also excludes historical copies of chapters absent from the manuscript',()=>{
  const s=fixture();
  const exported=selectBook(s,{'backup.include':['chapters']});
  assert.ok(exported.versions.every(v=>v.chapterId==='a'||v.chapterId==='b'));
  assert.equal(s.versions.length,20);
  assert.equal(selectBook(s,defaults()).versions.length,20);
});
test('reverse patches preserve mixed Unicode and interleaved chapter histories exactly',()=>{
  const book=fixture();
  for(const c of book.chapters)c.text='abc🧭'+'long line'.repeat(60);
  for(const [i,v] of book.versions.entries())v.text='abc'+(i%2?'🌳':'🚢')+'long line'.repeat(60);
  const packed=pack(book);
  assert.ok(packed.book.versions.some(([,op])=>typeof op==='object'&&op));
  assert.deepEqual(unpack(packed),book);
  const one=packed.book.versions.at(-1);
  one[1]={from:4,to:5,insert:'x'};
  assert.throws(()=>unpack(packed),/invalid/);
  one[1]={from:8,to:0,insert:'x'};
  assert.throws(()=>unpack(packed),/invalid/);
});
test('invalid envelopes, truncated gzip, unsafe history and oversized inputs do not import',async()=>{
  const s=fixture(),bad=pack(s);
  bad.version=2;
  await assert.rejects(decodeBackup(new Blob([gzipSync(JSON.stringify(bad))])),/invalid/);
  const data=await encodeBackup(s,defaults());
  await assert.rejects(decodeBackup(data.blob.slice(0,-4)));
  await assert.rejects(decodeBackup({size:maxBackupBytes+1}),/large/);
  const broken=pack(s);broken.book.versions.at(-1)[0].chapterId='missing';
  await assert.rejects(decodeBackup(new Blob([gzipSync(JSON.stringify(broken))])),/invalid/);
});
test('unmodified legacy JSON imports without credentials and without a pack header',async()=>{
  const old=fixture();
  const read=await decodeBackup(new Blob([JSON.stringify(old,null,2)]));
  assert.deepEqual(read.book,{...old,cloud:null,team:null});
  assert.deepEqual(read.omitted,[]);
  const android=await decodeBackup(new Blob([gzipSync(JSON.stringify(old))]));
  assert.deepEqual(android,read);
  await assert.rejects(decodeBackup(new Blob([JSON.stringify({...old,prefs:'bad'})])),/invalid/);
});
