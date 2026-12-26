import {target,mapExtent} from './agent-targets.js';

const fail=(code='action',cause)=>{throw Error('agent.'+code,cause?{cause}:undefined)};
const clock=v=>{
  if(typeof v!=='string')return null;
  const m=/^([01]?\d|2[0-3]):([0-5]\d)$/.exec(v.trim());
  return m?m[1].padStart(2,'0')+':'+m[2]:null;
};
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const unique=items=>new Set(items).size===items.length;
const own=(snapshot,kind,id)=>target(snapshot,kind,id).row;

// Reorder the specified slots, leaving other tasks (including completed
// entries hidden by a filter) in place. Never replace the underlying records.
export function queueOrder(snap,a){
  const queue=snap.book.queue,initial=queue.map(row=>row.id);
  if(!same(initial,snap.queueOrder))fail('conflict');
  let ids=a.ids;
  if(a.id!=null){
    if(ids||!Number.isSafeInteger(a.position)||a.position<1||a.position>queue.length)fail();
    own(snap,'queue',a.id);
    ids=initial.slice();
    const from=ids.indexOf(a.id);
    if(from<0)fail('conflict');
    ids.splice(from,1);ids.splice(a.position-1,0,a.id);
  }else{
    if(!Array.isArray(ids)||ids.length<2||ids.length>queue.length||!unique(ids))fail();
    for(const id of ids)if(!snap.exposed.has('queue/'+id))fail('scope');
  }
  const rows=new Map(queue.map(x=>[x.id,x])),chosen=new Set(ids),slots=[];
  initial.forEach((id,i)=>{if(chosen.has(id))slots.push(i);});
  const before=slots.map(i=>initial[i]),after=ids.slice();
  if(before.length!==after.length||same(before,after))fail();
  const summary=order=>{
    const names=order.slice(0,60).map(id=>rows.get(id).title||'未命名');
    if(order.length>names.length)names.push('…');
    return names.join(' → ');
  };
  const step={kind:'queue',id:after[0],part:'order',visual:true,old:summary(before),text:summary(after),
    check(book,reverse){
      const current=book.queue.filter(row=>chosen.has(row.id));
      if(!reverse&&!same(initial,book.queue.map(x=>x.id)))fail('conflict');
      if(!same(current.map(x=>x.id),reverse?after:before))fail('conflict');
    },
    change(reverse,book){
      const items=new Map(book.queue.map(x=>[x.id,x]));
      let n=0;
      const order=reverse?before:after;
      for(let i=0;i<book.queue.length;i++)if(chosen.has(book.queue[i].id))book.queue[i]=items.get(order[n++]);
    }};
  return step;
}

function text(s,n){
  if(typeof s!=='string'||s.length>n||s.includes('\0'))fail();
  return s.replace(/\r\n?/g,'\n');
}
export function fieldsFor(raw){
  if(!Array.isArray(raw)||raw.length>48)fail();
  const fields=raw.map(f=>({key:text(f?.key,100).trim(),value:text(typeof f?.value==='number'&&Number.isFinite(f.value)?String(f.value):f?.value,4000)}));
  if(!unique(fields.map(f=>f.key))||fields.some(f=>!f.key||!f.value.trim()))fail();
  return fields;
}
export function personFields(snap,a){
  const ref=target(snap,'people',a.id);
  const row=ref.row,original=ref.fields;
  const fields=fieldsFor(a.fields);
  if(!fields.length)fail();
  const before=[],after=[],next=structuredClone(original||[]);
  for(const item of fields){
    const matches=next.filter(f=>f.key.trim()===item.key);
    if(matches.length>1)fail('ambiguous');
    const prior=matches[0];
    if(prior?.value===item.value)continue;
    if(prior){
      before.push(prior.key+' · '+prior.value);
      prior.value=item.value;
    }else next.push(item);
    after.push(item.key+' · '+item.value);
  }
  if(!after.length)fail();
  return {kind:'people',id:row.id,label:row.name||'未命名',part:'fields',old:before.join('\n'),text:after.join('\n'),
    check(book,reverse){
      if(!book.people.includes(row)||!sameValue(row.fields,reverse?next:original))fail('conflict');
    },
    change(reverse){
      if(reverse&&original===undefined)delete row.fields;
      else row.fields=structuredClone(reverse?original:next);
    }};
}

// Stable breadth-first layers put connected nodes close together. A separate
// seed handles each cycle. Use the actual dimensions to prevent overlaps.
export function layoutPositions(board,mode='layers'){
  const nodes=board.nodes;
  if(!['layers','grid','rows'].includes(mode)||!nodes.length)fail();
  const bands=[];
  if(mode==='grid'){
    const columns=Math.ceil(Math.sqrt(nodes.length));
    for(let i=0;i<nodes.length;i+=columns)bands.push(nodes.slice(i,i+columns));
  }else{
    const children=new Map(nodes.map(n=>[n.id,[]])),parents=new Set();
    for(const e of board.edges){children.get(e.from)?.push(e.to);parents.add(e.to);}
    const depth=new Map(),todo=[];
    const visit=(id,d)=>{if(children.has(id)&&!depth.has(id)){depth.set(id,d);todo.push(id);}};
    for(const n of nodes)if(!parents.has(n.id))visit(n.id,0);
    let i=0;
    const drain=()=>{while(i<todo.length){const id=todo[i++];for(const child of children.get(id))visit(child,depth.get(id)+1);}};
    drain();
    for(const n of nodes)if(!depth.has(n.id)){visit(n.id,0);drain();}
    for(const n of nodes)(bands[depth.get(n.id)]??=[]).push(n);
  }
  const horizontal=mode==='rows',out=new Map();
  let across=0;
  for(const band of bands){
    let down=0,extent=0;
    for(const n of band){
      const x=horizontal?across:down,y=horizontal?down:across;
      if(x>1e6||y>1e6)fail('limit');
      out.set(n.id,{x,y});
      down+=(horizontal?n.h:n.w)+48;
      extent=Math.max(extent,horizontal?n.w:n.h);
    }
    across+=extent+76;
  }
  return out;
}
const point=p=>Number.isFinite(p)&&Math.abs(p)<=1000000;
export function layoutBoard(snap,a){
  const board=own(snap,'boards',a.boardId??snap.board);
  const mode=a.layout||'layers';
  const positions=layoutPositions(board,mode);
  const nodes=board.nodes.map(n=>({id:n.id,w:n.w,h:n.h,before:{x:n.x,y:n.y},after:positions.get(n.id)}));
  const edges=board.edges.map(e=>[e.id,e.from,e.to]);
  const changed=nodes.filter(n=>n.before.x!==n.after.x||n.before.y!==n.after.y);
  const style={layers:'分层排列',rows:'从左到右',grid:'网格排列'}[mode];
  return {kind:'boards',id:board.id,part:'layout',label:board.name||'未命名',visual:true,
    text:style+' · '+changed.length+' / '+nodes.length,
    check(book,reverse){
      if(!book.boards.includes(board)||nodes.length!==board.nodes.length||edges.length!==board.edges.length)fail('conflict');
      for(const [i,n] of nodes.entries()){
        const row=board.nodes[i],p=reverse?n.after:n.before;
        if(row.id!==n.id||row.x!==p.x||row.y!==p.y||n.w!==row.w||n.h!==row.h)fail('conflict');
      }
      for(const [i,e] of board.edges.entries())if(!same(edges[i],[e.id,e.from,e.to]))fail('conflict');
    },
    change(reverse){
      for(const [i,n] of nodes.entries())Object.assign(board.nodes[i],reverse?n.before:n.after);
    }};
}
export function mapPosition(map,a){
  let {x,y}=a;
  const extent=mapExtent(map);
  if(a.relative===true){
    if(!extent||![x,y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))fail('coordinates');
    x*=extent.width;y*=extent.height;
  }
  if(!point(x)||!point(y)||x<0||y<0||extent&&(x>extent.width||y>extent.height))fail('coordinates');
  return {x,y};
}
export function scheduleEvent(snap,a){
  const ref=target(snap,'story',a.id),row=ref.row;
  if(row.type==='timeline')fail();
  const fields=['date','time','timeline','yearly'].filter(k=>Object.hasOwn(a,k));
  if(!fields.length)fail();
  const before={},after={};
  for(const key of fields){before[key]=ref[key];after[key]=a[key];}
  if('date' in after&&!StoryModel.validDate(after.date))fail();
  if('time' in after){
    if(typeof after.time!=='string')fail('action','time');
    if(after.time){const hhmm=clock(after.time);if(!hhmm)fail('action','time');after.time=hhmm;}
  }
  if('yearly' in after&&(row.type!=='holiday'||typeof after.yearly!=='boolean'))fail();
  if('timeline' in after){
    if(after.timeline==='')after.timeline=undefined;
    else {
      const match=snap.book.story.filter(r=>r.type==='timeline'&&(r.id===a.timeline||r.title===a.timeline));
      if(match.length!==1)fail('target');
      after.timeline=match[0].id;
    }
  }
  const format=obj=>fields.map(k=>k==='timeline'?snap.book.story.find(r=>r.id===obj[k])?.title||'主线':
    k==='yearly'?obj[k]?'每年重复':'仅本次':obj[k]||'—').join(' · ');
  return {kind:'story',id:row.id,part:'schedule',label:row.title||'未命名',old:format(before),text:format(after),
    check(book,reverse){
      if(!book.story.includes(row)||!fields.every(k=>row[k]===(reverse?after:before)[k]))fail('conflict');
      const line=(reverse?before:after).timeline;
      if(line&&!book.story.some(x=>x.type==='timeline'&&x.id===line))fail('conflict');
    },
    change(reverse){const value=reverse?before:after;for(const k of fields)if(value[k]===undefined)delete row[k];else row[k]=value[k];}};
}
export function moveItem(snap,a){
  const pin=a.op==='movePin',kind=pin?'maps':'boards';
  const parent=own(snap,kind,pin?(a.mapId??snap.map):(a.boardId??snap.board));
  const rows=pin?'pins':'nodes',item=parent[rows].find(n=>n.id===a.id);
  if(!item||!point(a.x)||!point(a.y))fail();
  const initial={x:item.x,y:item.y},next=pin?mapPosition(parent,a):{x:a.x,y:a.y};
  return {kind:pin?'pins':'boards',id:pin?item.id:parent.id,part:pin?'position':item.id+'-position',
    label:item.name||item.text||parent.name||'未命名',visual:true,
    old:initial.x+', '+initial.y,text:next.x+', '+next.y,
    check(book,reverse){
      const p=reverse?next:initial;
      if(!book[kind].includes(parent)||!parent[rows].includes(item)||p.x!==item.x||p.y!==item.y)fail('conflict');
    },change(reverse){Object.assign(item,reverse?initial:next);}};
}
