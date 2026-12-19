import {chapterTarget,target} from './agent-targets.js';

const fail=(code='action')=>{throw Error('agent.'+code)};
export const views={write:'正文',outline:'大纲',people:'人物',queue:'队列',calendar:'日历',maps:'地图',graph:'关系',images:'图床',
  search:'搜索',history:'历史',trash:'回收站',export:'导出',settings:'设置',collaboration:'协作',profile:'个人资料',find:'查找'};
const pageKinds={write:'chapters',outline:'chapters',history:'chapters',people:'people',queue:'queue',calendar:'story',graph:'boards',maps:'maps'};
export function navigationFor(snap,a){
  if(!Object.hasOwn(views,a.view))fail();
  const kind=pageKinds[a.view];
  const named=a.name??a.chapterTitle??a.title;
  const hasTarget=['id','name','title','chapter','chapterId','chapterTitle','boardId','mapId'].some(k=>Object.hasOwn(a,k));
  if(!hasTarget)return {view:a.view};
  if(!kind||snap.scope==='none')fail('scope');
  const ref=kind==='chapters'?chapterTarget(snap,named!=null?{...a,chapterTitle:named}:a):
    target(snap,kind,a.id??a.mapId??a.boardId??named,a.id==null&&a.mapId==null&&a.boardId==null);
  if(kind==='chapters'&&ref.group&&a.view!=='outline')fail('target');
  const timeline=kind==='story'&&ref.row.type==='timeline';
  const {id,row}=ref,label=row.title||row.name;
  return {view:a.view,kind,id,label,timeline,check(book){
    if(!book[kind].includes(row)||row.id!==id||(row.title||row.name)!==label)fail('conflict');
  }};
}
export function navigate(nav){
  const {id,view,kind}=nav;
  if(view==='history'&&id)App.go('write',id);
  if(['settings','export','search','trash','history','find'].includes(view)){App.actions[view]();return;}
  if(view==='collaboration'){Collaboration.openDialog();return;}
  if(view==='profile'){document.getElementById('profile-button')?.click();return;}
  if(nav.timeline){
    App.ui.calendar='story';App.ui.storyLine=id;App.go('calendar');App.refreshPane('calendar');return;
  }
  if(id&&kind!=='chapters'){App.jump(kind,id);return;}
  if(view==='outline'&&id){
    App.go('outline');
    const item=[...document.querySelectorAll('[data-outline]')].find(n=>n.dataset.outline===id);
    item?.scrollIntoView({block:'nearest'});
    return;
  }
  App.go(view,id);
}

const prefRules={
  theme:v=>v==='light'||v==='dark',
  fontSize:v=>Number.isInteger(v)&&v>=10&&v<=28,
  lineHeight:v=>Number.isFinite(v)&&v>=1.5&&v<=2.6,
  measure:v=>Number.isInteger(v)&&v>=590&&v<=2400
};
const prefLabels={theme:'外观',fontSize:'字号',lineHeight:'行距',measure:'行宽'};
export function bookField(snap,a){
  const book=snap.book,settings=a.op==='appearance',field=settings?a.field:'title';
  if(settings&&(!Object.hasOwn(prefRules,field)||!prefRules[field](a.value)))fail();
  if(!settings&&(typeof a.text!=='string'||!a.text.trim()||a.text.length>160||/[\0\r\n]/.test(a.text)))fail();
  const before=settings?snap.appearance[field]:snap.bookTitle,after=settings?a.value:a.text.trim();
  const get=()=>settings?book.prefs:book;
  if(before===after)fail();
  return {kind:settings?'prefs':'title',id:book.id,part:field,label:settings?prefLabels[field]:'作品名',
    old:String(before??''),text:String(after),
    check(book,reverse){if(get()?.[field]!== (reverse?after:before))fail('conflict');},
    change(reverse){
      if(settings)book.prefs??={};
      if(reverse&&before===undefined)delete get()[field];
      else get()[field]=reverse?before:after;
    }};
}
export function nestedField(snap,a){
  const pin=a.kind==='pins',kind=pin?'maps':'boards';
  const parent=target(snap,kind,pin?(a.mapId??snap.map):(a.boardId??snap.board)).row;
  if(!(pin?['name','body']:['text']).includes(a.field))fail();
  const row=parent[a.kind]?.find(x=>x.id===a.id);
  if(!row||typeof a.before!=='string'||(row[a.field]??'')!==a.before)fail('conflict');
  const old=row[a.field],text=a.text;
  if(typeof text!=='string'||text.includes('\0')||text.length>(pin&&a.field==='body'?24000:4000))fail();
  if(a.field==='name'&&(!text.trim()||text.length>160))fail();
  const {field,id,kind:children}=a;
  return {kind:pin?'pins':'boards',id:pin?id:parent.id,part:pin?field:id,label:parent.name||'未命名',old:old||'',text,
    check(book,reverse){
      if(!book[kind].includes(parent)||!parent[children]?.includes(row)||row.id!==id||row[field]!== (reverse?text:old))fail('conflict');
    },
    change(reverse){if(reverse&&old===undefined)delete row[field];else row[field]=reverse?old:text;}};
}
function point(value){return Number.isFinite(value)&&Math.abs(value)<=1e6;}
export function diagramItem(snap,a){
  const board=target(snap,'boards',a.boardId??snap.board).row;
  const node=a.op==='node',items=node?board.nodes:board.edges;
  const text=a.text??'';
  if(typeof text!=='string'||text.length>4000||text.includes('\0'))fail();
  const item={id:N.uid(),text};
  if(node){
    const {shape='rect',x,y}=a;
    if(!['rect','circle','diamond','text'].includes(shape)||!point(x)||!point(y))fail();
    Object.assign(item,{shape,x,y,w:shape==='circle'?120:180,h:shape==='circle'?120:88});
  }else{
    if(!a.from||!a.to||a.from===a.to)fail();
    Object.assign(item,{from:a.from,to:a.to});
  }
  const saved=structuredClone(item);
  const check=(book,reverse)=>{
    if(!book.boards.includes(board)||(node?board.nodes:board.edges)!==items)fail('conflict');
    if(!node&&(!board.nodes.some(n=>n.id===item.from)||!board.nodes.some(n=>n.id===item.to)))fail('conflict');
    if(reverse){
      if(!items.includes(item)||!sameValue(item,saved))fail('conflict');
      if(node&&board.edges.some(e=>e.from===item.id||e.to===item.id))fail('conflict');
    }else if(items.some(n=>n.id===item.id))fail('conflict');
  };
  return {kind:'boards',id:board.id,part:item.id,label:board.name||'未命名',text:text||[a.from,a.to].filter(Boolean).join(' → ')||item.shape,
    old:'',check,change(reverse){if(reverse)items.splice(items.indexOf(item),1);else items.push(item);}};
}
