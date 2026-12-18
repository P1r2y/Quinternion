const rowSelector = '[data-chapter],[data-outline]';
const chapterId = el => el?.dataset.chapter || el?.dataset.outline;
const rowFor = id => [...document.querySelectorAll('#chapter-tree [data-chapter]')].find(el=>chapterId(el)===id);
const list = () => App.state.chapters;
const get = id => list().find(c=>c.id===id);
const siblings = c => list().filter(x=>(x.parentId||null)===(c.parentId||null));

function refresh(id) {
  const host = document.getElementById('chapter-tree');
  const y = host.scrollTop, outline = document.querySelector('[data-pane=outline] .pane-content');
  const oy = outline?.scrollTop;
  App.changed('chapters');
  App.chapterTree();
  if (outline) { App.renderPane('outline'); outline.scrollTop=oy; }
  host.scrollTop=y;
  const el = rowFor(id);
  el?.scrollIntoView({block:'nearest'});
  if (el && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    el.animate([{backgroundColor:'var(--edge)'},{backgroundColor:'var(--accent-soft)'},{}],{duration:360});
  App.status();
}

// Reorder the branch as a unit, even when older files keep siblings and
// children interleaved in the flat chapter array.
function move(id, target, where) {
  const source=get(id), dest=get(target);
  if (!source || (!dest && where!=='root')) return;
  const branch=N.descendants(list(),id);
  if (dest && branch.has(target)) return;
  const rows=N.tree(list()).map(x=>x.item);
  const rest=rows.filter(row=>!branch.has(row.id));
  let at=rest.length, parent=null;
  if (dest) {
    parent=where==='inside'?dest.id:dest.parentId||null;
    at=rest.indexOf(dest);
    if (where!=='before') {
      const group=N.descendants(list(),target);
      while(at<rest.length && group.has(rest[at].id))at++;
    }
  }
  source.parentId=parent;
  if (parent) App.ui.collapsed.delete(parent);
  App.state.chapters=rest.slice(0,at).concat(rows.filter(row=>branch.has(row.id)),rest.slice(at));
  refresh(id);
}
function change(id, action) {
  const c=get(id);
  if (!c) return;
  const rows=siblings(c), i=rows.indexOf(c);
  if (action==='up' && i) move(id,rows[i-1].id,'before');
  if (action==='down' && rows[i+1]) move(id,rows[i+1].id,'after');
  if (action==='in' && i) move(id,rows[i-1].id,'inside');
  if (action==='out' && c.parentId) move(id,c.parentId,'after');
}
function chooseParent(id) {
  const skip=N.descendants(list(),id);
  const entries=N.tree(list()).filter(x=>!skip.has(x.item.id));
  App.modal('移至','<div class="branch-picker"><button class="list-option" data-parent="">'+N.icon('folder')+'顶层</button>'+
    entries.map(({item,depth})=>'<button class="list-option" style="padding-left:'+Math.min(135,10+depth*14)+'px" data-parent="'+item.id+'">'+N.icon(item.group?'folder':'file')+N.esc(N.name(item))+'</button>').join('')+'</div>');
  document.querySelector('.branch-picker').onclick=e=>{
    const b=e.target.closest('[data-parent]');
    if(!b)return;
    App.closeModal();
    move(id,b.dataset.parent,b.dataset.parent?'inside':'root');
  };
}
function group(id) {
  const c=get(id), parent=c?.parentId||null;
  const rows=c?siblings(c):list().filter(x=>!x.parentId);
  App.modal('分组','<input id="branch-name" class="modal-title-input" maxlength="120" aria-label="组名" placeholder="组名">'+
    '<div class="branch-picker">'+rows.map(row=>'<label class="list-option"><input type="checkbox" value="'+row.id+'" '+(row.id===id?'checked':'')+'><span>'+N.esc(N.name(row))+'</span></label>').join('')+'</div>',
    '<button id="make-branch" class="button primary">确定</button>');
  const input=document.getElementById('branch-name');
  document.getElementById('make-branch').onclick=()=>{
    const title=input.value.trim();
    if(!title){input.focus();return;}
    const ids=new Set([...document.querySelectorAll('.branch-picker input:checked')].map(x=>x.value));
    if ((parent && !get(parent)) || [...ids].some(k=>!get(k)||(get(k).parentId||null)!==parent)) {
      App.closeModal();App.toast('目录已更新，请重新选择');return;
    }
    const folder={id:N.uid(),group:true,title,parentId:parent,text:'',summary:'',links:[]};
    let at=list().findIndex(x=>ids.has(x.id));
    if(at<0)at=list().length;
    list().splice(at,0,folder);
    for(const item of list())if(ids.has(item.id))item.parentId=folder.id;
    App.ui.collapsed.delete(parent);
    App.closeModal();
    refresh(folder.id);
    if (!App.ui.chapter) App.go('write',folder.id);
  };
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)document.getElementById('make-branch').click()};
}
function menu(e,id) {
  const c=get(id);
  if(!c)return;
  const rows=siblings(c), i=rows.indexOf(c);
  const step=(label,icon,op,key,disabled)=>({label,icon,key,disabled,run:()=>change(id,op)});
  UI.context(e,[
    {label:'打开',icon:'pen',run:()=>{App.browse('write',id);document.getElementById('drawer-close')?.click();}},
    {label:'子章',icon:'plus',run:()=>{App.addChapter(id);document.getElementById('drawer-close')?.click();}},
    {label:'分组',icon:'folder',run:()=>group(id)},null,
    step('缩进','indent','in','Alt →',!i),step('提升','outdent','out','Alt ←',!c.parentId),
    step('上移','left','up','Alt ↑',!i),step('下移','down','down','Alt ↓',i===rows.length-1),
    {label:'移至',icon:'move',run:()=>chooseParent(id)},null,
    {label:'删除',icon:'trash',danger:true,run:()=>App.remove('chapters',id)}
  ]);
}
let hint;
function clear() {
  if (hint) delete hint.dataset.dropZone;
  hint=null;
}
function zone(e,row) {
  const box=row.getBoundingClientRect(), part=(e.clientY-box.top)/box.height;
  return e.shiftKey || (part>=.28&&part<=.72)?'inside':part<.28?'before':'after';
}
function init() {
  document.addEventListener('click', e=>{
    const more=e.target.closest('[data-branch]');
    if(!more)return;
    e.stopPropagation();
    if (more.dataset.branch) menu(e,more.dataset.branch);
    else group(null);
  },true);
  document.addEventListener('keydown',e=>{
    const row=e.target.closest(rowSelector);
    const op={ArrowLeft:'out',ArrowRight:'in',ArrowUp:'up',ArrowDown:'down'}[e.key];
    if(!row||!op||!e.altKey||e.isComposing)return;
    e.preventDefault();
    const id=chapterId(row), input=e.target.matches('input,textarea');
    const start=e.target.selectionStart,end=e.target.selectionEnd,cls=e.target.className;
    change(id,op);
    const el=input?document.querySelector('[data-outline="'+id+'"] .'+cls.split(' ')[0]):rowFor(id);
    el?.focus({preventScroll:true});if(input)el?.setSelectionRange(start,end);
  });
  document.addEventListener('dragover',e=>{
    if(App.ui.drag?.kind!=='chapters')return;
    const row=e.target.closest(rowSelector);clear();
    if(!row)return;
    e.stopPropagation();e.preventDefault();
    hint=row;row.dataset.dropZone=zone(e,row);
  },true);
  document.addEventListener('drop',e=>{
    if(App.ui.drag?.kind!=='chapters')return;
    const row=e.target.closest(rowSelector),id=App.ui.drag.id;
    clear();App.ui.drag=null;
    if(!row)return;
    e.preventDefault();e.stopPropagation();
    move(id,chapterId(row),zone(e,row));
  },true);
  document.addEventListener('dragend',()=>{clear();App.ui.drag=null;},true);
  const add=document.querySelector('.section-caption [data-action="chapter-add"]');
  add.insertAdjacentHTML('beforebegin','<button class="icon-button" data-branch="" data-tip="分组" aria-label="分组">'+N.icon('folder')+'</button>');
}
window.addEventListener('DOMContentLoaded',init);
export const Structure={menu,change,group};
