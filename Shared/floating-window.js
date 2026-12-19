// Manual bounds belong to the device, never to a book or a chat. Keep the
// user's preferred rectangle when a virtual keyboard temporarily reduces it.
const storageKey='quinternion-agent.bounds.v1';
const inset=8;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

export function fitWindow(preferred,width,height,viewportWidth,viewportHeight){
  width=clamp(width,1,Math.max(1,viewportWidth-2*inset));
  height=clamp(height,1,Math.max(1,viewportHeight-2*inset));
  return {
    x:clamp(preferred.x,inset,viewportWidth-inset-width),
    y:clamp(preferred.y,inset,viewportHeight-inset-height),
    width,height
  };
}

export function resizeWindow(rect,edge,dx,dy,w,h){
  const minWidth=Math.min(310,w-2*inset),minHeight=Math.min(254,h-2*inset);
  let {x,y,width,height}=rect;
  const right=x+width,bottom=y+height;
  if(edge.includes('w')){x=clamp(x+dx,inset,right-minWidth);width=right-x;}
  if(edge.includes('e'))width=clamp(width+dx,minWidth,w-inset-x);
  if(edge.includes('n')){y=clamp(y+dy,inset,bottom-minHeight);height=bottom-y;}
  if(edge.includes('s'))height=clamp(height+dy,minHeight,h-inset-y);
  return fitWindow({x,y},width,height,w,h);
}

function restore(){
  try{
    const rect=JSON.parse(localStorage.getItem(storageKey));
    if(!rect||![rect.x,rect.y].every(Number.isFinite))return;
    if(rect.width==null&&rect.height==null)return {x:rect.x,y:rect.y};
    if([rect.width,rect.height].every(n=>Number.isFinite(n)&&n>0))
      return {x:rect.x,y:rect.y,width:Math.max(310,rect.width),height:Math.max(254,rect.height)};
  }catch{}
}
// Leave taps and keyboard activation alone. Commit only completed drags.
const launchKey='quinternion-agent.launch.v1';
export function floatingLauncher(node,signal){
  let saved,drag,frame=0,moved=false;
  try{
    const p=JSON.parse(localStorage.getItem(launchKey));
    if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y))saved=p;
  }catch{}
  function render(){
    frame=0;
    if(node.hidden||!saved)return;
    const r=fitWindow(saved,node.offsetWidth,node.offsetHeight,innerWidth,innerHeight);
    Object.assign(node.style,{left:Math.round(r.x)+'px',top:Math.round(r.y)+'px',right:'auto',bottom:'auto'});
  }
  function save(){
    try{
      if(saved)localStorage.setItem(launchKey,JSON.stringify(saved));
      else localStorage.removeItem(launchKey);
      window.UserSettings?.changed();
    }catch{}
  }
  function end(e){
    if(!drag||e?.pointerId!=null&&e.pointerId!==drag.id)return;
    const id=drag.id;drag=null;
    if(node.hasPointerCapture(id))node.releasePointerCapture(id);
    node.classList.remove('moving');
    if(moved){
      cancelAnimationFrame(frame);render();
      const pos=node.getBoundingClientRect();
      saved={x:pos.left,y:pos.top};save();
    }
  }
  node.addEventListener('pointerdown',e=>{
    if(drag||!e.isPrimary||e.button!==0)return;
    const b=node.getBoundingClientRect();
    drag={x:e.clientX,y:e.clientY,left:b.left,top:b.top,id:e.pointerId};
    moved=false;node.setPointerCapture(e.pointerId);
  },{signal});
  node.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!moved&&dx*dx+dy*dy<25)return;
    moved=true;node.classList.add('moving');
    saved={x:drag.left+dx,y:drag.top+dy};
    if(!frame)frame=requestAnimationFrame(render);
  },{signal});
  node.addEventListener('click',e=>{
    if(!moved||!e.detail)return;
    moved=false;e.preventDefault();e.stopImmediatePropagation();
  },{capture:true,signal});
  node.addEventListener('dragstart',e=>e.preventDefault(),{signal});
  for(const name of ['pointerup','pointercancel','lostpointercapture'])node.addEventListener(name,end,{signal});
  node.addEventListener('keydown',e=>{
    const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(!d&&e.key!=='Home')return;
    e.preventDefault();e.stopPropagation();
    if(!d){
      saved=null;
      for(const k of ['left','top','bottom','right'])node.style.removeProperty(k);
    }else{
      const rect=node.getBoundingClientRect();
      saved=fitWindow({x:rect.left+16*d[0],y:rect.top+16*d[1]},rect.width,rect.height,innerWidth,innerHeight);
      render();
    }
    save();
  },{signal});
  window.addEventListener('resize',()=>{end();render();},{signal});
  window.addEventListener('blur',end,{signal});
  signal.addEventListener('abort',()=>cancelAnimationFrame(frame),{once:true});
  render();
  return {render};
}
export function floatingWindow(root,header,signal){
  let preferred=restore(),gesture,frame=0,pending;
  function render(){
    if(root.hidden||!preferred)return;
    const manual=preferred.width!=null;
    const r=fitWindow(preferred,manual?preferred.width:root.offsetWidth,manual?preferred.height:root.offsetHeight,innerWidth,innerHeight);
    Object.assign(root.style,{left:r.x+'px',top:r.y+'px',bottom:'auto',right:'auto'});
    if(manual){
      root.classList.add('agent-sized');
      root.style.width=r.width+'px';root.style.height=r.height+'px';
    }
  }
  function save(){
    try{
      if(!preferred)localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey,JSON.stringify(preferred));
      window.UserSettings?.changed();
    }catch{}
  }
  function reset(){
    if(gesture)return;
    preferred=null;save();
    root.classList.remove('agent-sized');
    for(const key of ['width','height','left','top','bottom','right'])root.style.removeProperty(key);
  }
  function flush(){
    frame=0;
    if(!gesture||!pending)return;
    const {rect,edge}=gesture,dx=pending.x-gesture.x,dy=pending.y-gesture.y;
    pending=null;
    if(edge)preferred=resizeWindow(rect,edge,dx,dy,innerWidth,innerHeight);
    else{
      const next=fitWindow({x:rect.x+dx,y:rect.y+dy},rect.width,rect.height,innerWidth,innerHeight);
      preferred={...preferred,x:next.x,y:next.y};
    }
    render();
  }
  function end(e){
    if(!gesture||e&&gesture.id!==e.pointerId)return;
    cancelAnimationFrame(frame);flush();
    const {target,id}=gesture;gesture=null;
    if(target.hasPointerCapture(id))target.releasePointerCapture(id);
    root.classList.remove('agent-dragging');save();
  }
  function start(e){
    if(gesture||e.button!==0||!e.isPrimary||e.target.closest('button,textarea,input,select'))return;
    e.preventDefault();
    UI.stopSurface(root);
    Controls.close();
    const target=e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const r=root.getBoundingClientRect();
    gesture={target,id:e.pointerId,x:e.clientX,y:e.clientY,edge:target.dataset.edge,
      rect:{x:r.left,y:r.top,width:r.width,height:r.height}};
    root.classList.add('agent-dragging');
  }
  function move(e){
    if(!gesture||gesture.id!==e.pointerId)return;
    pending={x:e.clientX,y:e.clientY};
    if(!frame)frame=requestAnimationFrame(flush);
  }
  const handles=[header];
  for(const edge of ['n','s','e','w','ne','se','nw','sw']){
    const handle=document.createElement('span');
    handle.className='agent-resize';handle.dataset.edge=edge;
    handle.style.cursor=edge+'-resize';
    if(edge==='se'){
      handle.tabIndex=0;handle.setAttribute('role','button');
      handle.title='调整大小';handle.setAttribute('aria-label',handle.title);
      handle.addEventListener('keydown',e=>{
        if(e.key==='Home'){e.preventDefault();reset();return;}
        const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
        if(!d)return;
        e.preventDefault();e.stopPropagation();
        const rect=root.getBoundingClientRect();
        preferred=resizeWindow(rect,edge,16*d[0],16*d[1],innerWidth,innerHeight);render();save();
      },{signal});
    }else handle.setAttribute('aria-hidden','true');
    root.append(handle);handles.push(handle);
  }
  for(const h of handles){
    h.addEventListener('pointerdown',start,{signal});h.addEventListener('pointermove',move,{signal});
    for(const event of ['pointerup','pointercancel','lostpointercapture'])h.addEventListener(event,end,{signal});
    h.addEventListener('dblclick',e=>{if(!e.target.closest('button'))reset();},{signal});
  }
  const observer=new ResizeObserver(()=>{if(!gesture&&preferred&&!preferred.width)render();});
  observer.observe(root);
  window.addEventListener('resize',()=>{end();render();},{signal});
  signal.addEventListener('abort',()=>{end();observer.disconnect();cancelAnimationFrame(frame);},{once:true});
  return {render,end,reset};
}
