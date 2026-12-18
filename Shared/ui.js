'use strict';
window.UI=(()=>{
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const reduced=()=>motion.matches;
  let menu=null,returnFocus=null,tip=null,tipTimer=0;
  const ease='cubic-bezier(.18,.74,.23,1)';
  const playing=new WeakMap();
  function play(node,frames,duration,options){
    if(!node||reduced())return;
    playing.get(node)?.cancel();
    const animation=node.animate(frames,{duration,easing:ease,...options});
    playing.set(node,animation);
  }
  // One bounded cross-fade on the visible surface. The compositor can
  // capture wrapped text, form values and canvas pixels without a DOM copy.
  let swap=null;
  function finishTurn(){
    const task=swap;
    if(!task||task.applying)return;
    swap=null;
    task.cancel();
    task.apply();
  }
  motion.addEventListener('change',finishTurn);
  function dissolve(host,update){
    if(swap?.applying)return update();
    finishTurn();
    if(reduced()||document.hidden||!host?.isConnected||window.Writer?.composing)return update();
    const events=new AbortController();
    let running=false,applied=false,transition,fade,timeout,resolve;
    const task=swap={
      get applying(){return running},
      apply(){
        if(applied)return;
        applied=running=true;
        try{
          update();
          if(swap===task&&task.waiting){
            return new Promise(done=>{resolve=done;timeout=setTimeout(done,85)});
          }
        }finally{running=false;}
      },
      cancel(){
        clearTimeout(timeout);
        resolve?.();
        transition?.skipTransition();
        fade?.cancel();
        end();
      }
    };
    function end(){
      events.abort();
      if(swap===task)swap=null;
      if(swap?.host!==host)host.classList.remove('mix-surface');
      clearTimeout(timeout);
    }
    task.host=host;
    task.done=()=>{task.waiting=false;resolve?.();};
    const opts={capture:true,passive:true,signal:events.signal};
    for(const e of ['pointerdown','keydown','wheel','beforeinput','touchstart','compositionstart','visibilitychange'])
      document.addEventListener(e,finishTurn,opts);
    window.addEventListener('resize',finishTurn,opts);
    // Scope capture to the editor or dock. A document-wide snapshot
    // blocks unrelated navigation hit-testing while preparing a frame.
    if(host.startViewTransition){
      host.classList.add('mix-surface');
      try{
        transition=host.startViewTransition(()=>task.apply());
        transition.ready.catch(()=>{});
        transition.finished.then(end,end);
        return;
      }catch{host.classList.remove('mix-surface');}
    }
    // Older WebViews still fade both sides. Interaction always commits now.
    fade=host.animate([{opacity:1},{opacity:0}],{duration:54,fill:'both'});
    fade.onfinish=async()=>{
      if(swap!==task)return;
      try{await task.apply();}catch(error){end();throw error;}
      if(swap!==task)return;
      fade.cancel();
      fade=host.animate([{opacity:0},{opacity:1}],{duration:86,easing:'ease-out'});
      fade.onfinish=end;
    };
  }
  function awaiting(){
    const task=swap;
    if(!task?.applying)return;
    task.waiting=true;
    return task.done;
  }
  function reveal(el){
    if(el?.matches('.node-shape'))play(el,[{scale:.78},{scale:1.035,offset:.74},{scale:1}],220);
  }
  function hideTip(){clearTimeout(tipTimer);tip?.remove();tip=null;}
  function closeMenu(restore=false){if(!menu)return;menu.remove();menu=null;const target=returnFocus;returnFocus=null;if(restore&&target?.isConnected)target.focus({preventScroll:true});}
  function context(event,items){event.preventDefault();event.stopPropagation();hideTip();Controls.close();closeMenu();returnFocus=document.activeElement;menu=document.createElement('div');menu.className='context-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label','菜单');
    for(const item of items){if(!item){const line=document.createElement('div');line.className='menu-separator';line.setAttribute('role','separator');menu.append(line);continue;}const b=document.createElement('button');b.className='menu-item'+(item.danger?' danger':'');b.setAttribute('role','menuitem');b.disabled=!!item.disabled;b.innerHTML=N.icon(item.icon||'file')+`<span>${N.esc(item.label)}</span>`+(item.key?`<kbd>${N.esc(item.key)}</kbd>`:'');b.onclick=()=>{closeMenu(true);item.run?.();};menu.append(b);}
    document.body.append(menu);const r=menu.getBoundingClientRect();const target=event.target?.getBoundingClientRect?.();const x=event.clientX||target?.left||12,y=event.clientY||target?.bottom||12;Object.assign(menu.style,{left:Math.max(8,Math.min(x,innerWidth-r.width-8))+'px',top:Math.max(8,Math.min(y,innerHeight-r.height-8))+'px'});menu.querySelector('button:not(:disabled)')?.focus({preventScroll:true});reveal(menu);
  }
  function showTip(target){hideTip();if(menu||!target?.dataset.tip)return;tipTimer=setTimeout(()=>{if(!target.isConnected||!(target.matches(':hover')||target===document.activeElement))return;tip=document.createElement('div');tip.className='ui-tooltip';tip.setAttribute('role','tooltip');tip.textContent=target.dataset.tip;document.body.append(tip);const a=target.getBoundingClientRect(),b=tip.getBoundingClientRect();Object.assign(tip.style,{left:N.clamp(a.x+a.width/2-b.width/2,6,innerWidth-b.width-6)+'px',top:(a.bottom+b.height+10>innerHeight?a.top-b.height-7:a.bottom+7)+'px'});},400);}
  function records(e){if(e.defaultPrevented||e.target.closest('input,textarea,[contenteditable]'))return;const row=e.target.closest('[data-chapter],[data-outline],[data-person],[data-queue-row],[data-story-row]');if(!row)return;const d=row.dataset,id=d.chapter||d.outline||d.person||d.queueRow||d.storyRow,kind=d.chapter||d.outline?'chapters':d.person?'people':d.queueRow?'queue':'story';if(kind==='chapters')return Structure.menu(e,id);const action=kind==='chapters'?'chapter-add':kind==='people'?'person-add':kind==='queue'?'queue-add':'story-add';context(e,[{label:'打开',icon:'pen',run:()=>{if(kind==='chapters')App.go('write',id);else (row.matches('[data-person]')?row:row.querySelector('[data-queue-edit],[data-story-edit]'))?.click();}},{label:'添加',icon:'plus',run:()=>App.actions[action]()},null,{label:'删除',icon:'trash',danger:true,run:()=>App.remove(kind,id)}]);}
  document.addEventListener('DOMContentLoaded',()=>{
    document.addEventListener('pointerover',e=>{const t=e.target.closest('[data-tip]');if(t&&!t.contains(e.relatedTarget))showTip(t);});
    document.addEventListener('pointerout',e=>{const t=e.target.closest('[data-tip]');if(t&&!t.contains(e.relatedTarget))hideTip();});
    document.addEventListener('focusin',e=>{if(e.target.matches('[data-tip]:focus-visible'))showTip(e.target);});
    document.addEventListener('focusout',hideTip);
    document.addEventListener('pointerdown',e=>{hideTip();if(menu&&!menu.contains(e.target))closeMenu();},true);
    document.addEventListener('keydown',e=>{if(!menu)return;const buttons=[...menu.querySelectorAll('button:not(:disabled)')],i=buttons.indexOf(document.activeElement);if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();e.stopImmediatePropagation();closeMenu(true);}else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();e.stopImmediatePropagation();const n=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[n]?.focus();}},true);
    document.addEventListener('contextmenu',records);
    document.addEventListener('scroll',()=>{hideTip();closeMenu();},true);
    window.addEventListener('blur',()=>{hideTip();closeMenu();});window.addEventListener('resize',()=>{hideTip();closeMenu();});
  });
  function showSource(node){
    play(node,[{opacity:.86},{opacity:1}],92);
  }
  return {context,closeMenu,reveal,dissolve,finishTurn,awaiting,showSource,get menuOpen(){return !!menu||Controls.open;}};
})();
