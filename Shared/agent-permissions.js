// Capabilities are granted by the writer per conversation, never by model output.
// A pending request can lose permissions but cannot acquire new ones.
export const groups=[
  ['text','编辑正文',['append','prepend','insert','selection','replace']],
  ['chapters','章节与摘要',['title','summary','chapter']],
  ['people','人物',['person','personFields']],['queue','队列',['task','complete','queueOrder']],
  ['story','事件与节日',['event','timeline','schedule']],['pins','地图标记',['pin','movePin']],
  ['boards','关系图',['board','node','edge','layout','moveNode']],['work','作品名',['bookTitle']],['appearance','外观设置',['appearance']],
  ['links','条目关联',['link']],['open','切换页面',['open']],
  ['find','作品检索',['find']],['web','联网搜索',[]],['files','查找会话文件',[]],['bookFiles','跨对话查找',[]],
  ['bookHistory','跨对话查消息',[]]
];
const records=['people','queue','story'];
export function permissions(){
  return Object.fromEntries(groups.map(([id])=>[id,id!=='bookFiles'&&id!=='bookHistory']));
}
export function allowedOps({rights,mode,scope}){
  if(mode==='ask')return [];
  const ops=groups.flatMap(([key,,names])=>rights[key]?names:[]);
  if(records.some(k=>rights[k])||rights.pins||rights.boards)ops.push('update');
  if(rights.pins||rights.boards)ops.push('rename');
  return ops.filter(op=>{
    if(op==='open')return true;
    if(scope==='none')return false;
    if(scope==='selection')return op==='selection';
    return scope==='book'||op!=='find';
  });
}
export function permits(policy,action){
  if(!allowedOps(policy).includes(action.op))return false;
  if(action.op==='chapter'&&(action.text&&!policy.rights.text||action.open===true&&!policy.rights.open))return false;
  if(action.op==='rename')return action.kind==='maps'?policy.rights.pins:action.kind==='boards'&&policy.rights.boards;
  if(action.op==='update'){
    if(action.kind==='pins')return policy.rights.pins;
    if(['nodes','edges'].includes(action.kind))return policy.rights.boards;
    return records.includes(action.kind)&&!!policy.rights[action.kind];
  }
  if(action.op==='link')return [action.kind,action.targetKind].every(k=>(k==='chapters'||records.includes(k))&&!!policy.rights[k]);
  return true;
}
export function checkAccess(policy,actions){
  if(!actions.every(action=>permits(policy,action)))throw Error('agent.permission');
}
export function editRights(thread,commit){
  App.modal('本次对话权限','<div id="agent-rights"></div>',
    N.textButton('取消','modal-close')+'<button class="button primary" id="agent-rights-save">保存</button>');
  const host=document.getElementById('agent-rights');
  for(const [key,label] of groups){
    const row=document.createElement('label'),box=document.createElement('input');
    box.type='checkbox';box.checked=thread.rights[key];box.name=key;
    row.append(box,document.createTextNode(label));host.append(row);
  }
  const find=host.querySelector('[name=files]'),all=host.querySelector('[name=bookFiles]');
  find.onchange=()=>{all.disabled=!find.checked;if(all.disabled)all.checked=false;};
  find.onchange();
  document.getElementById('agent-rights-save').onclick=()=>{
    const next=Object.fromEntries([...host.querySelectorAll('input')].map(box=>[box.name,box.checked]));
    App.closeModal();commit(next);
  };
}
