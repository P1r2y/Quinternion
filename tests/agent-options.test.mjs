import test from 'node:test';
import assert from 'node:assert/strict';
import {readUsage,addUsage,throughput,record,report,resetStats} from '../Shared/agent-stats.js';
import {contextLimit,modelsFor,modelLabel} from '../Shared/agent-options.js';
import {complete,buildRequest} from '../Shared/agent-worker.js';

test('usage is drawn from the provider, excluding subsets from totals',()=>{
  const responses={input_tokens:4000,output_tokens:200,total_tokens:4200,
    input_tokens_details:{cached_tokens:256},output_tokens_details:{reasoning_tokens:32}};
  const chat={prompt_tokens:4000,completion_tokens:200,prompt_tokens_details:{cached_tokens:256},
    completion_tokens_details:{reasoning_tokens:32}};
  assert.deepEqual(readUsage(responses),{total:4200,input:4000,output:200,cache:256,reasoning:32});
  assert.deepEqual(readUsage(responses),readUsage(chat));
  assert.deepEqual(addUsage(readUsage(responses),readUsage(chat)),{input:8000,output:400,total:8400,cache:512,reasoning:64});
  assert.equal(readUsage({output_tokens:Infinity,input_tokens:-1}),null);
  assert.equal(readUsage({output_tokens:42}).total,undefined);
  assert.equal(readUsage({prompt_tokens:0,completion_tokens:0}).total,0);
});

test('the final usage packet may arrive after text or with a compact completion event',()=>{
  const line=item=>'data: '+JSON.stringify(item)+'\n\n';
  const stream=line({choices:[{delta:{content:'test'},finish_reason:'stop'}]})+
    line({choices:[],usage:{prompt_tokens:43,completion_tokens:11}})+'data: [DONE]\n';
  assert.equal(complete(stream).usage.total,54);
  const value=complete(line({type:'response.output_text.delta',delta:'ok'})+
    line({type:'response.completed',response:{status:'completed',usage:{input_tokens:150,output_tokens:20}}}));
  assert.equal(value.usage.total,170);
  const job={history:[],context:{},protocol:'chat',mode:'ask',stream:true};
  assert.equal(buildRequest(job).stream_options.include_usage,true);
  assert.equal(buildRequest({...job,stream:false}).stream_options,undefined);
});
test('sustained TPS excludes reasoning and startup, short responses use whole-request timing',()=>{
  assert.deepEqual(throughput({output:100,reasoning:12},2400,400),{tokens:88,ms:2000,streaming:true});
  assert.deepEqual(throughput({output:20},600,560),{tokens:20,ms:600,streaming:false});
  assert.deepEqual(throughput(undefined,1000,500),{tokens:0,ms:0});
  assert.deepEqual(throughput({output:5,reasoning:5},1400,300),{tokens:0,ms:0});
});
test('editable model list keeps custom choices, alias and window size without restoring deleted presets',()=>{
  const cfg={model:'test/a',models:[{id:'test/a',alias:'One',limit:64000},{id:'test/a'},{id:'test/b'}]};
  assert.equal(modelsFor(cfg).length,2);
  assert.equal(modelLabel(cfg.model,cfg),'One');
  assert.equal(modelLabel(cfg.model,{...cfg,display:{modelName:false}}),'test/a');
  assert.equal(contextLimit({context_window:128000}),128000);
  assert.equal(contextLimit({context_length:-1}),0);
  assert.equal(contextLimit({max_context_length:'1000001'}),1000001);
  assert.equal(contextLimit({}),0);
});
test('usage history stores only counters and model IDs and caps recent model rows',()=>{
  const data=new Map();
  globalThis.localStorage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  try{
    resetStats();
    for(let i=0;i<56;i++)record('m'+i,{sent:1,done:1,usage:{input:140,output:60,total:200},text:'DO_NOT_LOG'});
    record('m55',{sent:1,failed:1});
    assert.equal(report().row.sent,57);
    assert.equal(report().models.length,48);
    assert.equal(report('session','m55').row.sent,2);
    assert.equal(report('today').row.usage.total,11200);
    assert.ok(![...data.values()][0].includes('DO_NOT_LOG'));
    resetStats();assert.equal(data.size,0);assert.equal(report().models.length,0);
  }finally{delete globalThis.localStorage}
});
