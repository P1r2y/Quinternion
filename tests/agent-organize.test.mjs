import test from 'node:test';
import assert from 'node:assert/strict';
import {captureContext,plan,readBook} from '../Shared/agent-actions.js';
import {allowedOps,checkAccess,permissions} from '../Shared/agent-permissions.js';
import {layoutPositions} from '../Shared/agent-organize.js';
import {validDate} from '../Shared/story-index.js';
import {equal} from '../Shared/team-model.js';
import {buildRequest} from '../Shared/agent-worker.js';

const actor={id:'agent'};
function setup(){
  const book={id:'book',title:'Book',chapters:[],prefs:{},versions:[],trash:[],
    people:[{id:'writer',name:'林',body:'keep',fields:[{key:'身份',value:'船长'},{key:'年龄',value:'21'}]}],
    queue:['p','q','r','s'].map(id=>({id,title:id,done:id==='q'})),
    maps:[{id:'island',name:'岛屿',kind:'terrain',src:'{"version":1,"width":200,"height":100}',pins:[{id:'dock',x:5,y:9,name:'码头'}]}],
    boards:[{id:'diagram',name:'阵营',nodes:['a','b','c','d','e'].map((id,i)=>({id,text:id,x:5,y:7,w:50+i*37,h:80+i*5,shape:'rect'})),
      edges:[{id:'line',from:'a',to:'b',text:'1'},{id:'back',from:'b',to:'a',text:'2'},{id:'third',from:'d',to:'c',text:'3'}]}],
    story:[{id:'event',type:'holiday',title:'放灯',date:'2024-01-12',yearly:true},{id:'line',title:'另一条线',type:'timeline'}]};
  let id=0;
  Object.assign(globalThis,{App:{state:book,ui:{view:'graph',board:'diagram',map:'island'},flush:async()=>{},changed(){}},
    Writer:{},Dock:{visible:()=>false},document:{querySelector:()=>null},N:{uid:()=>'new'+ ++id},
    StoryModel:{validDate},sameValue:equal,Presence:{agentNote(){},renderMembers(){}}});
  return book;
}
test('a single proposal can arrange a graph, move queue entries, add fields, schedule a holiday and mark the map',async()=>{
  const b=setup(),old=structuredClone(b);
  const actions=[
    {op:'queueOrder',ids:['s','p','r']},
    {op:'personFields',id:'writer',fields:[{key:'年龄',value:'23'},{key:'故乡',value:'北港'}]},
    {op:'layout',boardId:'diagram',layout:'layers'},
    {op:'schedule',id:'event',date:'2028-02-29',time:'10:20',timeline:'另一条线',yearly:false},
    {op:'pin',name:'街市',relative:true,x:.5,y:.3},
    {op:'movePin',id:'dock',x:8,y:10}
  ];
  const policy={mode:'review',scope:'book',rights:permissions()};
  checkAccess(policy,actions);
  for(const key of ['queue','people','boards','story','pins']){
    assert.throws(()=>checkAccess({...policy,rights:{...policy.rights,[key]:false}},actions),/permission/);
  }
  const {snap}=captureContext('book');
  const [p,m]=readBook(snap,{targets:[{kind:'people',id:'writer'},{kind:'maps',id:'island'}]});
  assert.equal(p.fields.length,2);assert.equal(m.width,200);assert.equal(m.height,100);
  const proposal=plan(snap,actions);
  assert.deepEqual(b,old);
  await proposal.apply(actor);
  assert.deepEqual(b.queue.map(x=>x.id),['s','q','p','r']);
  assert.deepEqual(b.people[0].fields.map(f=>f.value),['船长','23','北港']);assert.equal(b.people[0].body,'keep');
  assert.equal(b.maps[0].pins[1].x,100);assert.equal(b.maps[0].pins[1].y,30);
  assert.equal(b.maps[0].pins[0].x,8);
  assert.equal(b.story[0].timeline,'line');assert.equal(b.story[0].date,'2028-02-29');assert.equal(b.story[0].yearly,false);
  assert.deepEqual(b.boards[0].edges,old.boards[0].edges);
  await proposal.apply(actor,true,0);assert.deepEqual(b.queue,old.queue);
  await proposal.apply(actor,true);assert.deepEqual(b,old);
  const prompt=buildRequest({...policy,protocol:'responses',context:{},history:[],allowedOps:allowedOps(policy)}).instructions;
  for(const item of actions)assert.ok(prompt.includes(item.op+':'));
});
test('an offscreen layout requests a fit for that board on apply and undo only',async t=>{
  const b=setup(),fits=[];
  globalThis.Graph={fitAfterLayout:(board,reverse)=>fits.push([board.id,reverse])};
  t.after(()=>delete globalThis.Graph);
  const {snap}=captureContext('book');
  const proposal=plan(snap,[{op:'layout',boardId:'diagram',layout:'grid'}]);
  assert.deepEqual(fits,[]);
  await proposal.apply(actor);
  await proposal.apply(actor,true);
  assert.deepEqual(fits,[['diagram',false],['diagram',true]]);
});
test('graph layouts handle cycles and variable sizes without overlap',()=>{
  const board=setup().boards[0];
  for(const layout of ['layers','grid','rows']){
    const coords=layoutPositions(board,layout);
    for(const a of board.nodes)for(const b of board.nodes){
      if(a===b)continue;
      const u=coords.get(a.id),v=coords.get(b.id);
      assert.ok(u.x+a.w<=v.x||v.x+b.w<=u.x||u.y+a.h<=v.y||v.y+b.h<=u.y);
    }
  }
});
test('stale positions, invalid dates, duplicate task IDs and ambiguous fields cannot overwrite user changes',async()=>{
  const b=setup(),{snap}=captureContext('book');
  for(const action of [
    {op:'queueOrder',ids:['p','p']},{op:'queueOrder',id:'p',position:0},
    {op:'pin',name:'海',x:5000,y:3},{op:'schedule',id:'event',date:'2025-02-29'},
    {op:'personFields',id:'writer',fields:[{key:'年龄',value:'19'},{key:'年龄',value:'20'}]}]){
    assert.throws(()=>plan(snap,[action]));
  }
  const batch=plan(snap,[{op:'queueOrder',id:'s',position:1},{op:'layout',boardId:'diagram'}]);
  b.boards[0].nodes[0].x=400;
  assert.throws(()=>batch.apply(actor),/conflict/);assert.equal(b.queue[0].id,'p');
  const group=plan(snap,[{op:'personFields',id:'writer',fields:[{key:'年龄',value:'31'}]}]);
  b.people[0].fields[0].value='作者更新';
  assert.throws(()=>group.apply(actor),/conflict/);
  const order=plan(snap,[{op:'queueOrder',id:'s',position:2}]);await order.apply(actor);
  assert.equal(b.queue[1].id,'s');b.queue.reverse();
  assert.throws(()=>order.apply(actor,true),/conflict/);
});