import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {StoryIndex,validDate,displayDate,excludeOccurrence,singleOccurrence} from '../Shared/story-index.js';
import {apply,capture,diff,materialize,storyChanges} from '../Shared/team-model.js';
import {checkBook,checkedPatch,encodeChanges} from '../server/wire.mjs';
import {validate} from '../server/validate.mjs';

const line={id:'coast',title:'Harbour',type:'timeline'};
const holiday={id:'tide',title:'Tide',date:'2000-02-29',timeline:line.id,type:'holiday',yearly:true};
const scene=(id,date,time)=>({id,date,...(time?{time}:{}),title:id});
function workspace(story=[]){
  return {version:1,id:'mock',title:'',chapters:[],people:[],boards:[],queue:[],story,
    maps:[],stats:{},trash:[],versions:[],prefs:{}};
}

test('civil dates are exact over the whole supported range',()=>{
  for(const s of ['0001-01-01','0004-02-29','1600-02-29','2000-02-29','2011-12-30','9999-12-31'])assert.equal(validDate(s),true,s);
  for(const s of ['0000-01-01','1900-02-29','2025-02-29','2000-02-30','2020-04-31','2000-00-02','10000-01-01','today','2025-1-7',null])assert.equal(validDate(s),false,String(s));
});

test('each timeline owns its ordinary days, undated entries and holidays',()=>{
  const lost={...scene('lost','2020-01-01'),timeline:'removed'};
  const old=scene('prior','before winter');
  const index=new StoryIndex([holiday,old,line,lost,scene('home','2000-02-29'),{...scene('pending',''),timeline:line.id}]);
  assert.deepEqual(index.day('','2000-02-29').map(r=>r.id),['home']);
  assert.deepEqual(index.get('').undated,[old]);
  assert.equal(index.get(line.id).undated[0].id,'pending');
  assert.equal(index.day('','2020-01-01')[0],lost);
  assert.equal(index.get('coast').entries.length,1);
});

test('an annual rule starts on the chosen date, skips non-leap years and is never copied into storage',()=>{
  const rows=[line,holiday],before=JSON.stringify(rows);
  const index=new StoryIndex(rows);
  for(const year of [1996,2000,2001,2004,2100,2400,9999]){
    const count=[2000,2004,2400].includes(year)?1:0;
    assert.equal(index.day('coast',year+'-02-29').length,count);
    assert.equal(index.ordered('coast',String(year)).length,count);
  }
  assert.equal(index.ordered('coast').length,1);
  assert.equal(JSON.stringify(rows),before);
});

test('different schedules on one day remain sorted without mutating the source array',()=>{
  const date='2027-01-03';
  const rows=[scene('late',date,'21:05'),scene('early',date,'07:30'),
    {...scene('once',date),type:'holiday'},scene('previous','2026-01-02')];
  const index=new StoryIndex(rows);
  assert.deepEqual(index.ordered('').map(row=>row.id),['previous','once','early','late']);
  assert.deepEqual(index.day('',date).map(row=>row.id),['once','early','late']);
  assert.equal(index.day('','2028-01-03').length,0);
  assert.equal(rows[0].id,'late');
});

test('calendar definitions, repetitions and links survive backup, incremental sync and concurrent edits',()=>{
  const a=workspace([{...line},{...holiday,links:[{kind:'story',id:'news'}]},scene('news','')]);
  const b=validate(JSON.parse(JSON.stringify(a)));
  const base=checkBook(capture(a));
  b.story[1].title='Edited';b.story[1].time='10:00';
  const next=capture(b,false,base,new Set(['story/tide']));
  const changes=diff(base,next);
  assert.deepEqual(changes.map(row=>row.key),['story/tide']);
  const applied=checkedPatch(base,encodeChanges(changes,true,next));
  const peer=validate(materialize(applied,a,true,new Set(['story'])));
  assert.deepEqual(peer.story,b.story);
  a.story[1].body='Local';
  const merged=apply(applied,diff(base,capture(a)));
  assert.equal(merged.conflicts.length,0);
  assert.equal(merged.result['story/tide'].title,'Edited');
  assert.equal(merged.result['story/tide'].body,'Local');
  const empty=workspace([{...line}]);
  assert.deepEqual(materialize(checkBook(capture(empty)),empty,true,new Set(['story'])).story,empty.story);
});

test('single edits write one story record and retries do not lose changes',async()=>{
  const state=workspace([line,{...holiday},...Array.from({length:600},(_,i)=>scene('s'+i,''))]);
  const saved=[];
  let fail=true;
  const window={validateWork:validate};
  const desktop={incremental:true,load:async()=>({state,revision:8}),save:async patch=>{
    if(fail){fail=false;throw Error('retry');}
    saved.push(patch);return {revision:patch.revision+1};
  }};
  window.desktop=desktop;
  runInNewContext(readFileSync(new URL('../Shared/store.js',import.meta.url),'utf8'),{window,desktop});
  await window.Store.load();
  state.story[1].body='A';
  await assert.rejects(window.Store.save(state,new Set(['story/tide'])));
  await window.Store.save(state,new Set(['story/tide']));
  assert.equal(saved[0].upserts.length,1);
  assert.equal(saved[0].upserts[0].value.body,'A');
  assert.equal(saved[0].revision,8);
  state.story.reverse();
  state.story.at(-2).title='B';
  await window.Store.save(state,new Set(['story/tide']));
  const update=saved[1].upserts.find(u=>u.id==='tide');
  assert.equal(update.position,state.story.length-2);
  assert.equal(update.value.title,'B');
});

test('exceptions affect one year, including the first occurrence, without changing the series links',()=>{
  const rule={...holiday,links:[{kind:'chapters',id:'a'}]};
  const single=singleOccurrence(rule,'2000-02-29','special');
  assert.ok(excludeOccurrence(rule,'2000-02-29'));
  single.title='Only the first edition';
  single.links.length=0;
  const index=new StoryIndex([line,rule,single]);
  assert.equal(displayDate(rule),'2004-02-29');
  assert.deepEqual(index.day('coast','2000-02-29'),[single]);
  assert.deepEqual(index.ordered('coast','2000'),[single]);
  assert.deepEqual(index.ordered('coast','2004'),[rule]);
  assert.deepEqual(index.ordered('coast'),[single,rule]);
  assert.equal(rule.links.length,1);
  assert.equal(excludeOccurrence(rule,'2001-02-28'),false);
  assert.equal(excludeOccurrence(rule,'2000-02-29'),false);
  assert.throws(()=>singleOccurrence(rule,'2000-02-29','again'));
});

test('projected dates, time order, and append match on the grid and in the year list',()=>{
  const two=['2027','2024'].map((y,i)=>({...scene('f'+i,y+'-12-18','00:40'),type:'holiday',yearly:true}));
  const index=new StoryIndex(two);
  const date='2027-12-18';
  assert.deepEqual(index.day('',date).map(r=>r.id),['f1','f0']);
  assert.deepEqual(index.ordered('','2027'),index.day('',date));
  const added=scene('early',date,'00:05');
  two.push(added);
  assert.equal(index.appendEntry(added),true);
  assert.deepEqual(index.ordered('','2027').map(r=>r.id),['early','f1','f0']);
  assert.equal(index.byId.get('early'),added);
  assert.equal(displayDate(two[1],'2027'),date);
  assert.equal(index.appendEntry(added),false);
});

test('story update fast path is wire-identical to a full capture, with local map links removed',()=>{
  const state=workspace([line,{...holiday}]);
  const base=capture(state),idx=new StoryIndex(state.story);
  state.story[1].title='Changed';
  state.story[1].links=[{id:'local',kind:'maps'}];
  const find=id=>idx.byId.get(id);
  assert.deepEqual(storyChanges(base,new Set(['story/tide']),find),diff(base,capture(state)));
  assert.equal(storyChanges(base,new Set(['story/tide','story']),find),null);
  assert.equal(storyChanges(base,new Set(['story/unknown']),find),null);
});

test('new stories can be appended without rewriting previously stored rows',async()=>{
  const saved=[],state=workspace([line,{...holiday}]),desktop={incremental:true,load:async()=>({state,revision:1}),
    save:async patch=>{saved.push(patch);return {revision:patch.revision+1};}};
  const window={validateWork:validate,desktop};
  runInNewContext(readFileSync(new URL('../Shared/store.js',import.meta.url),'utf8'),{window,desktop});
  await window.Store.load();
  const row=scene('next','2027-10-01');
  state.story.push(row);
  await window.Store.save(state,new Set(['story/next']));
  assert.equal(saved[0].upserts.length,1);
  assert.equal(saved[0].upserts[0].position,2);
  row.title='New heading';
  await window.Store.save(state,new Set(['story/next']));
  assert.equal(saved[1].upserts[0].value.title,'New heading');
  await window.Store.save(state,new Set(['all']));
  assert.equal(saved[2].upserts.length,0);
});
