// Target resolution is independent of which pane is visible. Keep immutable
// string references for conflict checks, but only send bounded excerpts.
const fail=code=>{throw Error('agent.'+code)};
export const rootKinds=['chapters','people','queue','story','boards','maps'];
const title=row=>row.title||row.name||'';
const normalize=s=>s.trim().replace(/^《(.+)》$/u,'$1').normalize('NFC');
const isNamed=(message,label)=>label&&(message.includes('《'+label+'》')||
  (label.length>1&&message.includes(label)));
export function captureTargets(snap,context,message=''){
  snap.exposed=new Set();
  snap.queueOrder=snap.book.queue.map(row=>row.id);
  snap.targets=new Map();
  snap.bookTitle=snap.book.title;
  snap.board=App.ui.board||snap.book.boards?.[0]?.id;
  snap.map??=snap.book.maps?.[0]?.id;
  snap.appearance={...snap.book.prefs};
  // Chapter strings are immutable. No chapter body, image or board is cloned.
  // Keep one baseline per chapter until its proposal is resolved.
  for(const row of snap.book.chapters){
    snap.targets.set('chapters/'+row.id,{row,id:row.id,title:row.title,summary:row.summary,
      text:row===snap.chapter?snap.text:row.text,group:!!row.group,parent:row.parentId});
  }
  if(snap.scope==='selection')return;
  context.active={chapter:snap.chapter?.id,board:snap.board,map:snap.map};
  if(snap.scope==='book')context.appearance=Object.fromEntries(['theme','fontSize','measure','lineHeight'].map(key=>[key,snap.appearance[key]]));
  let room=16000;
  context.totals={};
  const mentioned=[];
  for(const kind of rootKinds){
    const all=snap.book[kind]||[],list=[];
    context.totals[kind]=all.length;
    for(const row of all){
      const label=title(row);
      const direct=message&&isNamed(message,label);
      const active=kind==='chapters'&&row===snap.chapter||kind==='maps'&&row.id===snap.map||kind==='boards'&&row.id===snap.board;
      if(direct&&mentioned.length<24){
        mentioned.push({kind,id:row.id,title:label.slice(0,160),group:row.group||undefined,parentId:row.parentId||undefined});
        expose(snap,kind,row);
      }
      if(active)expose(snap,kind,row);
      if(snap.scope!=='book'||list.length>=48||room<=0){
        if(!message&&snap.scope==='book'&&(list.length>=48||room<=0))break;
        continue;
      }
      const line=[row.id,label.slice(0,100),(row.summary||row.body||'').slice(0,130),row.date||''];
      if(kind==='chapters')line.push(row.parentId||'',row.group?'group':'chapter');
      if(kind==='story')line.push(row.type||'event');
      room-=JSON.stringify(line).length;
      if(room<0)continue;
      list.push(line);expose(snap,kind,row);
    }
    if(snap.scope==='book')context[kind]=list;
  }
  if(mentioned.length)context.named=mentioned;
}
export function includeNamed(snap,context,message){
  if(!['near','book'].includes(snap.scope))return;
  const named=[];
  for(const kind of rootKinds)for(const row of snap.book[kind]||[]){
    const label=title(row);
    if(!isNamed(message,label)||named.length>=24)continue;
    expose(snap,kind,row);
    named.push({kind,id:row.id,title:label.slice(0,160),group:row.group||undefined,parentId:row.parentId||undefined});
  }
  if(named.length)context.named=[...(context.named||[]),...named].slice(-48);
}
function expose(snap,kind,row){
  const key=kind+'/'+row.id;
  snap.exposed.add(key);
  if(!snap.targets.has(key))snap.targets.set(key,{row,id:row.id,name:row.name,title:row.title,
    body:row.body,time:row.time,date:row.date,done:row.done,timeline:row.timeline,yearly:row.yearly,
    fields:kind==='people'&&row.fields?row.fields.map(f=>({...f})):undefined});
}
export function target(snap,kind,ref,byName=false){
  if(!rootKinds.includes(kind)||typeof ref!=='string'||!ref.trim()||ref.length>240)fail('target');
  const rows=snap.book[kind];
  let row;
  if(byName){
    const matches=rows.filter(x=>normalize(title(x))===normalize(ref));
    if(matches.length>1)fail('ambiguous');
    row=matches[0];
  }else row=rows.find(x=>x.id===ref);
  if(!row)fail('target');
  const key=kind+'/'+row.id;
  const prior=snap.targets?.get(key);
  if(!prior||prior.row!==row||prior.id!==row.id||prior.title!==row.title||
    (kind==='chapters'?(prior.group!==!!row.group||prior.parent!==row.parentId):prior.name!==row.name))fail('conflict');
  if(kind!=='chapters'&&!snap.exposed.has(key))fail('scope');
  return prior;
}
export function chapterTarget(snap,a,fallback=snap.chapter?.id){
  const selectors=[['chapterId',false],['id',false],['chapterTitle',true],['chapterName',true],['chapter',null],['targetId',false],['targetTitle',true],['target',null],['title',true]];
  let found;
  for(const [key,named] of selectors){
    if(!Object.hasOwn(a,key))continue;
    const ref=a[key];
    const byName=named??!snap.targets?.has('chapters/'+ref);
    const candidate=target(snap,'chapters',ref,byName);
    if(found&&found!==candidate)fail('conflict');
    found=candidate;
  }
  if(!found&&fallback)found=target(snap,'chapters',fallback);
  if(!found)fail('target');
  if(snap.scope==='none'||snap.scope==='selection'&&found.row!==snap.chapter)fail('scope');
  return found;
}
export function lookup(snap,query){
  if(snap.scope!=='book'||snap.book!==App.state||typeof query!=='string'||!query.trim()||query.length>100)fail('scope');
  const matches=[];
  const needle=normalize(query).toLowerCase();
  // Prefer exact titles, even if many earlier paragraphs mention that title.
  for(const exact of [true,false])for(const kind of rootKinds)for(const row of snap.book[kind]||[]){
    const label=title(row),direct=normalize(label).toLowerCase()===needle||row.id===query;
    if(direct!==exact)continue;
    for(const key of ['name','title','summary','body','text']){
      const text=row[key];if(!text)continue;
      const at=direct?0:text.toLowerCase().indexOf(needle);if(at<0)continue;
      const prior=snap.targets.get(kind+'/'+row.id);
      if(prior&&prior.row!==row)fail('conflict');
      expose(snap,kind,row);
      matches.push({kind,id:row.id,title:label,key,parentId:row.parentId,group:row.group||undefined,
        excerpt:text.slice(Math.max(0,at-130),at+350)});
      break;
    }
    if(matches.length>=8)return matches;
  }
  return matches;
}

// A single local read can sample multiple chapters without changing focus.
export function mapExtent(row){
  if(row.kind==='terrain'){
    // The packed terrain format places the extents before the geometry.
    const prefix=row.src?.slice(0,300)||'';
    const w=prefix.match(/"width"\s*:\s*([0-9.eE+-]+)/),h=prefix.match(/"height"\s*:\s*([0-9.eE+-]+)/);
    if(w&&h&&Number(w[1])>0&&Number(h[1])>0)return {width:Number(w[1]),height:Number(h[1])};
  }
  if(row.id===App.ui.map){
    const img=document.getElementById?.('map-image');
    if(img?.naturalWidth&&img.naturalHeight)return {width:img.naturalWidth,height:img.naturalHeight};
  }
  return null;
}
export function readTargets(snap,request){
  if(!['near','book'].includes(snap.scope)||snap.book!==App.state)fail('scope');
  if(request.catalog){
    const kind=request.catalog,offset=request.offset??0;
    if(!rootKinds.includes(kind)||!Number.isSafeInteger(offset)||offset<0)fail('action');
    const items=snap.book[kind];
    return items.slice(offset,offset+48).map((row,i)=>{
      expose(snap,kind,row);
      return {kind,id:row.id,title:title(row).slice(0,160),parentId:row.parentId,group:row.group||undefined,order:offset+i+1};
    });
  }
  const list=request.targets??[request];
  if(!Array.isArray(list)||!list.length||list.length>6)fail('limit');
  return list.map(spec=>{
    if(!spec||typeof spec!=='object')fail('action');
    const kind=spec.kind||'chapters';
    const ref=kind==='chapters'?chapterTarget(snap,spec.title==null?spec:{...spec,chapterTitle:spec.title}):
      target(snap,kind,spec.id??spec.name,spec.id==null);
    if(!snap.exposed.has(kind+'/'+ref.id)&&snap.scope!=='book')fail('scope');
    const row=ref.row;
    const size=Math.min(6000,Math.floor(18000/list.length));
    const text=kind==='chapters'?ref.text||'':ref.body||'';
    if(kind==='chapters'&&row.text!==ref.text)fail('conflict');
    const spatial=kind==='maps'||kind==='boards';
    const from=spatial?0:spec.tail?Math.max(0,text.length-size):spec.offset??0;
    if(!Number.isSafeInteger(from)||from<0||from>text.length)fail('action');
    const info={kind,id:ref.id,title:title(row),length:text.length,offset:from,text:text.slice(from,from+size)};
    if(kind==='chapters')Object.assign(info,{summary:(ref.summary||'').slice(0,1400),group:ref.group,parentId:ref.parent});
    if(kind==='story')Object.assign(info,{date:ref.date,time:ref.time,type:row.type,timeline:ref.timeline,yearly:ref.yearly});
    if(kind==='queue')Object.assign(info,{done:!!ref.done,position:snap.queueOrder.indexOf(row.id)+1});
    if(kind==='people')info.fields=(ref.fields||[]).slice(0,48).map(f=>({key:f.key.slice(0,100),value:f.value.slice(0,500)}));
    if(kind==='maps')Object.assign(info,mapExtent(row));
    if(kind==='boards')Object.assign(info,{nodeCount:row.nodes.length,edgeCount:row.edges.length});
    if(kind==='maps'||kind==='boards'){
      const kids=kind==='maps'?['pins']:['nodes','edges'];
      const page=spec.offset??0;
      if(!Number.isSafeInteger(page)||page<0)fail('action');
      for(const key of kids){
        const children=row[key]||[];
        info[key]=children.slice(page,page+24).map(c=>({id:c.id,label:(c.name||c.text||'').slice(0,160),x:c.x,y:c.y,from:c.from,to:c.to}));
        if(spec.itemId){
          const item=children.find(n=>n.id===spec.itemId);
          if(item)info.item={id:item.id,name:item.name,text:(item.text||item.body||'').slice(0,4000)};
        }
      }
    }
    return info;
  });
}
