import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {textEdit} from '../Shared/client-changes.js';
import {validate} from '../server/validate.mjs';

const source=readFileSync(new URL('../Shared/store.js',import.meta.url),'utf8');
const chapter=i=>({id:'c'+i,text:'正文'+i,title:'title '+i,parentId:null,summary:'',links:[]});

test('one moved chapter does not write the book, and sparse ranks survive restart and exhausted gaps',async()=>{
  const rows=new Map();
  let rev=1,last,fail=false;
  for(let i=0;i<1000;i++)rows.set('c'+i,{value:chapter(i),position:i});
  const disk=()=>[...rows.values()].sort((x,y)=>x.position-y.position);
  const desktop={
    incremental:true,
    async load(){
      const entries=disk();
      return {revision:rev,chapterPositions:entries.map(e=>e.position),
        state:{id:'work',version:1,title:'',chapters:entries.map(e=>({...e.value})),boards:[],queue:[],story:[],trash:[],versions:[],people:[],maps:[],stats:{}}};
    },
    async save(patch){
      assert.equal(patch.revision,rev);
      if(fail){fail=false;throw Error('interrupted');}
      last=patch;
      for(const row of patch.upserts)rows.set(row.id,structuredClone(row));
      for(const row of patch.deletes)rows.delete(row.id);
      return {revision:++rev};
    }
  };
  async function load(){
    const window={validateWork:validate,desktop};
    runInNewContext(source,{window,desktop,Writer:{textEdit}});
    return {store:window.Store,work:await window.Store.load()};
  }
  let {store,work}=await load();
  async function save(scope='chapters'){
    await store.save(work,new Set([scope]));
    const sorted=disk();
    assert.equal(new Set(sorted.map(r=>r.position)).size,work.chapters.length);
    assert.deepEqual(sorted.map(r=>r.value),work.chapters);
  }
  work.chapters.unshift(work.chapters.pop());
  await save();assert.equal(last.upserts.length,1);
  ({store,work}=await load());
  work.chapters[0].text+=' changed';await save('text/c999/day');
  assert.equal(last.upserts.length,1);
  fail=true;work.chapters.splice(10,0,chapter(1000));
  await assert.rejects(store.save(work,new Set(['chapters'])),/interrupted/);
  await save();
  for(let i=0;i<50;i++){
    work.chapters.splice(11,0,work.chapters.pop());
    await save();
    if(i===25)({store,work}=await load());
  }
  work.chapters.splice(6,102);await save();
  work.chapters.reverse();await save();
  const reread=await load();
  assert.deepEqual(reread.work.chapters,work.chapters);
});
