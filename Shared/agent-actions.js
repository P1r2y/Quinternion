// Constrained book operations. A model can describe edits but cannot select
// DOM nodes, execute scripts, read files, or invoke native commands.
import {captureTargets,chapterTarget,lookup as searchBook,readTargets,target} from './agent-targets.js';
import {queueOrder,personFields,fieldsFor,layoutBoard,moveItem,mapPosition,scheduleEvent} from './agent-organize.js';
import {navigationFor,navigate,diagramItem,bookField,nestedField} from './agent-tools.js';
const kinds=['chapters','people','queue','story'];
const panes={chapters:'outline',people:'people',queue:'queue',story:'calendar',pins:'maps',maps:'maps',boards:'graph'};
const bodyOps=['insert','prepend','append','selection','replace'];
const fail=(code='action',cause)=>{throw Error('agent.'+code,cause?{cause}:undefined)};
const clock=v=>{
  if(typeof v!=='string')return null;
  const m=/^([01]?\d|2[0-3]):([0-5]\d)$/.exec(v.trim());
  return m?m[1].padStart(2,'0')+':'+m[2]:null;
};
const str=(v,max=24000)=>{
  if(typeof v!=='string'||v.length>max||v.includes('\0'))fail();
  return v.replace(/\r\n?/g,'\n');
};
const name=v=>str(v,160).trim()||fail();
const sameBook=b=>b.book===App.state&&b.identity===bookId();
export const bookId=()=>App.state.id+'@'+(App.state.cloud?.id||'');
export function captureContext(scope,message=''){
  const book=App.state,c=book.chapters.find(x=>x.id===App.ui.chapter&&!x.group);
  const text=c?.text||'',selection=Writer.chapter===c?Writer.view?.state.selection.main:null;
  const from=selection?.from??text.length,to=selection?.to??from;
  const snap={book,identity:bookId(),scope,chapter:c,from,to,text,title:c?.title,summary:c?.summary,map:App.ui.map};
  const context={};
  if(scope==='none')return {snap,context};
  if(scope==='selection'&&from===to)fail('selection');
  if(to-from>16000)fail('limit');
  if(scope!=='selection'){
    context.book=book.title;
    context.view=App.ui.view;
    if(c){
      context.chapter={id:c.id,title:c.title,summary:(c.summary||'').slice(0,1400)};
      context.left=text.slice(Math.max(0,from-4000),from);
      context.right=text.slice(to,to+1800);
      context.atEnd=to===text.length;
    }
  }
  if(to>from)context.selected=text.slice(from,to);
  captureTargets(snap,context,message);
  return {snap,context};
}
export function lookup(snap,query){
  if(!sameBook(snap))fail('conflict');
  return searchBook(snap,query);
}
export function readBook(snap,request){
  if(!sameBook(snap))fail('conflict');
  return readTargets(snap,request);
}

function bodyChange(snap,op,ref){
  if(snap.scope==='none'||(snap.scope==='selection'&&op.op!=='selection'))fail('scope');
  if(ref.group||typeof ref.text!=='string')fail('target');
  const text=str(op.text),base=ref.text;
  if(!text.trim())fail('action','empty');
  let from,to;
  if(op.op==='selection'){
    if(ref.row!==snap.chapter||snap.to===snap.from)fail('selection');
    from=snap.from;to=snap.to;
  }else if(op.op==='replace'){
    const needle=str(op.before,16000);
    from=base.indexOf(needle);to=from+needle.length;
    if(!needle||from<0||base.indexOf(needle,from+1)!==-1)fail('conflict');
  }else{
    const at=op.op==='prepend'?'start':op.op==='append'?'end':op.at??op.position;
    if(at==='start')from=0;
    else if(at==='end')from=base.length;
    else if(at==null)from=ref.row===snap.chapter?snap.from:base.length;
    else if(Number.isSafeInteger(at)&&at>=0&&at<=base.length)from=at;
    else fail();
    if(from>0&&from<base.length&&base.charCodeAt(from)>=0xdc00&&base.charCodeAt(from)<=0xdfff)fail();
    to=from;
  }
  return {from,to,insert:text};
}
export function showDraft(snap,draft,person){
  if(!draft||!sameBook(snap)||Writer.composing)return;
  if(draft.op!=='selection'&&snap.book.chapters.length>1&&
    !['chapterId','id','chapter','chapterName','chapterTitle'].some(k=>Object.hasOwn(draft,k)))return;
  try{
    const ref=chapterTarget(snap,draft);
    if(Writer.chapter!==ref.row||ref.row.text!==ref.text)return;
    const {from,to,insert}=bodyChange(snap,draft,ref);
    Writer.previewAgent({chapter:ref.row,from,to,text:insert.length>850?insert.slice(0,850)+'…':insert,person});
  }catch{}
}

function canAct(owner){
  if(!sameBook(owner))fail('conflict');
  const dialog=document.querySelector('.modal');
  if(App.busy||dialog&&!dialog.closest?.('[inert]'))fail('busy');
}
// Do not close over the request's full lookup table in undo history.
function chapterGuard(step,ref){
  const {row,title,group,parent}=ref,check=step.check;
  step.label=title||'未命名';
  step.check=(book,reverse)=>{
    if(!reverse&&(row.title!==title||!!row.group!==group||row.parentId!==parent))fail('conflict');
    check(book,reverse);
  };
  return step;
}
// A short substring can otherwise keep the entire chapter alive in V8.
const fragment=(text,start,end)=>text.slice(start,end).split('').join('');
// Key only immutable CodeMirror documents. The tokens do not retain any
// document, and edits from outside this module always have a new identity.
const revisions=new WeakMap();
function liveDoc(c){
  const doc=Writer.chapter===c&&Writer.view?.state.doc;
  return doc?.sliceString?doc:null;
}
function bodyEdit(c,baseline,op){
  const {from,to,insert}=op,id=c.id,old=fragment(baseline,from,to);
  if(old===insert)fail('action','unchanged');
  const left=fragment(baseline,Math.max(0,from-32),from),right=fragment(baseline,to,to+32);
  const following=baseline.length-to,needle=insert+right,anchor=left+needle;
  let previous,written,position,source,repeated,copied;
  function checkCopies(text){
    // Prefer a word over a line break when testing for pre-existing copies.
    const probe=needle.trimStart();
    repeated=text.includes(probe)&&(probe===needle||text.includes(needle));
    copied=repeated&&text.includes(anchor);
  }
  function locate(book){
    if(written&&revisions.get(liveDoc(c))===written)return from;
    if(source){
      const original=source.deref();
      // The ordinary version history is capped. If the original has been
      // evicted, do not guess at a different location.
      if(original&&book.versions.includes(original))checkCopies(original.text);
      else copied=repeated=true;
      source=null;
    }
    const text=c.text;
    const at=text.indexOf(anchor);
    if(at!==-1){
      if(text.indexOf(anchor,at+1)!==-1||(!following&&at+anchor.length!==text.length))fail('conflict');
      if(copied&&(at+left.length!==from||text.length!==from+insert.length+following))fail('conflict');
      return at+left.length;
    }
    // Changes just before the edit can shift it and invalidate its left
    // context. Require a unique match at the same distance from the end.
    const expected=text.length-following-insert.length;
    if(!following&&left&&text[expected-1]!==left.at(-1))fail('conflict');
    if(repeated||expected<0||text.indexOf(needle)!==expected||text.indexOf(needle,expected+1)!==-1)fail('conflict');
    return expected;
  }
  return {
    kind:'chapters',id,part:'',old,text:insert,body:op,
    check(book,reverse){
      if(c.id!==id||!book.chapters.includes(c))fail('conflict');
      if(reverse)position=locate(book);
      else if(c.text!==baseline)fail('conflict');
    },
    change(reverse,book,actor){
      const change=reverse?{from:position,to:position+insert.length,insert:old}:op;
      const prior=revisions.get(liveDoc(c));
      if(!reverse){
        // App.snapshot has just saved the pre-edit version. Reuse it for
        // conflict checks only when necessary, without extending its lifetime.
        const version=book.versions?.at(-1);
        if(version?.chapterId===id&&version.text===baseline&&typeof WeakRef==='function')source=new WeakRef(version);
        else checkCopies(baseline);
      }
      Presence.agentNote(actor,{kind:'chapters',id,part:'',from:change.from,to:change.from+change.insert.length});
      Writer.applyAgent(c,change,actor);
      baseline=null;
      const doc=liveDoc(c);
      if(doc&&!reverse){
        previous=prior;written={};revisions.set(doc,written);
      }else if(doc&&previous&&prior===written){
        // Only an exact inverse can restore the preceding revision token.
        revisions.set(doc,previous);
      }
    }
  };
}
function checkReferences(book,list){
  const removed=new Set();
  for(const s of list)if(!s.body&&!s.part)removed.add(s.kind+'/'+s.id);
  if(!removed.size)return;
  function visit(x){
    if(x.parentId&&removed.has('chapters/'+x.parentId))fail('conflict');
    if(x.timeline&&removed.has('story/'+x.timeline)&&!removed.has('story/'+x.id))fail('conflict');
    for(const link of x.links||[])if(removed.has(link.kind+'/'+link.id))fail('conflict');
    if(x.pins)for(const pin of x.pins)visit(pin);
  }
  for(const kind of [...kinds,'boards','maps'])for(const row of book[kind])visit(row);
  for(const entry of book.trash||[])for(const row of entry.items)visit(row);
}
function fieldEdit(kind,x,field,before,after,target){
  const id=x.id;
  if(field==='links'){
    before=before&&structuredClone(before);
    after=structuredClone(after);
  }
  return {
    kind,id,part:field,old:typeof before==='string'?before:'',text:typeof after==='string'?after:field,
    check(book,reverse){
      if(x.id!==id||!book[kind].includes(x)||!sameValue(x[field],reverse?after:before))fail('conflict');
      if(target&&(target.id!==after.at(-1).id||!book[after.at(-1).kind].includes(target)))fail('conflict');
    },
    change(reverse){if(reverse&&before===undefined)delete x[field];else x[field]=field==='links'?structuredClone(reverse?before:after):(reverse?before:after);}
  };
}
function create(kind,x,map,parent,newTimeline=false){
  const saved=structuredClone(x);
  return {
    kind,id:x.id,part:'',old:'',text:[x.title||x.name,x.date,x.time,x.summary,x.text||x.body].filter(Boolean).join('\n'),
    manuscript:kind==='chapters'?x.text:undefined,
    check(book,reverse){
      if(map&&!book.maps.includes(map))fail('conflict');
      if(parent&&!reverse&&!book.chapters.includes(parent))fail('conflict');
      const rows=map?map.pins:book[kind];
      if(reverse&&(!rows.includes(x)||!sameValue(x,saved)))fail('conflict');
      if(!reverse&&rows.some(row=>row.id===x.id))fail('conflict');
      if(!reverse&&x.type==='timeline'&&book.story.some(r=>r.type==='timeline'&&r.title===x.title))fail('conflict');
      if(!reverse&&!newTimeline&&x.timeline&&!book.story.some(row=>row.id===x.timeline&&row.type==='timeline'))fail('conflict');
    },
    change(reverse,book){
      const rows=map?map.pins:book[kind];
      if(reverse)rows.splice(rows.indexOf(x),1);else rows.push(x);
    }
  };
}
export function plan(snap,actions){
  if(!sameBook(snap))fail('conflict');
  if(!Array.isArray(actions)||!actions.length)fail();
  if(actions.length>8)fail('limit');
  const book=snap.book,steps=[],unique=new Set(),newLines=[];
  let navigation,active=snap.chapter?.id;
  function existing(kind,id){
    if(!kinds.includes(kind)||!snap.exposed?.has(kind+'/'+id))fail('scope');
    const row=target(snap,kind,id).row;
    if(row.type==='timeline')fail('conflict');
    return row;
  }
  for(const a of actions){
    const tag=a.op;let step;
    if(tag==='open'){
      navigation=navigationFor(snap,a);
      // Resolve the intent in order. The UI moves once, after all edits pass.
      if(navigation.kind==='chapters'&&navigation.id)active=navigation.id;
      continue;
    }
    if(snap.scope==='none'||snap.scope==='selection'&&tag!=='selection')fail('scope');
    if(bodyOps.includes(tag)||tag==='title'||tag==='summary'){
      const ref=chapterTarget(snap,a,active),c=ref.row;
      if(bodyOps.includes(tag)){
        step=bodyEdit(c,ref.text,bodyChange(snap,a,ref));
      }else{
        step=fieldEdit('chapters',c,tag,ref[tag],tag==='title'?name(a.text):str(a.text,4000));
      }
      chapterGuard(step,ref);
    }else if(tag==='bookTitle'||tag==='appearance'){
      step=bookField(snap,a);
    }else if(tag==='node'||tag==='edge'){
      step=diagramItem(snap,a);
    }else if(tag==='queueOrder'){
      step=queueOrder(snap,a);
    }else if(tag==='personFields'){
      step=personFields(snap,a);
    }else if(tag==='schedule'){
      step=scheduleEvent(snap,a);
    }else if(tag==='layout'){
      step=layoutBoard(snap,a);
    }else if(tag==='moveNode'||tag==='movePin'){
      step=moveItem(snap,a);
    }else if(tag==='complete'){
      const ref=target(snap,'queue',a.id);
      if(typeof a.done!=='boolean'||a.done===ref.done)fail();
      step=fieldEdit('queue',ref.row,'done',ref.done,a.done);
      step.label=ref.title||'未命名';step.text=a.done?'已完成':'待办';
    }else if(tag==='rename'){
      if(!['maps','boards'].includes(a.kind))fail();
      const ref=target(snap,a.kind,a.id);
      step=fieldEdit(a.kind,ref.row,'name',ref.name,name(a.text));
      step.label=ref.name||'未命名';
    }else if(tag==='update'&&['pins','nodes','edges'].includes(a.kind)){
      step=nestedField(snap,a);
    }else if(tag==='update'){
      const row=existing(a.kind,a.id);
      const allowed=a.kind==='story'?['body','title','date','time']:['body',a.kind==='people'?'name':'title'];
      if(!['people','story','queue'].includes(a.kind)||!allowed.includes(a.field))fail();
      const before=snap.targets.get(a.kind+'/'+a.id)[a.field];
      if((before??'')!==str(a.before)||row[a.field]!==before)fail('conflict');
      let next=str(a.text);
      if(a.field==='date'){if(!StoryModel.validDate(next))fail();}
      else if(a.field==='time'){if(next&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(next))fail();}
      else if(a.field!=='body')next=name(next);
      step=fieldEdit(a.kind,row,a.field,before,next);
      step.label=row.name||row.title||'未命名';
    }else if(tag==='link'){
      const row=existing(a.kind,a.id),target=existing(a.targetKind,a.targetId);
      if(row===target||row.links?.some(l=>l.id===target.id&&l.kind===a.targetKind))fail();
      step=fieldEdit(a.kind,row,'links',row.links,[...(row.links||[]),{kind:a.targetKind,id:target.id}],target);
      step.text=(row.name||row.title||row.id)+' → '+(target.name||target.title||target.id);
    }else{
      const x={id:N.uid(),links:[]};
      if(tag==='chapter'){
        const parent=a.parentId==null||a.parentId===''?null:target(snap,'chapters',a.parentId).row;
        Object.assign(x,{title:name(a.title),text:str(a.text??''),summary:str(a.summary??'',4000),parentId:parent?.id??null});
        if(a.group===true){if(x.text)fail();x.group=true;}
        step=create('chapters',x,null,parent);
        if(a.open===true){
          if(x.group)fail('target');
          navigation={view:'write',kind:'chapters',id:x.id,label:x.title};
        }
      }else if(tag==='board'){
        step=create('boards',{id:x.id,name:name(a.name),nodes:[],edges:[],view:{x:70,y:80,k:1}});
      }else if(tag==='timeline'){
        const title=name(a.title);
        if(book.story.some(row=>row.type==='timeline'&&row.title===title))fail('conflict');
        if(newLines.some(r=>r.title===title))fail('conflict');
        const line={id:x.id,title,type:'timeline'};
        newLines.push(line);step=create('story',line);
      }else if(tag==='person'||tag==='task'){
        x.body=str(a.body??'');x.fields=a.fields?fieldsFor(a.fields):[];
        if(tag==='person')x.name=name(a.name);
        else{x.title=name(a.title);x.done=false;}
        step=create(tag==='person'?'people':'queue',x);
      }else if(tag==='event'){
        x.title=name(a.title);x.body=str(a.body??'');x.date=str(a.date??'',10);
        if(x.date&&!StoryModel.validDate(x.date))fail();
        if(a.time){const hhmm=clock(a.time);if(!hhmm)fail('action','time');x.time=hhmm;}
        if(a.holiday===true){if(!x.date)fail();x.type='holiday';x.yearly=a.yearly===true;}
        if(a.timeline){
          const lines=book.story.concat(newLines).filter(r=>r.type==='timeline'&&(r.title===a.timeline||r.id===a.timeline));
          if(lines.length!==1)fail('conflict');x.timeline=lines[0].id;
        }
        step=create('story',x,null,null,newLines.some(line=>line.id===x.timeline));
      }else if(tag==='pin'){
        const map=target(snap,'maps',a.mapId??snap.map).row;
        Object.assign(x,{name:name(a.name),body:str(a.body??''),...mapPosition(map,a)});
        step=create('pins',x,map);step.label=map.name||'未命名';
        step.text=x.name+' ('+Number(x.x.toFixed(2))+', '+Number(x.y.toFixed(2))+')'+(x.body?'\n'+x.body:'');
      }else fail();
    }
    for(const prev of steps){
      if(prev.id!==step.id||prev.kind!==step.kind)continue;
      const parts=[prev.part,step.part];
      if(step.kind==='boards'&&parts.includes('layout')&&[tag,prev.op].some(op=>['moveNode','node','edge'].includes(op)))fail();
      if(step.kind==='story'&&parts.includes('schedule')&&parts.some(p=>p==='date'||p==='time'))fail();
    }
    const key=step.kind+'/'+step.id+'/'+step.part;
    if(unique.has(key))fail('action','duplicate');unique.add(key);
    steps.push({...step,op:tag,undone:false});
  }
  return makePlan({book,identity:snap.identity},steps,navigation);
}
// Keep the request, exposed catalogue and manuscript snapshot out of history.
function makePlan(owner,steps,navigation){
  const {book}=owner,indices=steps.map((_,i)=>i);
  let applied=false,saving=false;
  const remaining=()=>applied?indices.filter(i=>!steps[i].undone):[];
  function check(reverse=false,index){
    canAct(owner);
    if(saving)fail('busy');
    if(reverse!==applied||(!reverse&&index!==undefined))fail('conflict');
    let list=steps;
    if(reverse){
      const active=remaining();
      if(!active.length||(index!==undefined&&!active.includes(index)))fail('conflict');
      list=index===undefined?active.reverse().map(i=>steps[i]):[steps[index]];
      checkReferences(book,list);
    }
    for(const s of list)s.check(book,reverse);
    if(!reverse)navigation?.check?.(book);
    return list;
  }
  async function save(){
    // App.flush keeps failed writes dirty for retry. The undo state must
    // describe the live book even if saving fails or the writer keeps typing.
    saving=true;
    try{await App.flush();}
    catch(cause){throw Error('agent.storage',{cause});}
    finally{saving=false;}
  }
  function apply(actor,reverse=false,index){
    const list=check(reverse,index);
    const touches=new Set(list.map(s=>s.kind));
    const chapters=new Set(list.filter(s=>s.kind==='chapters'&&(s.body||s.part)).map(s=>s.id));
    for(const id of chapters)App.snapshot(book.chapters.find(c=>c.id===id),true,true);
    for(const s of list)s.change(reverse,book,actor);
    applied=true;
    if(reverse)for(const s of list)s.undone=true;
    for(const kind of touches)App.changed(kind);
    if(touches.has('chapters')){
      if(!book.chapters.some(x=>x.id===App.ui.chapter)){
        App.ui.chapter=book.chapters.find(x=>!x.group)?.id;
        if(Dock.visible('write'))App.renderPane('write');
      }
      App.syncInput(document.querySelector('#chapter-title'),book.chapters.find(x=>x.id===App.ui.chapter)?.title||'');
      App.refreshChapterContext?.();App.chapterTree();App.status();
    }
    if(touches.has('title'))App.syncInput(document.querySelector('#work-title'),book.title);
    if(touches.has('prefs')){App.applyPrefs();App.resizeWriting();}
    if(touches.has('boards')&&!book.boards.some(b=>b.id===App.ui.board))App.ui.board=book.boards[0]?.id;
    for(const s of list)if(s.part==='layout')globalThis.Graph?.fitAfterLayout?.(book.boards.find(b=>b.id===s.id),reverse);
    for(const pane of new Set([...touches].map(k=>panes[k]).filter(Boolean)))if(Dock.visible(pane))App.refreshPane(pane);
    if(navigation&&!reverse)navigate(navigation);
    const last=[...list].reverse().find(s=>s.body)||list.at(-1);
    if(last&&!last.body&&!['prefs','maps'].includes(last.kind))Presence.agentNote(actor,{kind:last.kind,id:last.id,part:last.part,from:0,to:0});
    else if(last)Presence.renderMembers();
    return save();
  }
  return {steps,navigation,apply,check,remaining};
}
