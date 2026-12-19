import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSync} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {captureContext,plan,showDraft,readBook,lookup} from '../Shared/agent-actions.js';
import {permissions,checkAccess,allowedOps} from '../Shared/agent-permissions.js';
import {buildRequest,preview} from '../Shared/agent-worker.js';
import {equal} from '../Shared/team-model.js';
import {validDate} from '../Shared/story-index.js';
const actor={id:'author'};
const chapter=(id,title,text)=>({id,title,text,summary:'',links:[],parentId:null});
function init(){
  const first=chapter('c1','第一章','正文原文。'),outline=chapter('c2','剧情大纲','已有提纲。'),visible=chapter('c3','番外','当前。');
  const book={id:'work',title:'Test',prefs:{theme:'light'},chapters:[first,outline,visible],
    people:[{id:'p',name:'引路人',body:'旧设定'}],queue:[{id:'q',title:'修订',done:false}],
    story:[{id:'s',title:'节日',date:'2024-01-01',time:'12:00'}],maps:[{id:'m1',name:'地图一',pins:[]},{id:'m2',name:'地图二',pins:[]}],
    boards:[{id:'b',name:'阵营',nodes:[],edges:[]}],trash:[],versions:[]};
  let serial=0;
  const snapshots=[],visits=[],previews=[],notes=[];
  Object.assign(globalThis,{
    App:{state:book,ui:{chapter:visible.id,view:'write',map:'m1',board:'b'},changed(){},snapshot:r=>snapshots.push(r.id),flush:async()=>{},
      go:(...args)=>visits.push(args),jump:(...args)=>visits.push(args),actions:{settings:()=>visits.push('settings')},
      applyPrefs(){},resizeWriting(){},syncInput(){},chapterTree(){},status(){}},
    N:{uid:()=>'id'+ ++serial},Writer:{chapter:visible,view:{state:{selection:{main:{from:0,to:1}}}},previewAgent:x=>previews.push(x),
      applyAgent(c,{from,to,insert}){c.text=c.text.slice(0,from)+insert+c.text.slice(to);}},
    document:{querySelector:()=>null},Presence:{agentNote:(a,s)=>notes.push(s),renderMembers(){}},Dock:{visible:()=>false},
    sameValue:equal,StoryModel:{validDate}
  });
  return {book,first,outline,visible,snapshots,visits,previews,notes};
}
const request='先给《第一章》补开篇，再写《剧情大纲》';
const edits=[{op:'prepend',chapterId:'c1',text:'海边。\n'},{op:'append',chapterTitle:'剧情大纲',text:'\n相遇。'}];

test('one request edits two closed chapters, with separate labels, versions, attribution and undo',async()=>{
  const {book,first,outline,visible,snapshots,visits,notes}=init();
  const {snap,context}=captureContext('near',request);
  assert.deepEqual(context.named.map(x=>x.id),['c1','c2']);
  assert.ok(!JSON.stringify(context).includes(first.text));
  assert.deepEqual(readBook(snap,{targets:[{id:'c1'},{id:'c2'}]}).map(x=>x.text),[first.text,outline.text]);
  const before=structuredClone(book);
  const p=plan(snap,edits);
  assert.deepEqual(p.steps.map(s=>s.label),['第一章','剧情大纲']);
  await p.apply(actor);
  assert.equal(first.text,'海边。\n正文原文。');assert.equal(outline.text,'已有提纲。\n相遇。');
  assert.equal(visible.text,'当前。');assert.equal(App.ui.chapter,'c3');
  assert.deepEqual(visits,[]);assert.deepEqual(snapshots,['c1','c2']);
  assert.deepEqual(notes.map(s=>s.id),['c1','c2']);
  await p.apply(actor,true,0);
  assert.equal(first.text,'正文原文。');assert.equal(outline.text,'已有提纲。\n相遇。');
  await p.apply(actor,true);assert.deepEqual(book,before);
  assert.deepEqual(snapshots,['c1','c2','c1','c2']);
});
test('ordered opens determine default target but navigate only once after a successful batch',async()=>{
  const {first,outline,visible,visits}=init();
  const p=plan(captureContext('book').snap,[
    {op:'open',view:'write',id:'c1'},{op:'insert',at:'start',text:'序。'},
    {op:'open',view:'write',id:'c2'},{op:'append',text:'尾。'},{op:'summary',chapterId:'c1',text:'梗概'}]);
  assert.deepEqual(visits,[]);
  await p.apply(actor);
  assert.equal(first.text,'序。正文原文。');assert.equal(first.summary,'梗概');
  assert.equal(outline.text,'已有提纲。尾。');assert.equal(visible.text,'当前。');
  assert.deepEqual(visits,[['write','c2']]);
  await p.apply(actor,true);assert.equal(visits.length,1);
});
test('missing IDs, duplicate titles, groups, stale target edits and stale navigation cannot hit the open chapter',async()=>{
  const {book,first,outline,visible,snapshots}=init();
  book.chapters.push(chapter('other','第一章','重名'),{...chapter('group','卷一',''),group:true});
  const {snap}=captureContext('book');
  for(const a of [{chapterId:'ghost'},{chapterTitle:'第一章'},{chapterId:'group'},{id:'c1',chapterId:'c2'},{chapter:'not-here'}]){
    assert.throws(()=>plan(snap,[{op:'append',text:'bad',...a}]));
  }
  const p=plan(snap,edits);
  outline.text='其他作者刚刚写下的内容。';
  assert.throws(()=>p.apply(actor),/agent.conflict/);
  assert.equal(first.text,'正文原文。');assert.equal(visible.text,'当前。');assert.deepEqual(snapshots,[]);
  const nav=plan(captureContext('book').snap,[edits[0],{op:'open',view:'write',id:'c2'}]);
  book.chapters.splice(1,1);
  assert.throws(()=>nav.apply(actor),/agent.conflict/);assert.equal(first.text,'正文原文。');
});
test('preview follows the exact targeted editor and selection edits stay on the captured chapter',()=>{
  const {first,previews}=init(),{snap}=captureContext('book');
  const staged=preview('<qi>{"op":"prepend","chapterId":"c1","text":"夜雨','review').draft;
  assert.equal(staged.chapterId,'c1');showDraft(snap,staged,actor);assert.equal(previews.length,0);
  Writer.chapter=first;showDraft(snap,staged,actor);
  assert.equal(previews[0].chapter,first);assert.equal(previews[0].from,0);
  assert.throws(()=>plan(snap,[{op:'selection',chapterId:'c1',text:'插入'}]),/agent.selection/);
  assert.throws(()=>plan(captureContext('none').snap,edits),/agent.scope/);
  assert.throws(()=>plan(snap,[{op:'replace',id:'c1',before:'当前。',text:'改'}]),/agent.conflict/);
});
test('late catalogue entries and long manuscripts are readable without serializing private images',()=>{
  const {book}=init();
  for(let i=0;i<75;i++)book.chapters.push(chapter('extra'+i,'旧城'+i,'浪'.repeat(7200)+'终章'));
  book.maps[0].src='private-map-payload';
  const {snap,context}=captureContext('book');
  assert.ok(!JSON.stringify(context).includes('private-map-payload'));
  assert.equal(lookup(snap,'旧城74')[0].id,'extra74');
  assert.equal(readBook(snap,{catalog:'chapters',offset:76})[1].id,'extra74');
  const [r]=readBook(snap,{id:'extra74',tail:true});
  assert.ok(r.text.endsWith('终章'));assert.equal(r.text.length,6000);
  assert.equal(readBook(snap,{id:'extra74',offset:7200})[0].text,'终章');
  assert.throws(()=>readBook(snap,{id:'extra74',offset:-1}));
});
test('app-wide edits respect the same permission and undo rules across work, queue, calendar, map and graph',async()=>{
  const {book,visits}=init(),original=structuredClone(book);
  const actions=[{op:'bookTitle',text:'潮声'},{op:'appearance',field:'theme',value:'dark'},
    {op:'complete',id:'q',done:true},{op:'update',id:'s',kind:'story',field:'time',before:'12:00',text:'13:00'},
    {op:'pin',mapId:'m2',name:'旧港',x:3,y:4},{op:'node',boardId:'b',x:1,y:2,text:'雨'},
    {op:'update',kind:'people',id:'p',field:'body',before:'旧设定',text:'新设定'},{op:'open',view:'maps',id:'m2'}];
  const policy={rights:permissions(),scope:'book',mode:'review'};
  checkAccess(policy,actions);
  for(const key of ['work','appearance','queue','story','pins','boards','people','open']){
    assert.throws(()=>checkAccess({...policy,rights:{...policy.rights,[key]:false}},actions),/agent.permission/);
  }
  const p=plan(captureContext('book').snap,actions);
  await p.apply(actor);
  assert.equal(book.title,'潮声');assert.equal(book.prefs.theme,'dark');assert.equal(book.queue[0].done,true);
  assert.equal(book.story[0].time,'13:00');assert.equal(book.boards[0].nodes[0].text,'雨');
  assert.equal(book.maps[1].pins.length,1);assert.equal(book.maps[0].pins.length,0);
  assert.deepEqual(visits,[['maps','m2']]);await p.apply(actor,true);
  assert.deepEqual(book,original);
  await plan(captureContext('near').snap,[{op:'open',view:'settings'}]).apply(actor);assert.equal(visits.at(-1),'settings');
  for(const bad of [{op:'appearance',field:'api',value:'x'},{op:'open',view:'folder'},{op:'open',view:'constructor'}]){
    assert.throws(()=>plan(captureContext('book').snap,[bad]));
  }
});
test('edits to pins and relationship nodes validate the parent and guard later changes',async()=>{
  const {book}=init();
  const pin={id:'pin',name:'渡口',body:'旧',x:2,y:3,links:[]};
  const node={id:'node',text:'旧人物',shape:'rect',x:0,y:0,w:90,h:40};
  book.maps[1].pins.push(pin);book.boards[0].nodes.push(node);
  const {snap}=captureContext('book');
  const p=plan(snap,[
    {op:'update',kind:'pins',mapId:'m2',id:'pin',field:'body',before:'旧',text:'新'},
    {op:'update',kind:'nodes',boardId:'b',id:'node',field:'text',before:'旧人物',text:'新人物'}
  ]);
  await p.apply(actor);
  assert.equal(pin.body,'新');assert.equal(node.text,'新人物');
  node.text='作者修改';
  assert.throws(()=>p.apply(actor,true),/agent.conflict/);
  assert.equal(pin.body,'新');
  await p.apply(actor,true,0);
  assert.equal(pin.body,'旧');assert.equal(node.text,'作者修改');
});
test('timeline and dependent event can be created together and an existing dependency prevents a partial undo',async()=>{
  const {book}=init();
  const p=plan(captureContext('book').snap,[{op:'timeline',title:'支线'},{op:'event',title:'起航',timeline:'支线',date:'2026-01-01'}]);
  await p.apply(actor);
  assert.equal(book.story.at(-1).timeline,book.story.at(-2).id);
  assert.throws(()=>p.apply(actor,true,0),/agent.conflict/);
  await p.apply(actor,true);
  assert.equal(book.story.length,1);
});
test('new chapter can have a parent and open only with navigation permission',async()=>{
  const {book,visits}=init(),rights=permissions(),chapter={op:'chapter',title:'第二章',text:'船来。',parentId:'c1',open:true};
  assert.throws(()=>checkAccess({scope:'book',mode:'auto',rights:{...rights,open:false}},[chapter]),/agent.permission/);
  assert.throws(()=>checkAccess({scope:'book',mode:'auto',rights:{...rights,text:false}},[chapter]),/agent.permission/);
  const p=plan(captureContext('book').snap,[chapter]);
  await p.apply(actor);
  assert.equal(book.chapters.at(-1).parentId,'c1');assert.deepEqual(visits,[['write',book.chapters.at(-1).id]]);
});
test('worker asks for multiple targets in one bounded read and keeps the final two edits together',async()=>{
  const file=fileURLToPath(new URL('../Shared/agent-worker.js',import.meta.url));
  const code=buildSync({entryPoints:[file],bundle:true,format:'iife',target:'chrome105',write:false}).outputFiles[0].text;
  const self={},calls=[];
  runInNewContext(code,{self,postMessage:m=>calls.push(structuredClone(m)),setTimeout,clearTimeout,URL});
  const input={mode:'review',scope:'book',readBook:true,history:[],context:{},message:request,protocol:'responses',allowedOps:allowedOps({mode:'review',scope:'book',rights:permissions()})};
  const tag=a=>'<qi>'+JSON.stringify(a)+'</qi>';
  const written=buildRequest(input).instructions;
  assert.doesNotMatch(written,/one body edit\./i);assert.match(written,/chapterId/);
  const respond=async text=>{
    const value=JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'output_text',text}]}]});
    self.onmessage({data:{type:'complete',value}});await new Promise(r=>setImmediate(r));
  };
  self.onmessage({data:{type:'start',input}});
  await respond(tag({op:'read',targets:[{id:'c1'},{id:'c2'}]}));
  assert.equal(calls.at(-1).kind,'read');
  self.onmessage({data:{type:'complete',value:[{id:'c1',text:'灯火'},{id:'c2',text:'灯塔'}]}});
  await new Promise(r=>setImmediate(r));
  assert.match(JSON.stringify(calls.at(-1).body),/灯塔/);
  await respond(edits.map(tag).join('\n'));assert.deepEqual(calls.at(-1).actions,edits);
});
