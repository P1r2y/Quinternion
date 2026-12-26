import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {buildRequest,complete,extract,parser,preview} from '../Shared/agent-worker.js';
import {captureContext,plan,lookup} from '../Shared/agent-actions.js';
import {equal} from '../Shared/team-model.js';
import {validDate} from '../Shared/story-index.js';
import {buildSync} from 'esbuild';
import {fileURLToPath} from 'node:url';

const request={locale:'zh-CN',mode:'review',name:'Ink',message:'revise',context:{},history:[],
  scope:'near',protocol:'responses',web:true,stream:true,model:'codex/gpt-6.1-terra',effort:'xhigh',fast:true};
const command='<qi>{"op":"append","text":"Hello"}</qi>';
const event=payload=>'data: '+JSON.stringify(payload)+'\r\n\r\n';
const delta=event({type:'response.output_text.delta',delta:command});
const end=(status='completed',output=[])=>event({type:'response.completed',response:{status,output}});
const message={type:'message',content:[{type:'output_text',text:command}]};

test('models receive per-conversation controls without credentials',()=>{
  const body=buildRequest({...request,key:'NEVER',auth:'NEVER'});
  assert.equal(body.model,request.model);assert.equal(body.service_tier,'priority');
  assert.equal(body.reasoning.effort,'xhigh');assert.equal(body.tools[0].type,'web_search');
  assert.ok(!JSON.stringify(body).includes('NEVER'));
  const chat=buildRequest({...request,protocol:'chat',fast:false,web:false,mode:'ask'});
  assert.equal(chat.reasoning_effort,'xhigh');
  assert.equal(chat.service_tier,undefined);assert.equal(chat.web_search_options,undefined);
});
test('partial SSE is preview only and split packets keep structured prose',()=>{
  const p=parser(),raw=delta+end();
  for(const c of raw)p.add(c);
  assert.equal(p.state.text,command);
  assert.deepEqual(preview(command,'review').draft,{op:'append',text:'Hello'});
  assert.deepEqual(extract(complete(raw).text,'review').actions,[{op:'append',text:'Hello'}]);
  assert.deepEqual(extract(command,'ask').actions,[]);
  assert.throws(()=>extract('<qi>{"op":"delete"}</qi>','auto'));
  assert.throws(()=>extract(command.repeat(9),'auto'));
  assert.throws(()=>extract(command.slice(0,-3),'auto'));
});
test('errors, cancellation, commentary and incomplete responses never become edits',()=>{
  for(const status of ['failed','in_progress','queued','cancelled','incomplete']){
    assert.throws(()=>complete(delta+end(status)));
    assert.throws(()=>complete(JSON.stringify({status,output:[message]})));
  }
  assert.throws(()=>complete(delta+'data: [DONE]\n'));
  assert.throws(()=>complete(delta+event({type:'response.output_item.done',item:{type:'message',status:'incomplete'}})+end()));
  for(const finish_reason of [null,'error','length','content_filter'])
    assert.throws(()=>complete(JSON.stringify({choices:[{message:{content:command},finish_reason}]})));
  const refusal=complete(JSON.stringify({output:[{type:'message',content:[{type:'refusal',refusal:command}]}]}));
  assert.equal(refusal.refused,true);
  assert.throws(()=>complete(delta+end('completed',[{...message,phase:'commentary'}])));
  assert.equal(complete(delta+end('completed',[{...message,phase:'commentary'},{...message,content:[{type:'output_text',text:'Only text'}]}])).text,'Only text');
});
test('compact gateway completion keeps the final answer following a search preamble',()=>{
  const final={type:'message',phase:'final_answer',status:'completed',content:[
    {type:'output_text',text:'A source',annotations:[{url:'https://example.org/'}]}
  ]};
  const raw=event({type:'response.output_item.done',item:{...message,phase:'commentary'}})
    +event({type:'response.web_search_call.completed'})
    +event({type:'response.output_item.done',item:final})+end();
  const value=complete(raw);
  assert.equal(value.text,'A source');assert.equal(value.searched,true);
  assert.equal(value.sources.length,1);assert.deepEqual(extract(value.text,'auto').actions,[]);
});
test('search sources use unique HTTPS destinations, never inline executable links',()=>{
  const urls=['https://example.com/article','javascript:alert(1)','https://example.com/article','https://user:pass@example.com'];
  const response={output:[{type:'web_search_call',status:'completed'},{type:'message',content:[{type:'output_text',text:'answer',annotations:urls.map(url=>({url}))}]}]};
  const answer=complete(JSON.stringify(response));
  assert.equal(answer.searched,true);
  assert.deepEqual(answer.sources.map(r=>r.url),[urls[0]]);
  assert.equal(complete(JSON.stringify({choices:[{message:{content:'Text'}}]})).text,'Text');
});
test('the agent runs as a bundled worker with local styles and no installer',()=>{
  const inputs=['agent-worker.js','agent-panel.css'].map(name=>fileURLToPath(new URL('../Shared/'+name,import.meta.url)));
  const {outputFiles}=buildSync({entryPoints:inputs,bundle:true,format:'iife',target:'chrome105',minify:true,outdir:'assets',write:false});
  const self={};
  runInNewContext(outputFiles.find(file=>file.path.endsWith('agent-worker.js')).text,{self,URL,Set});
  assert.equal(typeof self.onmessage,'function');
  assert.ok(outputFiles.find(file=>file.path.endsWith('agent-panel.css')).text.includes('.agent-panel'));
  const settings=readFileSync(new URL('../Shared/agent.js',import.meta.url),'utf8');
  assert.ok(!settings.includes('.qagent')&&!settings.includes('agent-install'));
  const csp=readFileSync(new URL('../Windows/tauri.conf.json',import.meta.url),'utf8');
  assert.ok(csp.includes("script-src 'self'")&&!csp.includes('unsafe-eval'));
});

function fixture(){
  const book={id:'b',title:'Test',chapters:[{id:'c',title:'Light',text:'Visit the harbour.',summary:'',links:[]}],
    people:[{id:'a',name:'Alice',body:'Collects seashells',links:[]}],story:[],maps:[],boards:[],queue:[],trash:[]};
  Object.assign(globalThis,{
    App:{state:book,ui:{chapter:'c'},changed(){},status(){},chapterTree(){},snapshot(){},syncInput(){},flush:async()=>{}},
    N:{uid:randomUUID},StoryModel:{validDate},Presence:{agentNote(){},renderMembers(){}},
    Writer:{chapter:book.chapters[0],applyAgent(c,{from,to,insert}){c.text=c.text.slice(0,from)+insert+c.text.slice(to);}},
    sameValue:equal,document:{querySelector:()=>null},Dock:{visible:()=>false}
  });
  return book;
}
test('book lookup is scoped, proposals fail as a group if the manuscript changes',async()=>{
  const book=fixture(),original=book.chapters[0].text;
  const near=captureContext('near'),all=captureContext('book');
  assert.throws(()=>lookup(near.snap,'shell'));
  assert.equal(lookup(all.snap,'shell')[0].id,'a');
  assert.deepEqual(captureContext('none').context,{});
  const ops=[{op:'person',name:'Jane'},{op:'replace',before:'harbour',text:'pier'}];
  const p=plan(near.snap,ops);book.chapters[0].text+='!';
  assert.throws(()=>p.apply({}));assert.equal(book.people.length,1);
  book.chapters[0].text=original;await p.apply({});assert.equal(book.people.length,2);
  await p.apply({},true);assert.equal(book.people.length,1);assert.equal(book.chapters[0].text,original);
});
test('stale parallel proposals and a changed target cannot overwrite later edits',async()=>{
  const book=fixture(),s=captureContext('near').snap;
  const first=plan(s,[{op:'append',text:'A'}]),second=plan(s,[{op:'append',text:'B'}]);
  await first.apply({});assert.throws(()=>second.apply({}));
  book.chapters[0].text+='C';assert.throws(()=>first.apply({},true));
  assert.ok(book.chapters[0].text.endsWith('AC'));
  const p=plan(captureContext('book').snap,[{op:'link',kind:'chapters',id:'c',targetKind:'people',targetId:'a'}]);
  await p.apply({});book.chapters[0].links.push({kind:'story',id:'extra'});assert.throws(()=>p.apply({},true));
});
test('extract tolerates common LLM JSON formatting quirks without weakening validation',()=>{
  const raw='<qi>{"op":"append","text":"第一段。\n\n\t第二段, }",\n}</qi>';
  assert.deepEqual(extract(raw,'review').actions,[{op:'append',text:'第一段。\n\n\t第二段, }'}]);
  const fenced='<qi>\n```json\n{"op":"append","text":"ok"}\n```\n</qi>';
  assert.deepEqual(extract(fenced,'review').actions,[{op:'append',text:'ok'}]);
  const escaped='<qi>{"op":"append","text":"a\\"b\\\\"}</qi>';
  assert.deepEqual(extract(escaped,'review').actions,[{op:'append',text:'a"b\\'}]);
  assert.throws(()=>extract('<qi>{"op":"read","catalog":"chapters"}</qi>','review'),/agent\.action/);
  assert.throws(()=>extract('<qi>not json</qi>','review'),err=>err.message==='agent.action'&&err.cause==='json');
  assert.throws(()=>extract('<qi>{"op":"delete"}</qi>','review'),err=>err.message==='agent.action'&&err.cause==='op:delete');
  const book=fixture(),snap=captureContext('book').snap;
  assert.equal(plan(snap,[{op:'chapter',title:'新章',parentId:''}]).steps[0].kind,'chapters');
  assert.equal(plan(snap,[{op:'event',title:'晨会',date:'2026-12-20',time:'9:00'}]).steps[0].text.includes('09:00'),true);
  assert.equal(plan(snap,[{op:'personFields',id:'a',fields:[{key:'年龄',value:18}]}]).steps[0].text,'年龄 · 18');
  assert.throws(()=>plan(snap,[{op:'append',text:'  '}]),err=>err.message==='agent.action'&&err.cause==='empty');
  assert.throws(()=>plan(snap,[{op:'replace',before:'harbour',text:'harbour'}]),err=>err.message==='agent.action'&&err.cause==='unchanged');
  assert.throws(()=>plan(snap,[{op:'append',text:'a'},{op:'append',text:'b'}]),err=>err.message==='agent.action'&&err.cause==='duplicate');
  assert.throws(()=>plan(snap,Array.from({length:9},()=>({op:'append',text:'x'}))),/agent\.limit/);
});
test('worker accepts read-only lookup tags with multi-line JSON or brief plain preambles',async()=>{
  const workerPath=fileURLToPath(new URL('../Shared/agent-worker.js',import.meta.url));
  const code=buildSync({entryPoints:[workerPath],bundle:true,format:'iife',target:'chrome105',write:false}).outputFiles[0].text;
  const self={},messages=[];
  runInNewContext(code,{self,postMessage:m=>messages.push(structuredClone(m)),URL,Set,clearTimeout,setTimeout});
  const send=(type,value)=>self.onmessage({data:{type,...value}});
  const respond=async text=>{
    const raw=JSON.stringify({choices:[{message:{content:text},finish_reason:'stop'}]});
    send('complete',{value:raw});await new Promise(r=>setImmediate(r));
  };
  send('start',{input:{...request,web:false,protocol:'chat',mode:'review',readBook:true,fileAccess:true,historyCount:1}});
  await respond('我先读取第一章。\n<qi>{\n  "op": "read",\n  "targets": [{"kind":"chapters","id":"c1"},],\n}</qi>');
  assert.equal(messages.at(-1).kind,'read');
  assert.deepEqual(messages.at(-1).body,{op:'read',targets:[{kind:'chapters',id:'c1'}]});
  send('complete',{value:[{id:'c1',text:'海港'}]});await new Promise(r=>setImmediate(r));
  await respond('我查一下对话。\n<qi>{"op":"find_message","query":"海港"}</qi>');
  assert.equal(messages.at(-1).kind,'history');
  send('complete',{value:[{role:'user',content:'海港'}]});await new Promise(r=>setImmediate(r));
  await respond('我找一下文件。\n<qi>{"op":"find_file","query":"设定"}</qi>');
  assert.equal(messages.at(-1).kind,'files');
  send('complete',{value:[]});await new Promise(r=>setImmediate(r));
  await respond('示例：\n~~~\n<qi>{"op":"read","catalog":"chapters"}</qi>\n~~~');
  assert.equal(messages.at(-1).type,'result');
  assert.deepEqual(messages.at(-1).actions,[]);
});
