import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {buildSync} from 'esbuild';
import {buildRequest,complete,extract,preview} from '../Shared/agent-worker.js';

const file=fileURLToPath(new URL('../Shared/agent-worker.js',import.meta.url));
const bundle=buildSync({entryPoints:[file],bundle:true,format:'iife',target:'chrome105',minify:true,write:false}).outputFiles[0].text;
const input={protocol:'responses',mode:'review',scope:'book',history:[],context:{},message:'Revise',stream:true};
const line=value=>'data: '+JSON.stringify(value)+'\r\n\r\n';
const msg=(id,phase,text)=>({id,type:'message',role:'assistant',phase,status:'completed',content:[{type:'output_text',text}]});
const added=(output_index,item)=>line({type:'response.output_item.added',output_index,item});
const done=(output_index,item)=>line({type:'response.output_item.done',output_index,item});
const delta=(output_index,delta)=>line({type:'response.output_text.delta',output_index,delta});
const end=(output=[])=>line({type:'response.completed',response:{status:'completed',output}});
const command='<qi>{"op":"append","text":"DO_NOT_EXECUTE"}</qi>';

// Reproduce the bridge's incremental chunks and independent full-body
// delivery, with a deterministic clock for burst and cancellation checks.
function worker(options={}){
  const self={},messages=[],timers=new Map();
  let time=0,next=0;
  runInNewContext(bundle,{self,URL,Date:{now:()=>time},postMessage:m=>messages.push(structuredClone(m)),
    setTimeout:(fn,delay)=>{timers.set(++next,{fn,at:time+delay});return next},
    clearTimeout:id=>timers.delete(id)});
  const send=data=>self.onmessage({data});
  send({type:'start',input:{...input,...options}});
  return {messages,timers,
    tick(ms=45){
      time+=ms;
      for(const [id,timer] of timers)if(timer.at<=time){timers.delete(id);timer.fn();}
    },
    chunk(value){send({type:'delta',value});},
    async finish(value){send({type:'complete',value});await new Promise(resolve=>setImmediate(resolve));},
    rows(type){return messages.filter(m=>m.type===type)}
  };
}

test('public commentary updates one local row, excludes hidden output and never becomes an edit',async()=>{
  const w=worker(),id='PRIVATE_ID';
  const note=msg(id,'commentary','Checking sources.'+command);
  const answer=msg('a','final_answer','Ready.');
  const first=added(0,{type:'reasoning',id:'r',summary:[{text:'PRIVATE_REASONING'}]})+
    line({type:'response.reasoning_summary_text.delta',delta:'PRIVATE_REASONING'})+
    delta(0,'PRIVATE_REASONING')+added(1,{type:'message',role:'assistant',phase:'commentary',id})+
    line({type:'response.output_text.delta',item_id:id,delta:'Checking'});
  w.chunk(first);
  assert.equal(w.rows('activity')[0].text,'Checking');
  const middle=delta(1,' sources.<qi>')+delta(1,command.slice(4))+
    line({type:'response.output_text.annotation.added',output_index:1,annotation:{url:'https://example.org/PRIVATE_SOURCE'}});
  w.tick();w.chunk(middle);
  assert.equal(w.rows('activity').at(-1).text,'Checking sources.');
  assert.equal(w.rows('progress').length,0);
  const tail=done(1,{...note,phase:undefined})+done(2,answer)+end();
  await w.finish(first+middle+tail);
  const notes=w.rows('activity');
  assert.deepEqual(notes.map(m=>[m.kind,m.text,m.done]),[
    ['commentary','Checking',false],['commentary','Checking sources.',false],['commentary','Checking sources.',true]]);
  assert.equal(new Set(notes.map(m=>m.id)).size,1);
  assert.doesNotMatch(JSON.stringify(w.messages),/PRIVATE_|DO_NOT_EXECUTE/);
  assert.deepEqual(w.rows('result'),[{type:'result',reply:'Ready.',actions:[],sources:[],refused:false}]);
});

test('standard search events share a local ID, disclose no parameters and finish without repeated rows',async()=>{
  const w=worker({web:true});
  const search={type:'web_search_call',id:'PRIVATE_ID',action:{query:'PRIVATE_QUERY'},status:'completed'};
  const start=added(0,{...search,status:'in_progress'})+line({type:'response.web_search_call.searching',item_id:search.id});
  const stop=line({type:'response.web_search_call.completed',output_index:0})+done(0,search);
  w.chunk(start);w.tick();w.chunk(stop);
  assert.deepEqual(w.rows('activity').map(m=>[m.kind,m.text,m.done]),[['search','',false],['search','',true]]);
  await w.finish(start+stop+end([search,msg('a','final_answer','Ready.')]));
  assert.equal(w.rows('result')[0].reply,'Ready.');
  assert.equal(w.rows('activity').length,2);
  assert.equal(new Set(w.rows('activity').map(m=>m.id)).size,1);
  assert.doesNotMatch(JSON.stringify(w.messages),/PRIVATE_/);
});

test('non-streaming output and compact completions keep only final assistant text',async()=>{
  const w=worker();
  const mixed=[{type:'reasoning',content:[{type:'output_text',text:'PRIVATE_THOUGHT'}]},
    {...msg('other','commentary','PRIVATE_SYSTEM'),role:'system'},
    msg('n','commentary','Reviewing. https://example.org/PRIVATE_URL'),
    msg('b','analysis',command),msg('f','final_answer','Approved.')];
  await w.finish(JSON.stringify({output:mixed}));
  assert.deepEqual(w.rows('activity').map(m=>[m.text,m.done]),[['Reviewing.',true]]);
  assert.equal(w.rows('result')[0].reply,'Approved.');
  assert.doesNotMatch(JSON.stringify(w.messages),/PRIVATE_|DO_NOT_EXECUTE/);
  const note=msg('n','commentary',command);
  assert.throws(()=>complete(added(0,note)+done(0,{...note,phase:undefined})+end()),/agent.incomplete/);
  assert.throws(()=>complete(JSON.stringify({output:[note]})),/agent.incomplete/);
  assert.equal(complete(done(0,note)+delta(1,'Visible')+end()).text,'Visible');
});

test('a Chat status prefix is isolated from replies, literal examples, reasoning and commands',async()=>{
  const w=worker({protocol:'chat'});
  const chat=(content,finish_reason)=>line({choices:[{delta:{content,reasoning_content:'PRIVATE_REASONING'},finish_reason}]});
  const first=chat('<qi-progr'),second=chat('ess>Reviewing.'+command+'</qi-progress>\n');
  const last=chat([{type:'reasoning',text:'PRIVATE_REASONING'},{type:'text',text:'Result.'}],'stop');
  w.chunk(first);w.tick();w.chunk(second);
  assert.equal(w.rows('progress').length,0);
  assert.equal(w.rows('activity')[0].text,'Reviewing.');
  await w.finish(first+second+last);
  assert.deepEqual(w.rows('result')[0].actions,[]);
  assert.equal(w.rows('result')[0].reply,'Result.');
  assert.doesNotMatch(JSON.stringify(w.messages),/PRIVATE_|DO_NOT_EXECUTE/);
  const example='~~~xml\n<qi-progress>Example</qi-progress>\n~~~';
  assert.equal(extract(example,'review').reply,example);
  assert.throws(()=>extract('<qi-progress>Open '+command,'review'),/agent.incomplete/);
  assert.throws(()=>extract('Intro <qi-progress>'+command+'</qi-progress>','review'),/agent.incomplete/);
});

test('operation policy limits prompts, previews, lookup requests and whole action batches',async()=>{
  const allowedOps=['append','unknown','UNTRUSTED_OPERATION'];
  const prompt=buildRequest({...input,allowedOps}).instructions;
  assert.match(prompt,/Only these operations are permitted: append\./);
  assert.doesNotMatch(prompt,/UNTRUSTED_OPERATION|selection:|find:|pin:/);
  assert.match(buildRequest({...input,allowedOps:[]}).instructions,/Conversation only/);
  assert.equal(preview(command,'auto',[]).draft,undefined);
  assert.equal(preview(command,'auto',allowedOps).draft.op,'append');
  assert.equal(extract(command,'auto').actions.length,1);
  assert.throws(()=>extract(command,'auto',null),/agent.permission/);
  const updates=['update','event'];
  const update=kind=>'<qi>'+JSON.stringify({op:'update',kind})+'</qi>';
  assert.match(buildRequest({...input,allowedOps:updates}).instructions,/update: kind story,/);
  assert.throws(()=>extract(update('people'),'auto',updates),/agent.permission/);
  assert.equal(extract(update('story'),'auto',updates).actions.length,1);
  assert.throws(()=>extract(command+'<qi>{"op":"person","name":"Test"}</qi>','auto',allowedOps),/agent.permission/);
  for(const op of [command,'<qi>{"op":"find","query":"PRIVATE_QUERY"}</qi>']){
    const w=worker({allowedOps:[],mode:'auto'});
    w.chunk(delta(0,op));await w.finish(delta(0,op)+end());
    assert.equal(w.rows('request').length,1);
    assert.equal(w.rows('result').length,0);
    assert.equal(w.rows('error')[0].code,'agent.permission');
    assert.doesNotMatch(JSON.stringify(w.messages),/DO_NOT_EXECUTE|PRIVATE_QUERY/);
  }
});

test('alternating item keys, collapsed search events and literal command examples stay isolated',async()=>{
  const note=msg('n','commentary',command);
  const mixed=line({type:'response.output_item.added',item:{id:'n',type:'message',phase:'commentary'}})+
    delta(0,command)+line({type:'response.output_item.done',item:note});
  assert.throws(()=>complete(mixed+end()),/agent.incomplete/);
  const w=worker();
  const search={type:'web_search_call',status:'completed'};
  await w.finish(mixed+line({type:'response.web_search_call.completed'})+
    line({type:'response.output_item.done',item:search})+end([note,search,msg('a','final_answer','Safe')]));
  assert.equal(w.rows('activity').length,1);
  assert.deepEqual(w.rows('result')[0].actions,[]);
  const example='~~~xml\n'+command+'\n~~~';
  assert.deepEqual(extract(example,'auto'),{reply:example,actions:[]});
  assert.equal(preview(example,'auto').draft,undefined);
  assert.equal(extract(command+'\n'+example,'auto').actions.length,0);
});

test('compatibility gateways cannot turn a leading private block into a preview or operation',async()=>{
  for(const tag of ['think','analysis','reasoning']){
    const block='<'+tag+'>PRIVATE'+command+'</'+tag+'>';
    for(let n=1;n<block.length;n++)assert.deepEqual(preview(block.slice(0,n),'auto'),{reply:''});
    assert.throws(()=>extract(block.slice(0,-1),'auto'),/agent.incomplete/);
    assert.deepEqual(extract(block+'Visible','auto'),{reply:'Visible',actions:[]});
  }
  const w=worker({protocol:'chat'});
  const chat=content=>line({choices:[{delta:{content}}]});
  const hidden=chat('<think>PRIVATE'+command),visible=chat('</think><qi-progress>Public</qi-progress>\nVisible');
  w.chunk(hidden);w.tick();w.chunk(visible);
  await w.finish(hidden+visible+'data: [DONE]\n');
  assert.equal(w.rows('activity')[0].text,'Public');
  assert.equal(w.rows('result')[0].reply,'Visible');
  assert.doesNotMatch(JSON.stringify(w.messages),/PRIVATE|DO_NOT_EXECUTE/);
});

test('append frames reconstruct both reply and draft, revisions replace and completion cancels pending work',async()=>{
  const w=worker();
  const values=['Hello',' world',' <qi>{"op":"append","text":"A','BC','D"}</qi>'];
  let raw='',reply='',draft='';
  for(const value of values){const data=delta(0,value);raw+=data;w.chunk(data);w.tick();}
  for(const m of w.rows('progress')){
    reply=(m.append?reply:'')+m.reply;
    draft=(m.draftAppend?draft:'')+(m.draft?.text||'');
  }
  assert.equal(reply,'Hello world');assert.equal(draft,'ABCD');
  assert.ok(w.rows('progress').some(m=>m.append));
  assert.ok(w.rows('progress').some(m=>m.draftAppend));
  const correction=done(0,msg('a','final_answer','Corrected'));
  w.chunk(correction);
  assert.equal(w.rows('progress').at(-1).append,undefined);
  assert.equal(w.rows('progress').at(-1).reply,'Corrected');
  w.chunk(delta(1,command));assert.equal(w.timers.size,1);
  await w.finish(raw+correction+end());w.tick();
  assert.equal(w.timers.size,0);
  assert.deepEqual(w.rows('result')[0].actions,[]);
  assert.equal(w.messages.at(-1).type,'result');
});

test('burst updates are coalesced and native-paced traffic sends at most the new preview text',async()=>{
  for(const pace of [0,45]){
    const w=worker(),piece='新'.repeat(32),single=delta(0,piece),count=1000;
    for(let i=0;i<count;i++){w.tick(pace);w.chunk(single);}
    w.tick();await w.finish(single.repeat(count)+end());
    assert.ok(w.rows('progress').length<=(pace?count:2));
    assert.equal(w.rows('progress').map(m=>m.reply).join(''),piece.repeat(count));
    assert.equal(w.rows('result')[0].reply,piece.repeat(count));
  }
});
