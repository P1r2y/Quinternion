import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {buildSync} from 'esbuild';
import {watchRun} from '../Shared/agent-transport.js';

const code=buildSync({entryPoints:[fileURLToPath(new URL('../Shared/agent-worker.js',import.meta.url))],
  bundle:true,format:'iife',target:'chrome105',write:false}).outputFiles[0].text;
const command=o=>'<qi>'+JSON.stringify(o)+'</qi>';
const read=offset=>command({op:'read',targets:[{id:'c1',offset}]});
const edit=command({op:'append',text:'new text'});
const line=o=>'data: '+JSON.stringify(o)+'\n\n';
const chat=content=>JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]});
const step=()=>new Promise(r=>setImmediate(r));

function worker(opts={}){
  const self={},events=[],timers=new Map();let id=0;
  runInNewContext(code,{self,URL,postMessage:m=>events.push(structuredClone(m)),
    setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id;},clearTimeout:i=>timers.delete(i)});
  const send=data=>self.onmessage({data});
  send({type:'start',input:{message:'Go',scope:'book',context:{},history:[],mode:'review',
    protocol:'chat',stream:true,readBook:true,allowedOps:['append','find'],preflight:true,...opts}});
  return {events,timers,last:()=>events.at(-1),of:type=>events.filter(e=>e.type===type),
    async complete(value){send({type:'complete',value});await step();},
    async fail(code,detail){send({type:'failed',code,detail});await step();},
    async retry(){
      assert.equal(timers.size,1);
      for(const [key,t] of timers){assert.ok(t.ms>=800);timers.delete(key);t.fn();}
      await step();
    }};
}

test('a dropped stream retries the same step, never an earlier read or an incomplete proposal',async()=>{
  const w=worker();
  await w.complete(chat(read(0)));
  assert.equal(w.last().kind,'read');
  await w.complete([{id:'c1',text:'harbor'}]);
  const before=w.last().body;
  await w.complete(line({choices:[{delta:{content:edit}}]})+'data: {"cho');
  assert.equal(w.last().reason,'stream');
  assert.equal(w.of('result').length,0);
  await w.retry();
  assert.deepEqual(w.last().body,before);
  await w.complete(chat('Updated. '+edit));
  assert.equal(w.last().kind,'validate');
  assert.equal(w.of('result').length,0);
  await w.complete(true);
  assert.deepEqual(w.last().actions,[{op:'append',text:'new text'}]);
  assert.equal(w.of('request').filter(m=>m.kind==='read').length,1);
  assert.equal(w.of('result').length,1);
});

test('retry is bounded per request and task, and never retries explicit errors or refusals',async()=>{
  for(const code of ['agent.network','agent.http.502','agent.http.503','agent.http.504']){
    const w=worker();
    await w.fail(code);
    assert.equal(w.last().reason,'network');
    await w.retry();await w.fail(code);
    assert.equal(w.last().code,code);
    assert.equal(w.of('request').length,2);
    assert.equal(w.timers.size,0);
  }
  const w=worker();
  for(let i=0;i<2;i++){
    await w.fail('agent.network');await w.retry();
    await w.complete(chat(read(i)));await w.complete([{text:'old'}]);
  }
  await w.fail('agent.network');
  assert.equal(w.last().code,'agent.network');
  assert.equal(w.of('recovery').length,2);
  for(const raw of [line({type:'response.failed'}),line({type:'response.incomplete'}),
    JSON.stringify({status:'cancelled'}),JSON.stringify({choices:[{finish_reason:'content_filter'}]})]){
    const refusal=worker();await refusal.complete(raw);
    assert.equal(refusal.last().type,'error');assert.equal(refusal.timers.size,0);
  }
});

test('only one correction for a malformed or invalid proposal, never a permission escalation',async()=>{
  for(const detail of ['duplicate','empty','time']){
    const w=worker();
    await w.complete(chat(edit));assert.equal(w.last().kind,'validate');
    await w.fail('agent.action',detail);
    assert.equal(w.of('recovery')[0].reason,'repair');
    assert.equal(w.last().kind,'chat');
    assert.match(w.last().body.messages[0].content,/No edits were applied/);
    await w.complete(chat(edit));await w.fail('agent.action',detail);
    assert.equal(w.last().code,'agent.action');assert.equal(w.last().detail,detail);
    assert.equal(w.of('result').length,0);
  }
  const w=worker();
  await w.complete(chat('<qi>{"op":"append","text":"incomplete" xyz}</qi>'));
  assert.equal(w.last().kind,'chat');
  assert.doesNotMatch(JSON.stringify(w.last()),/incomplete" xyz/);
  await w.complete(chat(command({op:'bookTitle',text:'Denied'})));
  assert.equal(w.last().code,'agent.permission');
  assert.equal(w.of('recovery').length,1);
  const conflict=worker();
  await conflict.complete(chat(edit));await conflict.fail('agent.conflict');
  assert.equal(conflict.last().code,'agent.conflict');assert.equal(conflict.of('recovery').length,0);
});

test('a completed progress-only response can lead to a real final answer without exposing its command',async()=>{
  const w=worker({protocol:'responses'});
  const output=[{type:'message',phase:'commentary',content:[{type:'output_text',text:'Checking.'+edit}]}];
  await w.complete(JSON.stringify({status:'completed',output}));
  assert.equal(w.last().kind,'responses');
  assert.doesNotMatch(JSON.stringify(w.last()),/new text/);
  await w.complete(JSON.stringify({output:[{type:'message',content:[{type:'output_text',text:'Done'}]}]}));
  assert.deepEqual(w.last().actions,[]);assert.equal(w.last().reply,'Done');
});

test('adjacent reads are batched, larger tasks can complete, and duplicate lookups cannot spin',async()=>{
  const w=worker();
  await w.complete(chat(read(0)+'\n'+read(1)));
  assert.equal(w.last().kind,'read');assert.equal(w.last().body.targets.length,2);
  await w.complete([{id:'c1',text:'excerpt'}]);
  for(let i=2;i<11;i++){
    await w.complete(chat(read(i)));assert.equal(w.last().kind,'read');
    await w.complete([{text:'excerpt'+i+'x'.repeat(16000)}]);
    assert.ok(w.last().body.messages.at(-1).content.length<97000);
  }
  await w.complete(chat('Done.'));
  assert.equal(w.last().reply,'Done.');
  const cycle=worker();
  await cycle.complete(chat(read(1)));await cycle.complete([{id:'c1',text:'keep'}]);
  await cycle.complete(chat(read(1)));
  assert.equal(cycle.of('recovery').at(-1).reason,'finish');
  assert.equal(cycle.last().kind,'chat');
  assert.match(cycle.last().body.messages[0].content,/Finish now/);
  await cycle.complete(chat(read(1)));
  assert.equal(cycle.last().code,'agent.lookup');
  assert.equal(cycle.of('request').filter(m=>m.kind==='read').length,1);
});

test('activity refreshes a single idle timer, with a hard stop and immediate cleanup on cancellation',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let now=0;
  const tick=ms=>{now+=ms;t.mock.timers.tick(ms);};
  const controller=new AbortController(),errors=[];
  const watch=()=>watchRun(controller.signal,e=>errors.push(e.message),()=>now);
  const touch=watch();
  for(let i=0;i<6;i++){tick(60000);touch()}
  assert.deepEqual(errors,[]);
  tick(299999);assert.deepEqual(errors,[]);
  tick(1);assert.deepEqual(errors,['agent.timeout']);
  const live=watch();
  for(let i=0;i<30;i++){tick(60000);live()}
  assert.equal(errors.at(-1),'agent.duration');
  watch();controller.abort();tick(300001);
  assert.equal(errors.length,2);
});

test('the last read still leaves a final model call and one valid proposal',async()=>{
  const w=worker();
  for(let i=0;i<12;i++){
    await w.complete(chat(read(i)));
    assert.equal(w.last().kind,'read');
    await w.complete([{text:'excerpt '+i}]);
  }
  assert.match(w.last().body.messages[0].content,/Finish now/);
  assert.match(w.last().body.messages.at(-1).content,/excerpt 11/);
  await w.complete(chat(edit));assert.equal(w.last().kind,'validate');
  await w.complete(true);
  assert.equal(w.of('result').length,1);
  assert.equal(w.of('request').filter(r=>r.kind==='read').length,12);
});

test('a broken operation in a complete envelope gets one correction, stale data is never applied',async()=>{
  const w=worker({mode:'auto'});
  await w.complete(chat(edit.slice(0,-5)));
  assert.equal(w.of('recovery')[0].reason,'repair');
  assert.equal(w.of('request').some(x=>x.kind==='validate'),false);
  await w.complete(chat(edit));await w.fail('agent.conflict');
  assert.equal(w.last().code,'agent.conflict');
  assert.equal(w.of('result').length,0);
});

test('one bad response cannot mix reads and writes or bypass revoked capabilities',async()=>{
  const w=worker();
  await w.complete(chat(read(0)+edit));
  assert.equal(w.of('request').some(m=>m.kind==='read'||m.kind==='validate'),false);
  await w.complete(chat(command({op:'find_file',query:'notes'})));
  assert.equal(w.last().code,'agent.permission');
  assert.equal(w.of('result').length,0);
  const denied=worker({readBook:false});
  await denied.complete(chat(read(0)+read(1)));
  assert.equal(denied.last().code,'agent.permission');
  assert.equal(denied.of('recovery').length,0);
});
