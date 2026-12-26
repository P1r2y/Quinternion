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
  // One lifecycle for panels, anchored menus and dialogs. Reversing a
  // transition samples its current frame without cancelling size animation.
  const surfaces=new Map();
  function live(node){return !!node?.isConnected&&!node.closest('[inert]');}
  function stopSurface(node,capture=false){
    const active=surfaces.get(node);
    if(!active)return;
    let frame;
    if(capture){
      const style=getComputedStyle(node);
      frame={scale:style.scale==='none'?'1':style.scale,translate:style.translate==='none'?'0px':style.translate,
        opacity:getComputedStyle(active.veil||node).opacity};
    }
    active.stop();
    return frame;
  }
  function surface(node,exit,done,{veil,compact=false,offset=0,from}={}){
    const current=stopSurface(node,true)||from;
    node.inert=exit;
    if(reduced()||document.hidden||!node.isConnected){
      done?.();return;
    }
    const duration=compact?(exit?105:155):(exit?135:180);
    const opts={duration,easing:exit?'cubic-bezier(.32,0,.64,.45)':ease,fill:'both'};
    const rest={scale:'1',translate:'0px',opacity:'1'};
    const small={scale:compact?'.98':'.975',translate:offset+'px',opacity:exit?'0':compact?'.35':'0'};
    const start=current||(exit?rest:small),end=exit?small:rest;
    const frames=[start,end].map(({scale,translate,opacity})=>veil?{scale,translate}:{scale,translate,opacity});
    const animation=node.animate(frames,opts);
    const shade=veil?.animate([{opacity:start.opacity},{opacity:end.opacity}],opts);
    const active={veil,stop(){
      surfaces.delete(node);
      animation.onfinish=animation.oncancel=null;
      animation.cancel();shade?.cancel();
    },finish(){
      if(surfaces.get(node)!==active)return;
      active.stop();done?.();
    }};
    surfaces.set(node,active);
    animation.onfinish=animation.oncancel=active.finish;
  }
  function openSurface(node,options){surface(node,false,null,options);}
  function closeSurface(node,done,options){
    if(!node||node.inert)return;
    surface(node,true,done||(()=>node.remove()),options);
  }
  function settleSurfaces(){
    if(document.hidden||reduced())for(const active of surfaces.values())active.finish();
  }
  motion.addEventListener('change',settleSurfaces);
  document.addEventListener('visibilitychange',settleSurfaces);
  // Exactly one dialog can own the backdrop. Measure the destination after
  // callers have attached controls and changed the content in the same turn.
  let dialogMotion;
  function watchDialog(node,from){
    let last=from,animation,closed=false;
    let viewportW=innerWidth,viewportH=innerHeight;
    const sizeObserver=new ResizeObserver(()=>{
      if(!animation&&(last?.width!==node.offsetWidth||last?.height!==node.offsetHeight))fit();
    });
    // Only watch content while an animated dimension masks the natural size.
    // A late response can then redirect a running transition before paint.
    const contentObserver=new MutationObserver(()=>{if(animation)fit();});
    function stop(){
      contentObserver.disconnect();
      sizeObserver.disconnect();
      animation?.cancel();
      animation=null;
      node.classList.remove('dialog-sizing');
    }
    function current(){
      return animation?node.getBoundingClientRect():last;
    }
    function fit(change){
      if(closed||!node.isConnected)return;
      const start=current();
      stop();
      change?.();
      const viewportChanged=viewportW!==innerWidth||viewportH!==innerHeight;
      viewportW=innerWidth;viewportH=innerHeight;
      const end=last={width:node.offsetWidth,height:node.offsetHeight};
      if(!start||reduced()||document.hidden||viewportChanged||
        (Math.abs(start.width-end.width)<1&&Math.abs(start.height-end.height)<1)){
        sizeObserver.observe(node);
        return;
      }
      node.classList.add('dialog-sizing');
      const frames=[start,end].map(rect=>({width:rect.width+'px',height:rect.height+'px'}));
      const next=animation=node.animate(frames,{duration:160,easing:ease,fill:'both'});
      contentObserver.observe(node,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
      next.onfinish=()=>{
        if(!closed&&animation===next)fit();
      };
    }
    function dispose(){
      const rect=current()||node.getBoundingClientRect();
      closed=true;
      stop();
      if(dialogMotion?.node===node)dialogMotion=null;
      return rect;
    }
    dialogMotion={node,update:fit};
    queueMicrotask(()=>{if(!closed&&!animation)fit();});
    return dispose;
  }
  function resizeHeight(node,update){
    if(dialogMotion?.node.contains(node))return dialogMotion.update(update);
    const from=node.getBoundingClientRect().height;
    playing.get(node)?.cancel();
    update();
    const to=node.getBoundingClientRect().height;
    if(from!==to)play(node,[from,to].map(h=>({height:h+'px',overflow:'hidden'})),160);
  }
  // One bounded cross-fade on the visible surface. The compositor can
  // capture wrapped text, form values and canvas pixels without a DOM copy.
  let swap=null,lastChapter=-Infinity;
  function finishTurn(){
    const task=swap;
    if(!task||task.applying)return;
    swap=null;
    task.cancel();
    task.apply();
  }
  motion.addEventListener('change',finishTurn);
  function dissolve(host,update,chapterDirection=0){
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
          if(!chapterDirection&&swap===task&&task.waiting){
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
    if(chapterDirection){
      // Do not composite the text layer. Subpixel translation and opacity
      // changes are especially visible on bold text. Only move the rule.
      const now=performance.now(),rapid=now-lastChapter<180;
      lastChapter=now;
      const enter=()=>{
        if(swap!==task||fade)return;
        clearTimeout(timeout);
        const cue=host.querySelector('.chapter-cue');
        if(rapid||!cue?.isConnected||document.hidden||reduced()){end();return;}
        // Animate the small background only. Even a transformed sibling can
        // promote the scrolling text to a layer and change glyph antialiasing.
        const start=chapterDirection>0?'-100%':'200%';
        const finish=chapterDirection>0?'200%':'-100%';
        fade=cue.animate([
          {backgroundPositionX:start},
          {backgroundPositionX:finish}
        ],{duration:180,easing:'cubic-bezier(.32,0,.22,1)'});
        fade.onfinish=fade.oncancel=end;
      };
      task.done=()=>{task.waiting=false;if(!running)enter();};
      try{task.apply();}catch(error){end();throw error;}
      if(task.waiting)timeout=setTimeout(end,400);
      else enter();
      return;
    }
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
  function closeMenu(restore=false){if(!menu)return;const old=menu;menu=null;closeSurface(old,undefined,{compact:true,offset:-3});const target=returnFocus;returnFocus=null;if(restore&&target?.isConnected)target.focus({preventScroll:true});}
  function context(event,items){event.preventDefault();event.stopPropagation();hideTip();Controls.close();closeMenu();for(const old of document.querySelectorAll('.context-menu[inert]')){stopSurface(old);old.remove();}returnFocus=document.activeElement;menu=document.createElement('div');menu.className='context-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label','菜单');
    for(const item of items){if(!item){const line=document.createElement('div');line.className='menu-separator';line.setAttribute('role','separator');menu.append(line);continue;}const b=document.createElement('button');b.className='menu-item'+(item.danger?' danger':'');b.setAttribute('role','menuitem');b.disabled=!!item.disabled;b.innerHTML=N.icon(item.icon||'file')+`<span>${N.esc(item.label)}</span>`+(item.key?`<kbd>${N.esc(item.key)}</kbd>`:'');b.onclick=()=>{closeMenu(true);item.run?.();};menu.append(b);}
    document.body.append(menu);const r=menu.getBoundingClientRect();const target=event.target?.getBoundingClientRect?.();const x=event.clientX||target?.left||12,y=event.clientY||target?.bottom||12;Object.assign(menu.style,{left:Math.max(8,Math.min(x,innerWidth-r.width-8))+'px',top:Math.max(8,Math.min(y,innerHeight-r.height-8))+'px'});menu.querySelector('button:not(:disabled)')?.focus({preventScroll:true});openSurface(menu,{compact:true,offset:-4});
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
  // A new pane has no outgoing image. Use the incoming half of the same
  // transition, without delaying focus or layering it over a running dissolve.
  function enterPane(node){
    if(!node||swap?.applying||reduced()||document.hidden)return;
    node.classList.add('pane-appearing');
    const events=new AbortController();
    const finish=e=>{
      if(e.type.startsWith('animation')&&(e.target!==node||e.animationName!=='mix-in'))return;
      events.abort();
      clearTimeout(timer);
      node.classList.remove('pane-appearing');
    };
    const timer=setTimeout(()=>finish({type:'timeout'}),300);
    for(const type of ['keydown','pointerdown','compositionstart','beforeinput','wheel','visibilitychange'])
      document.addEventListener(type,finish,{capture:true,signal:events.signal});
    for(const type of ['animationend','animationcancel'])node.addEventListener(type,finish,{signal:events.signal});
  }
  return {live,openSurface,closeSurface,stopSurface,context,closeMenu,reveal,watchDialog,resizeHeight,dissolve,finishTurn,awaiting,enterPane,get menuOpen(){return !!menu||Controls.open;}};
})();
