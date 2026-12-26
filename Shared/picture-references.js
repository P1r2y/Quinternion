import {localPreview} from './fragments.js';
import {load} from './pictures.js';

// Resolve a location against the current local copy before navigating. A
// location returned by the server is never a selector, URL or application action.
const labels={chapters:'正文',people:'人物',queue:'队列',story:'故事日历',boards:'关系图',
  versions:'历史',pins:'地图标记',title:'作品'};
const icons={chapters:'book',people:'person',queue:'queue',story:'calendar',boards:'graph',
  versions:'history',pins:'pin',title:'book'};
const parts={fields:'字段',nodes:'节点',edges:'连线',title:'标题',name:'名称'};
const fieldLabel=hit=>hit.kind==='chapters'&&hit.field==='summary'?'大纲':labels[hit.kind];
function source(hit,hash){
  const {kind,id,field,slot,property,trashId,from}=hit;
  if(!Object.hasOwn(labels,kind)||!Number.isSafeInteger(from)||from<0)return;
  const s=App.state;
  let row;
  if(trashId)row=s.trash.find(x=>x.id===trashId&&x.kind===kind)?.items.find(x=>x.id===id);
  else if(kind==='title')row=s;
  else if(kind==='pins')row=s.maps.flatMap(m=>m.pins).find(x=>x.id===id)||s.cloud?.base?.['pins/'+id];
  else row=s[kind].find(x=>x.id===id);
  if(!row||!Object.hasOwn(row,field))return;
  let value=row[field],part;
  if(Number.isSafeInteger(slot)&&Array.isArray(value)){
    part=value[slot];
    value=part&&Object.hasOwn(part,property)?part[property]:null;
  }
  const uri='quinternion-image:'+hash;
  if(typeof value!=='string'||!value.startsWith(uri,from))return;
  const to=from+uri.length;
  const prefix=/!\[[^\]\r\n]{0,240}\]\($/.exec(value.slice(Math.max(0,from-244),from));
  const tag=prefix&&value[to]===')';
  return {row,part,value,tag,from:tag?from-prefix[0].length:from,to:tag?to+1:to};
}

export function referenceList(hits,follow,resume){
  const list=document.createElement('div');
  list.className='picture-ref-list';
  const ranks=new Map();
  if(hits.some(x=>x.kind==='versions')){
    const counts=new Map(),history=App.state.versions;
    for(let i=history.length-1;i>=0;i--){
      const v=history[i],n=(counts.get(v.chapterId)||0)+1;
      counts.set(v.chapterId,n);ranks.set(v.id,n);
    }
  }
  const sorted=hits.slice().sort((a,b)=>a.kind==='versions'&&b.kind==='versions'?ranks.get(a.id)-ranks.get(b.id):0);
  for(const hit of sorted){
    const row=document.createElement('button');
    row.type='button';row.className='picture-ref-row';
    if(resume&&['id','kind','field','slot','property','line','trashId'].every(k=>hit[k]===resume[k]))
      row.dataset.returned='';
    const icon=hit.trash?'trash':hit.kind==='chapters'&&hit.field==='summary'?'list':icons[hit.kind];
    const type=fieldLabel(hit);
    const sub=parts[hit.field];
    const detail=hit.at!=null?N.dayKey(new Date(hit.at))+' '+new Date(hit.at).toTimeString().slice(0,5):hit.date;
    const rank=ranks.get(hit.id);
    const label=[hit.trash?'回收站':'',type+(hit.kind==='versions'&&rank?' #'+rank:''),detail,
      [sub,hit.part].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
    const position=(Locale.en?'Line '+hit.line:'第 '+hit.line+' 行')+(hit.count>1?' × '+hit.count:'');
    row.innerHTML='<span class="ref-symbol">'+N.icon(icon)+'</span><span class="ref-text"><strong></strong><span></span></span>'+
      '<span class="ref-line"></span>'+N.icon('chevron');
    const title=hit.title||'未命名';
    row.querySelector('strong').textContent=title;
    const details=row.querySelector('.ref-text span');
    if(hit.at!=null){
      details.append(type+(rank?' #'+rank:''));
      const date=document.createElement('time');
      date.textContent=detail;details.append(date);
    }else details.textContent=label;
    row.querySelector('.ref-line').textContent=position;
    row.title=title+' · '+label+' · '+position;
    row.onclick=()=>follow(hit);
    list.append(row);
  }
  return list;
}

let returning;
export function leaveLocation(){
  if(!returning)return;
  returning.remove();returning=null;
}
function addReturn(back){
  leaveLocation();
  const panel=returning=document.createElement('div');
  panel.id='picture-return';
  panel.innerHTML='<button type="button" aria-label="返回引用" title="返回引用">'+N.icon('left')+'<span>返回引用</span></button>'+
    '<button type="button" aria-label="关闭">'+N.icon('close')+'</button>';
  panel.firstChild.onclick=back;
  panel.lastChild.onclick=leaveLocation;
  document.querySelector('.titlebar .brand').append(panel);
  UI.openSurface(panel);
}
function selectText(input,{value,from,to}){
  if(!input)return;
  const offset=value.slice(0,from).replace(/\r\n?/g,'\n').length;
  input.focus({preventScroll:true});
  const caret=offset+to-from;
  input.setSelectionRange(caret,caret);
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
    input.animate([{backgroundColor:'var(--accent-soft)'},{backgroundColor:'transparent'}],{duration:750});
  input.scrollIntoView({block:'center',inline:'nearest'});
  if(input.tagName==='TEXTAREA'){
    const before=input.value.slice(0,offset);
    const lines=before.split('\n').length-1;
    input.scrollTop=Math.max(0,lines*parseFloat(getComputedStyle(input).lineHeight)-input.clientHeight/3);
  }
}
function readOnly(hit,match,back,item){
  const heading=hit.trash?'回收站':fieldLabel(hit);
  const where=hit.at!=null?N.dayKey(new Date(hit.at))+' '+new Date(hit.at).toTimeString().slice(0,8):hit.trash?fieldLabel(hit):'';
  App.modal(heading,'<div class="picture-location"><strong>'+N.esc(hit.title||'未命名')+
    '</strong><span>'+N.esc(where)+'</span></div><div class="version-text picture-excerpt"></div>',
    '<button type="button" class="button" id="picture-back">'+N.icon('left')+'返回引用</button>');
  const host=document.querySelector('.picture-excerpt');
  const {value,from,to}=match;
  const mark=document.createElement('mark');
  const start=Math.max(0,from-1500),end=Math.min(value.length,to+1500);
  if(match.tag){
    const button=document.createElement('button'),img=new Image();
    img.src='data:image/webp;base64,'+item.thumb;img.alt=item.name;
    button.type='button';button.setAttribute('aria-expanded','false');button.setAttribute('aria-label','放大');
    button.append(img);mark.append(button);
    button.onclick=()=>{
      const show=button.getAttribute('aria-expanded')!=='true';
      button.setAttribute('aria-expanded',String(show));
      button.setAttribute('aria-label',show?'缩小':'放大');
      if(!img.dataset.picture){
        img.dataset.picture=item.hash;
        img.addEventListener('load',()=>{if(UI.live(mark))mark.scrollIntoView({block:'center'});},{once:true});
        load(img);
      }
      mark.scrollIntoView({block:'center'});
    };
  }else mark.textContent=value.slice(from,to);
  host.append((start?'…':'')+value.slice(start,from),mark,value.slice(to,end)+(end<value.length?'…':''));
  document.getElementById('picture-back').onclick=back;
  requestAnimationFrame(()=>{if(UI.live(mark))mark.scrollIntoView({block:'center'});});
}
export function followReference(hit,item,back){
  const match=source(hit,item.hash);
  if(!match)return false;
  const {kind,id,field,slot,property}=hit;
  const {value,from,to}=match;
  const selector=field==='fields'&&Number.isSafeInteger(slot)?
    '[data-field-'+(property==='key'?'key':'value')+'="'+slot+'"]':field==='body'?'#item-body':'#item-title';
  const s=App.state;
  if(hit.trash||kind==='versions'||(kind==='pins'&&!s.maps.some(m=>m.pins.some(p=>p.id===id)))||
    (kind==='story'&&match.row.type==='timeline')||
    !['text','title','name','summary','body','fields','nodes','edges'].includes(field)){
    readOnly(hit,match,back,item);return true;
  }
  App.closeModal(false);
  if(kind==='chapters'&&field==='text'){
    App.go('write',id);
    Preview.set(false);
    const start=value.slice(0,from).replace(/\r\n?/g,'\n').length;
    Writer.jumpTo(start,start+to-from);
    if(match.tag)localPreview(true);
    if(window.QuinternionAndroid)Writer.view?.contentDOM.blur();
  }else if(kind==='chapters'){
    App.go('outline');
    const input=App.outlineInput(id,field);
    selectText(input,match);
  }else if(kind==='title')selectText(document.getElementById('work-title'),match);
  else if(kind==='pins'){
    Maps.locate(id);
    selectText(document.getElementById(field==='body'?'pin-body':'pin-name'),match);
  }else if(kind==='boards'){
    App.jump(kind,id);
    if(match.part){Graph.locate(match.part.id);selectText(document.getElementById('graph-text'),match);}
  }else{
    App.jump(kind,id,hit.date);
    selectText(document.querySelector(selector),match);
  }
  addReturn(back);
  return true;
}
