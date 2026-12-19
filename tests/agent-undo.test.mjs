import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorState} from '@codemirror/state';
import {captureContext,plan} from '../Shared/agent-actions.js';
import {equal} from '../Shared/team-model.js';
import {validDate} from '../Shared/story-index.js';

const actor={id:'agent'};
const conflict=action=>assert.throws(action,/agent\.conflict/);
const propose=(...actions)=>plan(captureContext('book').snap,actions);
function fixture(text='序章\n海港。'){
  const c={id:'c',text,title:'潮',summary:'初稿',links:[]};
  const book={id:'b',title:'Test',chapters:[c],people:[{id:'p',name:'林',body:'行者',links:[]}],
    queue:[],story:[{id:'line',title:'航路',type:'timeline'}],boards:[],maps:[{id:'m',pins:[]}],trash:[]};
  const changes=[],notes=[],visits=[],snapshots=[];
  let next=0;
  Object.assign(globalThis,{
    App:{state:book,ui:{chapter:'c',map:'m'},changed:kind=>changes.push(kind),go:(...args)=>visits.push(args),
      snapshot:row=>snapshots.push(row.id),status(){},chapterTree(){},syncInput(){},flush:async()=>{}},
    N:{uid:()=>'new'+(++next)},StoryModel:{validDate},sameValue:equal,
    Presence:{agentNote:(card,spot)=>notes.push(spot),renderMembers(){}},
    Writer:{chapter:c,applyAgent(row,{from,to,insert}){row.text=row.text.slice(0,from)+insert+row.text.slice(to);}},
    document:{querySelector:()=>null},Dock:{visible:()=>false}
  });
  return {book,c,changes,notes,visits,snapshots};
}

test('one step, then the remainder, uses stable indices and never replays navigation',async()=>{
  const {book,c,changes,notes,visits,snapshots}=fixture(),original=structuredClone(book);
  const p=propose({op:'title',text:'潮汐'},{op:'person',name:'海'},{op:'append',text:'启程。'},
    {op:'summary',text:'再稿'},{op:'open',view:'write',id:'c'});
  assert.deepEqual(p.remaining(),[]);
  conflict(()=>p.apply(actor,true));
  await p.apply(actor);
  assert.deepEqual(p.remaining(),[0,1,2,3]);
  assert.deepEqual(snapshots,['c']);
  assert.equal(c.text,'序章\n海港。启程。');
  assert.deepEqual(visits,[['write','c']]);
  conflict(()=>p.apply(actor));
  for(const index of [-1,4,1.5,null,'1'])conflict(()=>p.check(true,index));
  changes.length=0;
  p.check(true,1);
  await p.apply(actor,true,1);
  assert.deepEqual(changes,['people']);
  assert.equal(notes.at(-1).kind,'people');
  assert.deepEqual(p.remaining(),[0,2,3]);
  assert.equal(p.steps[1].undone,true);
  assert.equal(book.people.length,1);
  conflict(()=>p.apply(actor,true,1));
  await p.apply(actor,true);
  assert.deepEqual(book,original);
  assert.deepEqual(snapshots,['c','c']);
  assert.deepEqual(p.remaining(),[]);
  assert.ok(p.steps.every(step=>step.undone));
  assert.equal(visits.length,1);
  conflict(()=>p.apply(actor,true));
});

test('batch preflight protects unrelated fields, individual undo ignores a conflicting sibling',async()=>{
  const {book,c}=fixture();
  const p=propose({op:'title',text:'风'},{op:'append',text:'出海。'},
    {op:'update',kind:'people',id:'p',field:'body',before:'行者',text:'旅人'});
  await p.apply(actor);
  c.title='合作者的标题';
  const before=structuredClone(book);
  conflict(()=>p.apply(actor,true));
  assert.deepEqual(book,before);
  assert.deepEqual(p.remaining(),[0,1,2]);
  await p.apply(actor,true,2);
  assert.equal(book.people[0].body,'行者');
  await p.apply(actor,true,1);
  assert.equal(c.title,'合作者的标题');
  assert.deepEqual(p.remaining(),[0]);
  conflict(()=>p.apply(actor,true));
});

test('several appends undo newest first and retain unrelated earlier writing',async()=>{
  const {c}=fixture();
  const history=[];
  for(const text of ['一。','二。','三。']){
    const p=propose({op:'append',text});
    await p.apply(actor);
    history.push(p);
  }
  conflict(()=>history[0].apply(actor,true));
  c.text=c.text.replace('序章','新写的开场');
  for(const p of history.reverse())await p.apply(actor,true,0);
  assert.equal(c.text,'新写的开场\n海港。');
});

test('a retained chapter version can disambiguate a shift, an evicted one cannot authorize relocation',async()=>{
  const {book,c}=fixture();
  book.versions=[];
  App.snapshot=row=>book.versions.push({chapterId:row.id,text:row.text});
  const p=propose({op:'append',text:'启程。'});
  await p.apply(actor);
  c.text='前言\n'+c.text;
  await p.apply(actor,true);
  assert.equal(c.text,'前言\n序章\n海港。');
  const next=propose({op:'append',text:'远航。'});
  await next.apply(actor);
  book.versions.length=0;
  c.text='又一节\n'+c.text;
  conflict(()=>next.apply(actor,true));
  assert.deepEqual(next.remaining(),[0]);
});

test('insert, selection and replace undo at a shifted range, preserving UTF-16 indices',async()=>{
  for(const op of ['insert','selection','replace']){
    const {c,notes}=fixture('🌙序章\n海港。');
    const from=c.text.indexOf('海');
    Writer.view={state:{selection:{main:{from,to:from+2}}}};
    const p=propose({op,before:'海港',text:'🌊\r\n码头'});
    await p.apply(actor);
    c.text='新序\n'+c.text;
    await p.apply(actor,true,0);
    assert.equal(c.text,'新序\n🌙序章\n海港。');
    assert.equal(notes.at(-1).from,from+3);
    assert.equal(notes.at(-1).to,from+3+(op==='insert'?0:2));
  }
});

test('undo refuses ambiguity, a missing target, a pre-existing copy and later typing at the end',async()=>{
  const {c}=fixture('序章\n海港。');
  const p=propose({op:'replace',before:'海港',text:'码头'});
  await p.apply(actor);
  for(const text of ['序章\n码头。序章\n码头。','序章\n港口。']){
    c.text=text;
    conflict(()=>p.apply(actor,true));
    assert.equal(c.text,text);
  }
  c.text='原有的码头。序章\n海港。';
  const copy=propose({op:'replace',before:'海港',text:'码头'});
  await copy.apply(actor);
  c.text='原有的码头。';
  conflict(()=>copy.apply(actor,true));
  const a=propose({op:'append',text:'A'});
  await a.apply(actor);
  c.text+='C';
  conflict(()=>a.apply(actor,true));
  c.text='原有的码头。用户改写A';
  conflict(()=>a.apply(actor,true));
});

test('an immutable editor document avoids text serialization, edits invalidate that fast path',async()=>{
  const {c}=fixture();
  const view=Writer.view={state:EditorState.create({doc:c.text})};
  let reads=0;
  Object.defineProperty(c,'text',{get(){reads++;return view.state.doc.toString();}});
  Writer.applyAgent=(_,change)=>{view.state=view.state.update({changes:change}).state;};
  const p=propose({op:'append',text:'启程。'});
  await p.apply(actor);
  const before=reads;
  await p.apply(actor,true);
  assert.equal(reads,before);
  assert.equal(c.text,'序章\n海港。');
  const next=propose({op:'replace',before:'海港',text:'码头'});
  await next.apply(actor);
  Writer.applyAgent(c,{from:3,to:5,insert:'港湾'});
  conflict(()=>next.apply(actor,true));
  assert.equal(c.text,'序章\n港湾。');
});

test('undo restores document identity only along an unbroken sequence of exact inverses',async()=>{
  const {c}=fixture();
  const view=Writer.view={state:EditorState.create({doc:c.text})};
  let reads=0;
  Object.defineProperty(c,'text',{get(){reads++;return view.state.doc.toString();}});
  Writer.applyAgent=(_,change)=>{view.state=view.state.update({changes:change}).state;};
  const append=async text=>{
    const p=propose({op:'append',text});
    await p.apply(actor);
    return p;
  };
  const first=await append('一'),second=await append('二'),third=await append('三');
  const before=reads;
  await third.apply(actor,true);
  await second.apply(actor,true);
  assert.equal(reads,before);
  const later=await append('四');
  Writer.applyAgent(c,{from:0,to:0,insert:'作者\n'});
  await later.apply(actor,true);
  await first.apply(actor,true);
  assert.equal(c.text,'作者\n序章\n海港。');
});

test('created records cannot be removed after editing or while referenced by children, pins or trash',async()=>{
  const {book}=fixture();
  const p=propose({op:'chapter',title:'新章'},{op:'person',name:'叶'},{op:'task',title:'校稿'},
    {op:'pin',name:'岸',x:1,y:2},{op:'event',title:'落潮',timeline:'航路'});
  await p.apply(actor);
  const person=book.people[1],links=[{kind:'people',id:person.id}];
  book.chapters.push({id:'child',parentId:p.steps[0].id});
  conflict(()=>p.apply(actor,true,0));
  book.maps[0].pins[0].links=links;
  conflict(()=>p.apply(actor,true,1));
  conflict(()=>p.apply(actor,true,3));
  book.maps[0].pins[0].links=[];
  book.trash.push({items:[{links}]});
  conflict(()=>p.apply(actor,true,1));
  book.trash.pop();
  book.queue[0].done=true;
  conflict(()=>p.apply(actor,true,2));
  const before=structuredClone(book);
  conflict(()=>p.apply(actor,true));
  assert.deepEqual(book,before);
  await p.apply(actor,true,1);
  assert.equal(book.people.length,1);
  await p.apply(actor,true,3);
  assert.equal(book.maps[0].pins.length,0);
  await p.apply(actor,true,4);
  assert.equal(book.story.length,1);
});

test('failed saves leave the live undo state intact and cannot replay mutations',async()=>{
  const {book,c}=fixture();
  const p=propose({op:'append',text:'出海。'},{op:'person',name:'月'});
  let reject;
  App.flush=()=>new Promise((_,fail)=>{reject=fail;});
  const saving=p.apply(actor);
  assert.deepEqual(p.remaining(),[0,1]);
  assert.throws(()=>p.apply(actor,true),/agent\.busy/);
  c.text='作者补充\n'+c.text;
  reject(Error('disk'));
  await assert.rejects(saving,/agent\.storage/);
  assert.deepEqual(p.remaining(),[0,1]);
  conflict(()=>p.apply(actor));
  App.flush=()=>{throw Error('disk');};
  await assert.rejects(p.apply(actor,true,0),/agent\.storage/);
  assert.equal(c.text,'作者补充\n序章\n海港。');
  assert.deepEqual(p.remaining(),[1]);
  conflict(()=>p.apply(actor,true,0));
  App.flush=async()=>{};
  await p.apply(actor,true);
  assert.equal(book.people.length,1);
  assert.deepEqual(p.remaining(),[]);
});

test('book and dialog guards apply to every step, except an inert closing dialog',async()=>{
  const {book}=fixture();
  const p=propose({op:'task',title:'校对'});
  await p.apply(actor);
  book.cloud={id:'different'};
  conflict(()=>p.apply(actor,true,0));
  delete book.cloud;
  App.state=structuredClone(book);
  conflict(()=>p.apply(actor,true,0));
  App.state=book;
  document.querySelector=()=>({closest:()=>null});
  assert.throws(()=>p.check(true,0),/agent\.busy/);
  document.querySelector=()=>({closest:selector=>selector==='[inert]'?{}:null});
  await p.apply(actor,true,0);
  assert.deepEqual(book.queue,[]);
});
