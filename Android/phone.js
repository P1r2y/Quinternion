'use strict';
(() => {
  const $ = selector => document.querySelector(selector);
  function drawer(open) {
    document.body.classList.toggle('book-open', open);
    $('#phone-menu').setAttribute('aria-expanded', String(open));
    $('.sidebar').inert = !open;
    if (open) document.activeElement?.blur();
  }
  window.phoneFlush = () => {
    if (!window.Dock?.ready) return;
    Writer.rememberPosition();
    App.flush().catch(()=>{});
  };
  window.phoneResume = () => {
    if (!window.Dock?.ready) return;
    Writer.resize();
  };
  window.phoneBack = () => {
    if (!window.Dock?.ready) return false;
    if (Controls.close(true)) return true;
    if (UI.menuOpen) UI.closeMenu();
    else if ($('.modal')) App.closeModal();
    else if (window.Agent?.back()) return true;
    else if (Composer.open) Composer.close();
    else if (Preview.shown && document.querySelector('.editing-source')) document.querySelector('.editing-source .block-edit').click();
    else if (document.body.classList.contains('book-open')) drawer(false);
    else if ($('#find-box:not([hidden])')) App.actions.find();
    else if ($('.context-panel')) App.actions.context();
    else if ($('.app.focus')) App.actions.focus();
    else if ($('.map-pin-panel')) App.actions['pin-close']();
    else if ($('#opening').hidden && Dock.active !== 'write') App.browse('write');
    else { phoneFlush(); return false; }
    return true;
  };
  // Keep the graph and map's existing camera transforms and hit testing.
  const touches = new Map();
  let target, pinching = false, distance = 0;
  function measure() {
    const [a,b] = [...touches.values()];
    const gap = Math.hypot(a.x-b.x,a.y-b.y);
    if (distance && gap > 2) target.dispatchEvent(new WheelEvent('wheel',{
      bubbles:true, cancelable:true, clientX:(a.x+b.x)/2, clientY:(a.y+b.y)/2,
      deltaY:-Math.log(gap/distance) * 500,
    }));
    distance = gap;
  }
  function gesture(e) {
    if (!e.isTrusted || e.pointerType!=='touch') return;
    if (e.type==='pointerdown') {
      const stage = e.target.closest('#graph-svg,#map-image-stage');
      if (!stage || (target && stage!==target)) return;
      target = stage;
      touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if (touches.size===1) return;
      if (touches.size===2) {
        pinching = true;
        target.dispatchEvent(new PointerEvent('pointercancel',{pointerId:touches.keys().next().value,bubbles:true}));
        measure();
      }
      target.setPointerCapture(e.pointerId);
    } else if (!touches.has(e.pointerId)) return;
    else if (e.type==='pointermove') {
      touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if (touches.size===2) measure();
    } else touches.delete(e.pointerId);
    if (pinching) { e.preventDefault(); e.stopImmediatePropagation(); }
    if (!touches.size) { target=null;pinching=false;distance=0; }
  }
  for (const type of ['pointerdown','pointermove','pointerup','pointercancel'])
    document.addEventListener(type,gesture,{capture:true,passive:false});
  window.addEventListener('blur',()=>{touches.clear();target=null;pinching=false;distance=0;});
  document.addEventListener('DOMContentLoaded', () => {
    $('.brand').insertAdjacentHTML('afterbegin','<button id="phone-menu" aria-label="目录" aria-expanded="false">'+N.icon('sidebar')+'</button>');
    const nav=$('#navigation');
    document.body.append(nav);
    // Keep a full touch target for each stop. On the narrowest screens the
    // last three tools share a menu, with the active one reflected in the tab.
    const compact=matchMedia('(max-width:383px)');
    const extra=document.createElement('button');
    extra.className='nav-item phone-extra';
    extra.setAttribute('aria-haspopup','menu');
    function updateNav(){
      const pages=Array.from(nav.querySelectorAll('[data-view]'));
      if(!pages.length)return;
      const more=compact.matches&&pages.length>6;
      for(const [i,page] of pages.entries())page.hidden=more&&i>=5;
      if(!more){extra.remove();return;}
      const selected=pages.slice(5).find(item=>item.classList.contains('active'));
      extra.innerHTML=selected?selected.innerHTML:N.icon('more')+'<span>更多</span>';
      extra.classList.toggle('active',!!selected);
      extra.setAttribute('aria-current',selected?'page':'false');
      extra.setAttribute('aria-label',selected?selected.textContent+' · '+'更多':'更多');
      if(extra.parentElement!==nav)nav.append(extra);
    }
    extra.onclick=e=>UI.context(e,Array.from(nav.querySelectorAll('[data-view][hidden]'),item=>({
      label:item.textContent,icon:item.querySelector('svg')?.dataset.icon,run:()=>App.browse(item.dataset.view)
    })));
    new MutationObserver(updateNav).observe(nav,{attributeFilter:['data-active'],childList:true});
    compact.addEventListener('change',updateNav);
    updateNav();
    $('.sidebar').insertAdjacentHTML('beforebegin','<div id="phone-shade"></div>');
    $('#phone-menu').onclick = () => drawer(true);
    $('#phone-shade').onclick = () => drawer(false);
    $('.sidebar-bottom').prepend($('#workspace-tools'));
    $('.section-caption').insertAdjacentHTML('beforeend','<button class="icon-button" id="drawer-close" aria-label="收起">'+N.icon('close')+'</button>');
    $('#drawer-close').onclick = () => drawer(false);
    drawer(false);
    $('.sidebar').addEventListener('click',e=>{
      if (e.target.closest('[data-action="tree-toggle"],[data-branch]')) return;
      if (e.target.closest('button,[data-chapter]')) drawer(false);
    });
    $('.statusbar').insertAdjacentHTML('beforeend','<div id="phone-edit">'+
      '<button class="icon-button" aria-label="撤销">'+N.icon('undo')+'</button>'+
      '<button class="icon-button" aria-label="重做">'+N.icon('redo')+'</button></div>');
    $('#phone-edit').onpointerdown=e=>e.preventDefault();
    $('#phone-edit').firstElementChild.onclick=()=>Writer.view && Writer.undo();
    $('#phone-edit').lastElementChild.onclick=()=>Writer.view && Writer.redo();
    $('#work-title').setAttribute('enterkeyhint','done');
    $('#work-title').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)e.target.blur()};
    const syncTheme=()=>{if(!QuinternionAndroid.surface)QuinternionAndroid.theme(document.documentElement.dataset.theme==='dark');};
    new MutationObserver(syncTheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
    syncTheme();
    let edge;
    document.addEventListener('touchstart',e=>{
      const p=e.touches[0];
      edge = e.touches.length===1 && !$('.modal') && !Controls.open && !e.target.closest('.map-wrap,.canvas-wrap,input,textarea')
        ? {x:p.clientX,y:p.clientY,open:document.body.classList.contains('book-open')} : null;
    },{passive:true});
    document.addEventListener('touchend',e=>{
      if (!edge) return;
      const p=e.changedTouches[0], dx=p.clientX-edge.x;
      if (Math.abs(p.clientY-edge.y)<42 && Math.abs(dx)>67) {
        if (edge.open && dx<0) drawer(false);
        else if (!edge.open && edge.x<42 && dx>0 && $('#opening').hidden) drawer(true);
      }
      edge=null;
    },{passive:true});
    let height=innerHeight, width=innerWidth;
    window.addEventListener('resize',()=>{
      if (Math.abs(width-innerWidth)>1) { width=innerWidth; height=innerHeight; }
      height=Math.max(height,innerHeight);
      const active=height-innerHeight>115;
      if(!active || !document.body.classList.contains('ime'))
        document.body.classList.toggle('writing-ime',active && document.activeElement?.matches('#editor,#chapter-title,#find-text'));
      document.body.classList.toggle('ime',active);
      requestAnimationFrame(()=>{
        Writer.resize();
        const focused=document.activeElement;
        if (focused?.id==='editor') Writer.view?.dispatch({scrollIntoView:true});
        else if (focused?.matches('input,textarea')) focused.scrollIntoView({block:'nearest'});
      });
    });
  });
})();
