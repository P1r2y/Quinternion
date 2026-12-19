'use strict';
(() => {
  const root=document.documentElement;
  root.setAttribute('data-ui-preview','');
  const inputSelector='input,textarea,[contenteditable="true"]';
  function quiet(el){
    if(!el.matches(inputSelector))return;
    el.setAttribute('autocomplete','off');
    el.setAttribute('autocorrect','off');
    el.setAttribute('autocapitalize','off');
    el.setAttribute('spellcheck','false');
    el.setAttribute('writingsuggestions','false');
  }
  document.addEventListener('focusin',e=>quiet(e.target),true);
  document.addEventListener('pointerdown',e=>quiet(e.target),true);
  document.querySelectorAll(inputSelector).forEach(quiet);

  function editGroup(field){
    const modal=field.closest('.modal');
    const picker=modal.querySelector('.branch-picker');
    const submit=modal.querySelector('#make-branch');
    if(!picker||!submit||modal.classList.contains('group-editor'))return;
    modal.classList.add('group-editor');
    const heading=document.createElement('div');
    heading.className='group-name';
    heading.innerHTML=N.icon('folder');
    field.before(heading);
    heading.append(field);
    field.placeholder='组名';
    quiet(field);
    const tools=document.createElement('div');
    tools.className='group-selection';
    tools.innerHTML='<span>章节</span><output aria-live="polite"></output><button type="button">全选</button>';
    const toggle=tools.querySelector('button');
    const counter=tools.querySelector('output');
    picker.before(tools);
    const items=[...picker.querySelectorAll('input[type="checkbox"]')];
    picker.setAttribute('role','group');
    picker.setAttribute('aria-label','章节');
    for(const box of items){
      const label=box.closest('label');
      label.title=label.textContent;
      const check=document.createElement('span');
      check.className='group-check';check.innerHTML=N.icon('check');
      check.setAttribute('aria-hidden','true');
      box.after(check);
    }
    const update=()=>{
      const count=items.reduce((n,box)=>n+Number(box.checked),0);
      counter.textContent=count+' / '+items.length;
      toggle.textContent=count===items.length?'清空':'全选';
      tools.hidden=picker.hidden=!items.length;
      submit.disabled=!field.value.trim();
    };
    toggle.onclick=()=>{
      const check=items.some(box=>!box.checked);
      for(const box of items)box.checked=check;
      update();
    };
    picker.onchange=update;
    picker.addEventListener('keydown',e=>{
      const index=items.indexOf(e.target);
      if(index<0||e.isComposing)return;
      if(e.key==='ArrowUp'||e.key==='ArrowDown'){
        e.preventDefault();items[N.clamp(index+(e.key==='ArrowUp'?-1:1),0,items.length-1)].focus();
      }
    });
    field.addEventListener('input',update);
    const cancel=document.createElement('button');
    cancel.className='button';cancel.type='button';
    cancel.textContent='取消';cancel.dataset.action='modal-close';
    submit.before(cancel);
    update();
    setTimeout(()=>{
      if(!field.isConnected)return;
      picker.querySelector('input:checked')?.closest('label').scrollIntoView({block:'nearest'});
      field.focus({preventScroll:true});
    },45);
  }
  const modalRoot=document.getElementById('modal-root');
  new MutationObserver(records=>{
    if(!records.some(r=>r.target===modalRoot||r.target.classList?.contains('modal-backdrop')))return;
    modalRoot.querySelectorAll(inputSelector).forEach(quiet);
    const name=document.getElementById('branch-name');
    if(name)editGroup(name);
  }).observe(modalRoot,{childList:true,subtree:true});
  function fillEmpty(){
    const list=document.querySelector('.outline-list:empty');
    if(list)list.innerHTML='<div class="empty" aria-label="大纲">'+N.icon('list')+'</div>';
    const shelf=document.querySelector('.shelf');
    if(shelf&&!shelf.querySelector('.shelf-empty')){
      const empty=document.createElement('div');
      empty.className='empty shelf-empty';
      empty.setAttribute('aria-hidden','true');
      empty.innerHTML=N.icon('image');
      shelf.append(empty);
    }
  }
  const view=document.getElementById('view');
  new MutationObserver(records=>{
    for(const r of records)if(r.target.classList?.contains('pane-content')||r.target===view){fillEmpty();break;}
  }).observe(view,{childList:true,subtree:true});
})();
