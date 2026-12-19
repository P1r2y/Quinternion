import assert from 'node:assert/strict';
import test from 'node:test';
import {collect,restoreCopy,choiceKey,settingsStore} from '../Shared/user-settings.js';

const agent='quinternion-agent.config.v1',profile='quinternion-profile',stats='quinternion-agent.metrics.v1';
function vault(){
  const data=new Map();
  return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),clear:()=>data.clear()};
}
function fixture(){
  const local=vault(),files=new Map(),errors=[],calls=[];
  const fs={dir:'default',selected:null,offline:false};
  async function invoke(action,value){
    calls.push(action);
    if(action==='pick'&&!fs.selected)return {cancelled:true};
    if(action==='pick')fs.dir=fs.selected;
    if(action==='reset')fs.dir='default';
    const dir=action.startsWith('data_')?'metrics':fs.dir;
    if(fs.offline&&dir==='external')throw Error('agent.storage');
    if(['save','reset','data_save'].includes(action)||action==='pick'&&!files.has(dir))files.set(dir,value);
    return {location:dir,custom:dir!=='default',value:files.get(dir)??null};
  }
  return {local,files,errors,fs,calls,open:()=>settingsStore(local,invoke,e=>errors.push(e.message))};
}
test('migrates legacy settings, profile and usage independently and reopens after WebView data loss',async()=>{
  const {local,open,files}=fixture();
  local.setItem(agent,JSON.stringify({name:'Test',model:'local',enabled:true,api:{auth:[12,78]}}));
  local.setItem(profile,JSON.stringify({name:'Writer'}));
  local.setItem(stats,'{"all":{"sum":{"calls":2}}}');
  local.setItem(choiceKey,'{"effort":"high"}');
  local.setItem('novel-draft','private manuscript');
  local.setItem('quinternion-positions','do not copy');
  const expected=collect(local);
  const one=open();await one.start();
  assert.equal(files.get('default'),expected);
  assert.doesNotMatch(expected,/manuscript|do not copy|calls/);
  assert.doesNotMatch(files.get('metrics'),/Writer|auth|private/);
  local.clear();await open().start();
  assert.equal(collect(local),expected);
  assert.equal(JSON.parse(local.getItem(stats)).all.sum.calls,2);
});
test('cancel, copy to an empty folder, restore another copy and return home',async()=>{
  const {local,fs,files,open}=fixture();
  local.setItem(profile,'{"name":"First"}');
  const settings=open();await settings.start();
  assert.equal((await settings.choose('pick')).cancelled,true);
  assert.equal(settings.location,'default');
  fs.selected='external';await settings.choose('pick');
  assert.equal(files.get('external'),files.get('default'));
  local.setItem(profile,'{"name":"Second"}');
  await settings.changed(false,true);
  fs.selected='default';assert.equal((await settings.choose('pick')).restored,true);
  assert.equal(local.getItem(profile),'{"name":"First"}');
  fs.selected='external';await settings.choose('pick');
  assert.equal(local.getItem(profile),'{"name":"Second"}');
  await settings.choose('reset');assert.equal(settings.custom,false);
  assert.equal(files.get('external'),files.get('default'));
});
test('offline folder cannot erase a newer local save or a pending removal',async()=>{
  const {local,fs,files,open,errors}=fixture();
  const s=open();await s.start();fs.selected='external';await s.choose('pick');
  local.setItem(agent,'{"enabled":true}');await s.changed(false,true);
  fs.offline=true;local.removeItem(agent);await s.changed(false,true);
  assert.equal(errors.length,1);await open().start();
  fs.offline=false;await open().start();
  assert.equal(local.getItem(agent),null);
  assert.equal(JSON.parse(files.get('external')).agent,null);
});
test('only selected values can be restored and a mixed invalid archive changes nothing',()=>{
  const local=vault();local.setItem(agent,'{"name":"mine"}');local.setItem('novel-draft','my chapter');
  assert.throws(()=>restoreCopy(local,'{"version":1,"profile":true}'));
  assert.equal(local.getItem(agent),'{"name":"mine"}');
  restoreCopy(local,'{"version":1,"preferences":{"novel-draft":"untrusted","ui-scale":"105"}}');
  assert.equal(local.getItem('novel-draft'),'my chapter');
  assert.equal(local.getItem('ui-scale'),'105');
});
test('failure to mirror a selected folder never lets an unrelated preference overwrite its data',async()=>{
  const {local,fs,files,open}=fixture();
  const original='{"name":"Original"}',other='{"name":"Selected"}';
  local.setItem(profile,original);
  const s=open();await s.start();
  files.set('external',JSON.stringify({version:1,profile:JSON.parse(other),preferences:{}}));
  fs.selected='external';
  const set=local.setItem;
  local.setItem=(k,v)=>{if(k===profile&&v===other)throw Error('quota');set(k,v);};
  await assert.rejects(s.choose('pick'),/quota/);
  assert.equal(s.location,'external');assert.equal(s.unavailable,true);
  local.setItem('ui-scale','110');await s.changed(false,true);await s.flush();
  assert.equal(JSON.parse(files.get('external')).profile.name,'Selected');
  const again=open();await again.start();await again.changed(false,true);await again.flush();
  assert.equal(local.getItem(profile),original);
  assert.equal(JSON.parse(files.get('external')).profile.name,'Selected');
  local.setItem=set;await open().start();
  assert.equal(local.getItem(profile),other);
});
test('a burst of usage updates is written once and never re-encrypts the profile',async()=>{
  const {local,calls,open}=fixture();const s=open();await s.start();calls.length=0;
  for(let n=0;n<200;n++){local.setItem(stats,JSON.stringify({n}));s.changed(true);}
  await s.flush();assert.deepEqual(calls,['data_save']);
});
