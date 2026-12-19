'use strict';
window.Graph=(()=>{
  const {esc,icon,uid,button,textButton,clamp}=N;
  const colors=['#fafafa','#e1e1e1','#cecece','#b5b5b5','#999999'];
  const shapes=['rect','circle','diamond','text'],labels={cursor:'选择',rect:'矩形',circle:'圆形',diamond:'菱形',text:'文字',link:'连线'};
  let board,svg,tool='cursor',selected=null,connection=null,drag=null,hover=null,cleanup=[],undo=[],redo=[],mounted=false,clipboard=null;
  let index=new GraphIndex(),frame=0,hovered=null;const markupCache=new WeakMap();
  const dense=()=>board&&(board.nodes.length>400||board.edges.length>800);
  const $=id=>document.getElementById(id),nodeBy=id=>{if(!board)return;index.ensure(board);return index.nodes.get(id);},edgeBy=id=>{if(!board)return;index.ensure(board);return index.edges.get(id);},center=n=>({x:n.x+n.w/2,y:n.y+n.h/2});
  function snapshot(){
    return {data:JSON.stringify({nodes:board.nodes,edges:board.edges}),remote:[]};
  }
  function checkpoint(){
    undo.push(snapshot());
    let size=undo.reduce((n,s)=>n+s.data.length,0);
    while(undo.length>60||(undo.length>2&&size>16000000))size-=undo.shift().data.length;
    redo=[];
  }
  function history(back){
    finishLabel();cancelGesture();
    const src=back?undo:redo,dst=back?redo:undo;
    if(!src.length)return;
    dst.push(snapshot());
    const entry=src.pop(),next=JSON.parse(entry.data);
    // Replay only remote fields so undo cannot erase another person's edits.
    for(const delta of entry.remote){
      for(const kind of ['nodes','edges']){
        const rows=new Map(next[kind].map(n=>[n.id,n]));
        for(const change of delta[kind]){
          if(change.remove)rows.delete(change.id);
          else if(change.add)rows.set(change.id,{...change.add});
          else if(rows.has(change.id))Object.assign(rows.get(change.id),change.fields);
        }
        next[kind]=[...rows.values()];
      }
    }
    const ids=new Set(next.nodes.map(n=>n.id));
    next.edges=next.edges.filter(e=>ids.has(e.from)&&ids.has(e.to));
    Object.assign(board,next);selected=null;App.changed('boards');draw();inspector();
  }
  function reconcile(target,incoming){
    const delta={nodes:[],edges:[]};
    for(const kind of ['nodes','edges']){
      const previous=new Map(target[kind].map(item=>[item.id,item]));
      target[kind]=incoming[kind].map(row=>{
        const old=previous.get(row.id);
        if(!old){delta[kind].push({id:row.id,add:{...row}});return row;}
        previous.delete(row.id);
        const fields={};
        for(const key of new Set([...Object.keys(old),...Object.keys(row)])){
          if(old[key]===row[key])continue;
          fields[key]=row[key];
          if(row[key]===undefined)delete old[key];else old[key]=row[key];
        }
        if(Object.keys(fields).length)delta[kind].push({id:row.id,fields});
        return old;
      });
      for(const id of previous.keys())delta[kind].push({id,remove:true});
    }
    for(const key of Object.keys(incoming))if(!['nodes','edges','view'].includes(key))target[key]=incoming[key];
    if(target!==board||(!delta.nodes.length&&!delta.edges.length))return;
    const weight=JSON.stringify(delta).length;
    for(const stack of [undo,redo]){
      for(const entry of stack){
        entry.remote.push(delta);
        entry.remoteSize=(entry.remoteSize||0)+weight;
      }
      while(stack.length&&(stack[0].remote.length>96||stack[0].remoteSize>4000000))stack.shift();
    }
  }
  function receive(){
    if(!mounted)return;
    if(!board||board.id!==App.ui.board||!App.state.boards.includes(board)){App.renderPane('graph');return;}
    const select=$('board-select');
    if(select){
      const options=App.state.boards.map(item=>new Option(item.name||'未命名',item.id,false,item===board));
      select.replaceChildren(...options);
    }
    index.ensure(board);
    const object=selected?.type==='node'?nodeBy(selected.id):edgeBy(selected?.id);
    if(selected&&!object){selected=null;finishLabel();inspector();}
    else if(object){
      App.syncInput($('graph-text'),object.text);
      App.syncInput($('graph-label-input'),object.text);
      $('graph-inspector')?.querySelectorAll('[data-color-pick]').forEach(el=>el.classList.toggle('selected',el.dataset.colorPick===object.color));
      const arrow=$('graph-inspector')?.querySelector('[data-action="graph-arrow"]');
      arrow?.classList.toggle('active',!!object.arrow);
    }
    if(connection&&!nodeBy(connection.from))cancelGesture();
    draw();
  }
  function locate(id){
    if(!svg||!board)return;
    const n=nodeBy(id),edge=edgeBy(id);
    if(!n&&!edge)return;
    const point=n?center(n):route(edge)?.mid;
    if(!point)return;
    const v=board.view;
    v.x=svg.clientWidth/2-point.x*v.k;v.y=svg.clientHeight/2-point.y*v.k;
    select(id,n?'node':'edge');saveViewport();
  }
  function peers(){
    if(!svg||!board)return;
    Presence.place(svg.parentElement,Presence.peers.filter(m=>m.editing.kind==='boards'&&m.editing.id===board.id),m=>{
      const id=CSS.escape(m.editing.part);
      return svg.querySelector('[data-node="'+id+'"] .node-shape,[data-edge="'+id+'"] .edge-label');
    });
  }
  function saveViewport(){
    const views=App.state.prefs.boardViews||={};
    views[board.id]={...board.view};
    if(Object.keys(views).length>App.state.boards.length){
      const live=new Set(App.state.boards.map(item=>item.id));
      for(const id of Object.keys(views))if(!live.has(id))delete views[id];
    }
    App.changed('prefs');
  }
  function render(){const previous=board;mounted=true;board=App.state.boards.find(b=>b.id===App.ui.board)||App.state.boards[0];if(board){App.ui.board=board.id;
      const saved=App.state.prefs.boardViews?.[board.id];
      if(saved&&[saved.x,saved.y,saved.k].every(Number.isFinite)&&saved.k>0)board.view={...saved};
      board.view||={x:70,y:80,k:1};}selected=null;connection=null;if(board!==previous){undo=[];redo=[];}tool='cursor';hover=null;
    App.tools(button('删除','board-delete','trash')+textButton('添加','board-add','plus'),'<div class="board-bar"><select id="board-select" aria-label="画布">'+App.state.boards.map(b=>'<option value="'+b.id+'" '+(b.id===board?.id?'selected':'')+'>'+esc(b.name||'未命名')+'</option>').join('')+'</select>'+button('命名','board-name','pen')+'</div>');
    App.view().innerHTML=board?'<div class="canvas-wrap"><canvas id="graph-canvas" class="graph-canvas" aria-hidden="true" hidden></canvas><svg id="graph-svg" class="graph-svg" tabindex="0" aria-label="画布"><defs><pattern id="grid-dots" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".8" fill="#969696" opacity=".24"/></pattern><marker id="edge-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="m2 2 6 3-6 3" fill="none" stroke="context-stroke" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker></defs><rect id="graph-background" width="100%" height="100%" fill="url(#grid-dots)"/><g id="graph-world"><g id="graph-edges"></g><g id="graph-nodes"></g><g id="graph-preview" aria-hidden="true"></g></g></svg><div id="graph-inspector"></div><div class="canvas-tools">'+['cursor',...shapes,'link'].map(id=>'<button class="icon-button '+(tool===id?'active':'')+'" data-graph-tool="'+id+'" data-tip="'+labels[id]+'" aria-label="'+labels[id]+'" aria-pressed="'+(tool===id)+'">'+icon(id)+'</button>').join('')+'<i class="divider"></i>'+button('撤销','graph-undo','undo')+button('重做','graph-redo','redo')+'</div><div class="zoom-tools">'+button('缩小','graph-minus','minus')+'<output id="graph-zoom">100%</output>'+button('放大','graph-plus','plus')+button('复位','graph-fit','focus')+'</div></div>':'<div class="empty">'+icon('graph')+'</div>';
    $('board-select').onchange=e=>{App.ui.board=e.target.value;App.render();App.remember();};if(!board)return;svg=$('graph-svg');index=new GraphIndex();hovered=null;draw();const observer=new ResizeObserver(draw);observer.observe(svg);cleanup.push(()=>observer.disconnect());
    svg.addEventListener('pointerdown',pointerDown);svg.addEventListener('pointermove',pointerMove);svg.addEventListener('pointerup',pointerUp);svg.addEventListener('pointercancel',()=>{cancelGesture();draw();});svg.addEventListener('lostpointercapture',()=>{if(drag){cancelGesture();draw();}});svg.addEventListener('pointerleave',()=>{if(!drag&&!connection){hover=null;preview();}});svg.addEventListener('dblclick',doubleClick);svg.addEventListener('wheel',wheel,{passive:false});svg.addEventListener('contextmenu',context);
    const key=e=>{if(!mounted||App.ui.view!=='graph'||document.querySelector('.modal')||UI.menuOpen||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;const mod=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();removeSelected();}else if(mod&&k==='z'){e.preventDefault();history(!e.shiftKey);}else if(mod&&k==='y'){e.preventDefault();history(false);}else if(mod&&k==='c'){e.preventDefault();copy();}else if(mod&&k==='v'){e.preventDefault();paste();}else if(!mod&&['v','r','o','d','t','l'].includes(k)){e.preventDefault();setTool(({v:'cursor',r:'rect',o:'circle',d:'diamond',t:'text',l:'link'})[k]);}};document.addEventListener('keydown',key);cleanup.push(()=>document.removeEventListener('keydown',key));
    App.view().querySelectorAll('[data-graph-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.graphTool));
  }
  function world(e){const r=svg.getBoundingClientRect();return {x:(e.clientX-r.left-board.view.x)/board.view.k,y:(e.clientY-r.top-board.view.y)/board.view.k};}
  function select(id,type){selected=id?{id,type}:null;draw();inspector();}
  function setTool(t){finishLabel();cancelGesture();tool=t;hover=null;App.view().querySelectorAll('[data-graph-tool]').forEach(b=>{b.classList.toggle('active',b.dataset.graphTool===t);b.setAttribute('aria-pressed',String(b.dataset.graphTool===t));});if(svg)svg.style.cursor=t==='cursor'?'default':'crosshair';draw();}
  function portAt(n,side){return [{x:n.x+n.w/2,y:n.y},{x:n.x+n.w,y:n.y+n.h/2},{x:n.x+n.w/2,y:n.y+n.h},{x:n.x,y:n.y+n.h/2}][side];}
  function anchor(n,p){const c=center(n),dx=p.x-c.x,dy=p.y-c.y;let t;if(n.shape==='circle')t=1/Math.sqrt((dx/(n.w/2))**2+(dy/(n.h/2))**2);else if(n.shape==='diamond')t=1/(Math.abs(dx)/(n.w/2)+Math.abs(dy)/(n.h/2));else t=Math.min(n.w/2/(Math.abs(dx)||.001),n.h/2/(Math.abs(dy)||.001));if(!Number.isFinite(t))t=0;return {x:c.x+dx*t,y:c.y+dy*t};}
  function quadratic(a,c,b,t){return {x:(1-t)**2*a.x+2*(1-t)*t*c.x+t*t*b.x,y:(1-t)**2*a.y+2*(1-t)*t*c.y+t*t*b.y};}
  function route(e){index.ensure(board);const cached=index.routes.get(e.id);if(cached)return cached;const a=nodeBy(e.from),b=nodeBy(e.to);if(!a||!b)return null;const ac=center(a),bc=center(b),dx=bc.x-ac.x,dy=bc.y-ac.y,len=Math.hypot(dx,dy)||1,nx=-dy/len,ny=dx/len;
    const siblings=index.pairs.get(index.pair(e))||[e],i=siblings.findIndex(x=>x.id===e.id),sign=e.from<e.to?1:-1;
    let bend=Number.isFinite(e.bend)?e.bend:(siblings.length>1?((i-(siblings.length-1)/2)*70||24)*sign:Math.min(70,Math.max(36,len*.12)));
    let c={x:(ac.x+bc.x)/2+nx*bend,y:(ac.y+bc.y)/2+ny*bend};
    // Detour around intervening nodes unless the author has set the curvature.
    if(!Number.isFinite(e.bend)&&board.nodes.length<=400){for(let attempt=0;attempt<4;attempt++){const blocked=[.25,.4,.5,.6,.75].some(t=>{const p=quadratic(ac,c,bc,t);return index.nearby(p,12).some(n=>n!==a&&n!==b)});if(!blocked)break;bend+=(bend<0?-1:1)*60;c={x:(ac.x+bc.x)/2+nx*bend,y:(ac.y+bc.y)/2+ny*bend};}}
    const start=Number.isInteger(e.fromPort)?portAt(a,e.fromPort):anchor(a,c),end=Number.isInteger(e.toPort)?portAt(b,e.toPort):anchor(b,c);const result={start,end,c,mid:quadratic(start,c,end,.5),normal:{x:nx,y:ny},bend,path:'M'+start.x+' '+start.y+'Q'+c.x+' '+c.y+' '+end.x+' '+end.y};index.routes.set(e.id,result);return result;
  }
  function textLines(text,width){const max=Math.max(2,Math.floor((width-24)/13)),lines=[];for(const paragraph of String(text||'').slice(0,2048).split('\n')){let str='',n=0;for(const ch of paragraph){const step=/[\u0000-\u00ff]/.test(ch)?.55:1;if(n+step>max){lines.push(str);str='';n=0;}str+=ch;n+=step;}lines.push(str);}return lines;}
  function shapeMarkup(n,ghost=false){const cls=ghost?'ghost-shape':'node-shape';if(n.shape==='circle')return '<ellipse class="'+cls+'" cx="'+n.w/2+'" cy="'+n.h/2+'" rx="'+n.w/2+'" ry="'+n.h/2+'"/>';if(n.shape==='diamond')return '<polygon class="'+cls+'" points="'+n.w/2+',0 '+n.w+','+n.h/2+' '+n.w/2+','+n.h+' 0,'+n.h/2+'"/>';return '<rect class="'+cls+'" width="'+n.w+'" height="'+n.h+'" rx="'+(n.shape==='text'?3:9)+'" '+(n.shape==='text'?'fill="transparent"':'')+'/>';}
  // A background layout has no canvas dimensions yet. Fit once on the next
  // visible frame, then leave later manual pan and zoom choices alone.
  const pendingFits=new WeakSet();
  function fitAfterLayout(target,reverse){
    if(reverse&&pendingFits.delete(target))return;
    pendingFits.add(target);
  }
  function draw(){
    if(!frame)frame=requestAnimationFrame(()=>{
      if(svg&&board&&pendingFits.has(board)&&svg.clientWidth>100&&svg.clientHeight>140){
        pendingFits.delete(board);
        fit();
      }
      frame=0;
      paint();
    });
  }
  function sync(host,items){let cache=markupCache.get(host);if(!cache){cache=new Map();markupCache.set(host,cache);}const keep=new Set();for(const [id,html] of items){keep.add(id);const old=cache.get(id);if(old?.html===html)continue;const wrapper=document.createElementNS('http://www.w3.org/2000/svg','svg');wrapper.innerHTML=html;const el=wrapper.firstElementChild;if(old?.el.isConnected)old.el.replaceWith(el);else host.append(el);cache.set(id,{el,html});}for(const [id,old] of cache)if(!keep.has(id)){old.el.remove();cache.delete(id);}}
  function hit(e){const node=e.target.closest('[data-node]')?.dataset.node,edge=e.target.closest('[data-edge]')?.dataset.edge;if(node)return{id:node,type:'node'};if(edge)return{id:edge,type:'edge'};if(dense()){index.ensure(board);return GraphCanvas.hit(world(e),index,route,board.view.k);}return null;}
  function paint(){if(!svg||!board)return;index.ensure(board);const {x,y,k}=board.view;$('graph-world').setAttribute('transform','translate('+x+' '+y+') scale('+k+')');$('grid-dots').setAttribute('patternTransform','translate('+x+' '+y+') scale('+k+')');$('graph-zoom').textContent=Math.round(k*100)+'%';
    const focus=selected?.type==='node'?selected.id:null,related=new Set(focus?[focus]:[]);if(focus)for(const e of index.adj.get(focus)||[]){if(e.from===focus)related.add(e.to);if(e.to===focus)related.add(e.from);}
    const canvas=$('graph-canvas'),large=dense();canvas.hidden=!large;$('graph-background').setAttribute('fill',large?'none':'url(#grid-dots)');
    if(large)GraphCanvas.draw(canvas,svg,board,index,route,selected,focus,related,textLines);
    const edges=large?(selected?.type==='edge'?[edgeBy(selected.id)].filter(Boolean):[]):board.edges;
    const nodes=large?[...new Set([selected?.type==='node'?selected.id:null,hovered,connection?.from,connection?.target,...Presence.peers.filter(m=>m.editing.id===board.id).map(m=>m.editing.part)])].map(nodeBy).filter(Boolean):board.nodes;
    sync($('graph-edges'),edges.map(e=>{
      const r=route(e);
      if(!r)return [e.id,'<g></g>'];
      const active=selected?.id===e.id,linked=e.from===focus||e.to===focus;
      const dx=Math.abs(r.start.x-r.end.x),dy=Math.abs(r.start.y-r.end.y);
      const vertical=dy>dx;
      const wrap=vertical?190:Math.min(190,Math.max(46,dx-18));
      const limit=vertical?clamp(Math.floor((dy-27)/16),1,4):4;
      const parts=e.text?textLines(e.text,wrap):[],lines=parts.slice(0,limit);
      if(parts.length>limit)lines[limit-1]=Array.from(lines[limit-1]).slice(0,-1).join('')+'…';
      const width=Math.min(194,Math.max(32,...lines.map(s=>Array.from(s).reduce((n,ch)=>n+(ch.charCodeAt(0)<256?6:11),0)+18)));
      const height=lines.length*16+8;
      // A label should not consume the arrow or sit behind a node on short edges.
      let lx=r.mid.x,ly=r.mid.y;
      const first=nodeBy(e.from),second=nodeBy(e.to);
      if(vertical && dy<height+18)lx=Math.max(first.x+first.w,second.x+second.w)+width/2+8;
      if(!vertical && dx<width+18)ly=Math.min(first.y,second.y)-height/2-8;
      return [e.id,'<g class="graph-edge '+(active?'selected ':'')+(linked?'related ':'')+(focus&&!linked?'muted':'')+'" data-edge="'+e.id+'"><path class="edge-hit" d="'+r.path+'"/><path class="edge-line" d="'+r.path+'" '+(e.arrow?'marker-end="url(#edge-arrow)"':'')+'/>'+(lines.length?'<g class="edge-label" transform="translate('+lx+' '+ly+')"><title>'+esc(e.text.slice(0,1024))+'</title><rect x="'+-width/2+'" y="'+-height/2+'" width="'+width+'" height="'+height+'" rx="5"/><text text-anchor="middle">'+lines.map((s,i)=>'<tspan x="0" y="'+(-(lines.length-1)*8+4+i*16)+'">'+esc(s)+'</tspan>').join('')+'</text></g>':'')+(active?'<circle class="edge-bend" data-bend="'+e.id+'" cx="'+r.mid.x+'" cy="'+(r.mid.y+height/2+10)+'" r="5" aria-label="弯曲"/>':'')+'</g>'];}));
    sync($('graph-nodes'),nodes.map(n=>{const is=selected?.id===n.id,lines=textLines(n.text,n.shape==='diamond'?n.w*.7:n.w).slice(0,Math.max(1,Math.floor((n.h-16)/20))),ty=n.h/2-(lines.length-1)*10+5;
      return [n.id,'<g class="graph-node '+(is||connection?.from===n.id?'selected ':'')+(connection?.target===n.id?'snap-target ':'')+(focus&&!related.has(n.id)?'muted ':'')+(n.shape==='text'?'text-node':'')+'" data-node="'+n.id+'" data-color="'+esc(n.color)+'" transform="translate('+n.x+' '+n.y+')" fill="'+esc(n.color||colors[0])+'" stroke="#bdbdbd" stroke-width="1">'+shapeMarkup(n)+'<text stroke="none" text-anchor="middle">'+lines.map((s,i)=>'<tspan x="'+n.w/2+'" y="'+(ty+i*20)+'">'+esc(s)+'</tspan>').join('')+'</text>'+[0,1,2,3].map(side=>{const p=portAt(n,side);return '<circle class="graph-port" data-port="'+n.id+'" data-side="'+side+'" cx="'+(p.x-n.x)+'" cy="'+(p.y-n.y)+'" r="5"/>';}).join('')+(is?'<rect class="graph-resize" data-resize="'+n.id+'" x="'+(n.w-4)+'" y="'+(n.h-4)+'" width="8" height="8" rx="2"/>':'')+'</g>'];}));
    svg.classList.toggle('connecting',!!connection);svg.classList.toggle('placing',shapes.includes(tool));svg.classList.toggle('dragging',!!drag&&['node','pan','resize','bend'].includes(drag.kind));
    for(const [action,list] of [['graph-undo',undo],['graph-redo',redo]]){const b=document.querySelector('[data-action="'+action+'"]');if(b)b.disabled=!list.length;}preview();peers();
  }
  function draftShape(p,start){const shape=tool;let w=shape==='circle'?120:180,h=shape==='circle'?120:shape==='diamond'?130:shape==='text'?60:84,x=p.x-w/2,y=p.y-h/2;if(start&&Math.hypot(p.x-start.x,p.y-start.y)>8/board.view.k){w=Math.max(50,Math.abs(p.x-start.x));h=Math.max(40,Math.abs(p.y-start.y));x=Math.min(start.x,p.x);y=Math.min(start.y,p.y);}return {shape,x,y,w,h,text:'',color:colors[0]};}
  function preview(){const host=$('graph-preview');if(!host)return;let html='';if(connection){const n=nodeBy(connection.from),target=nodeBy(connection.target),p=target?center(target):connection.point;if(n&&p){const a=Number.isInteger(connection.port)?portAt(n,connection.port):anchor(n,p),b=target?anchor(target,center(n)):p,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1,c={x:(a.x+b.x)/2-dy/len*42,y:(a.y+b.y)/2+dx/len*42};html='<path class="connection-preview '+(target?'snapped':'')+'" d="M'+a.x+' '+a.y+'Q'+c.x+' '+c.y+' '+b.x+' '+b.y+'"/><circle class="connection-end" cx="'+b.x+'" cy="'+b.y+'" r="'+(target?6:4)+'"/>';}}else if(shapes.includes(tool)&&hover){const n=draftShape(hover,drag?.kind==='create'?drag.start:null);html='<g class="shape-preview" transform="translate('+n.x+' '+n.y+')">'+shapeMarkup(n,true)+'</g><path class="placement-cross" d="M'+(hover.x-5)+' '+hover.y+'h10M'+hover.x+' '+(hover.y-5)+'v10"/>';}host.innerHTML=html;}
  function nodeAt(p,except){const pad=12/board.view.k;index.ensure(board);return index.nearby(p,pad).find(n=>n.id!==except);}
  function updateConnection(p){if(!connection)return;connection.point=p;const before=connection.target;connection.target=nodeAt(p,connection.from)?.id||null;if(dense()&&before!==connection.target)draw();svg.querySelectorAll('[data-node]').forEach(el=>el.classList.toggle('snap-target',el.dataset.node===connection.target));preview();}
  function startConnection(id,port,p){connection={from:id,port,point:p||center(nodeBy(id)),target:null};selected={id,type:'node'};draw();preview();inspector();}
  function finishConnection(target,toPort){if(!connection||!target||target===connection.from)return false;checkpoint();const edge={id:uid(),from:connection.from,to:target,text:'',arrow:false};if(Number.isInteger(connection.port))edge.fromPort=connection.port;if(Number.isInteger(toPort))edge.toPort=toPort;board.edges.push(edge);connection=null;drag=null;setTool('cursor');select(edge.id,'edge');App.changed('boards');$('graph-text')?.focus();return true;}
  function pointerDown(e){if(e.button!==0&&e.button!==1)return;e.preventDefault();UI.closeMenu();finishLabel();svg.focus({preventScroll:true});const p=world(e),picked=hit(e),node=picked?.type==='node'?picked.id:null,edge=picked?.type==='edge'?picked.id:null,resize=e.target.closest('[data-resize]')?.dataset.resize,port=e.target.closest('[data-port]'),bend=e.target.closest('[data-bend]')?.dataset.bend;hover=p;
    if(e.button===1||e.altKey){drag={kind:'pan',x:e.clientX,y:e.clientY,ox:board.view.x,oy:board.view.y};svg.setPointerCapture(e.pointerId);draw();return;}
    if(connection||tool==='link'||port){const target=port?.dataset.port||node;if(connection&&target!==connection.from&&target){finishConnection(target,port?+port.dataset.side:undefined);return;}if(!target)return;if(!connection)startConnection(target,port?+port.dataset.side:undefined,p);drag={kind:'link',start:p,moved:false};svg.setPointerCapture(e.pointerId);return;}
    if(bend){const r=route(edgeBy(bend));checkpoint();drag={kind:'bend',id:bend,start:p,bend:r.bend,normal:r.normal};svg.setPointerCapture(e.pointerId);return;}
    if(resize){checkpoint();const n=nodeBy(resize);drag={kind:'resize',id:n.id,start:p,w:n.w,h:n.h};svg.setPointerCapture(e.pointerId);return;}
    if(shapes.includes(tool)){drag={kind:'create',start:p};svg.setPointerCapture(e.pointerId);preview();return;}
    if(node){select(node,'node');const n=nodeBy(node);drag={kind:'node',id:n.id,start:p,ox:n.x,oy:n.y,saved:false};svg.setPointerCapture(e.pointerId);return;}
    if(edge){select(edge,'edge');return;}select(null);drag={kind:'pan',x:e.clientX,y:e.clientY,ox:board.view.x,oy:board.view.y};svg.setPointerCapture(e.pointerId);
  }
  function pointerMove(e){const p=world(e);hover=p;if(connection){if(drag?.kind==='link'&&Math.hypot(p.x-drag.start.x,p.y-drag.start.y)>5/board.view.k)drag.moved=true;updateConnection(p);return;}if(!drag){if(dense()){const n=nodeAt(p)?.id||null;if(n!==hovered){hovered=n;draw();}}preview();return;}if(drag.kind==='create'){preview();return;}if(drag.id)Presence.note('boards',board.id,drag.id);if(drag.kind==='pan'){board.view.x=drag.ox+e.clientX-drag.x;board.view.y=drag.oy+e.clientY-drag.y;}else if(drag.kind==='node'){if(!drag.saved&&Math.hypot(p.x-drag.start.x,p.y-drag.start.y)<2/board.view.k)return;if(!drag.saved){checkpoint();drag.saved=true;}const n=nodeBy(drag.id);n.x=drag.ox+p.x-drag.start.x;n.y=drag.oy+p.y-drag.start.y;index.moveNode(n.id);}else if(drag.kind==='bend'){const edge=edgeBy(drag.id);edge.bend=clamp(drag.bend+2*((p.x-drag.start.x)*drag.normal.x+(p.y-drag.start.y)*drag.normal.y),-1000,1000);index.moveEdge(edge.id);}else if(drag.kind==='resize'){const n=nodeBy(drag.id);n.w=clamp(drag.w+p.x-drag.start.x,60,800);n.h=clamp(drag.h+p.y-drag.start.y,40,600);index.moveNode(n.id);}draw();}
  function pointerUp(e){if(!drag)return;const d=drag,p=world(e);drag=null;if(svg.hasPointerCapture(e.pointerId))svg.releasePointerCapture(e.pointerId);if(d.kind==='link'){if(d.moved){if(!finishConnection(nodeAt(p,connection?.from)?.id)){connection=null;draw();}}return;}if(d.kind==='create'){addShape(draftShape(p,d.start));return;}if(d.kind==='pan'){draw();saveViewport();return;}
    if(d.kind==='node'&&!d.saved){draw();return;}
    if(board.nodes.length<=400)index.routes.clear();draw();App.changed('boards');}
  function cancelGesture(){if(drag?.kind==='node'&&drag.saved){const n=nodeBy(drag.id);if(n){n.x=drag.ox;n.y=drag.oy;index.moveNode(n.id);}}drag=null;connection=null;preview();}
  function addShape(shape){checkpoint();const n={...shape,id:uid()};board.nodes.push(n);setTool('cursor');select(n.id,'node');App.changed('boards');requestAnimationFrame(()=>UI.reveal(svg?.querySelector('[data-node="'+n.id+'"] .node-shape')));editLabel(n.id);}
  function doubleClick(e){const picked=hit(e)||GraphCanvas.hit(world(e),index,route,board.view.k),n=picked?.type==='node'?picked.id:null,edge=picked?.type==='edge'?picked.id:null;if(n)editLabel(n);else if(edge){select(edge,'edge');$('graph-text')?.focus();}else if(tool==='cursor'){const p=world(e);setTool('rect');addShape(draftShape(p));}}
  function editLabel(id){finishLabel();const n=nodeBy(id);if(!n)return;select(id,'node');const {x,y,k}=board.view,input=document.createElement('textarea');input.className='graph-label-input';input.id='graph-label-input';input.setAttribute('aria-label','文字');input.placeholder='文字';input.value=n.text;Object.assign(input.style,{left:x+n.x*k+'px',top:y+n.y*k+'px',width:Math.max(90,n.w*k)+'px',height:Math.max(50,n.h*k)+'px'});svg.parentElement.append(input);let saved=false;input.oninput=()=>{if(!saved){checkpoint();saved=true;}n.text=input.value;Presence.note('boards',board.id,id);draw();App.changed('boards');if($('graph-text'))$('graph-text').value=n.text;};input.onblur=()=>input.remove();input.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'||(e.key==='Enter'&&(e.ctrlKey||e.metaKey))){input.blur();svg.focus();}};input.focus();input.select();}
  function finishLabel(){$('graph-label-input')?.remove();}
  function inspector(){const host=$('graph-inspector');if(!host)return;const obj=selected?.type==='node'?nodeBy(selected.id):edgeBy(selected?.id);if(!obj){UI.closeSurface(host.firstElementChild);return;}
    const fresh=!host.firstElementChild||host.firstElementChild.inert;
    UI.stopSurface(host.firstElementChild);
    const isNode=selected.type==='node';host.innerHTML='<aside class="graph-inspector"><textarea id="graph-text" placeholder="文字" aria-label="文字">'+esc(obj.text)+'</textarea>'+(isNode?'<div class="swatches">'+colors.map(c=>'<button class="swatch '+(obj.color===c?'selected':'')+'" style="background:'+c+'" data-color-pick="'+c+'" aria-label="颜色"></button>').join('')+'</div>':'')+'<div class="inspector-actions">'+(isNode?button('复制','graph-copy','copy')+button('连线','graph-connect','link'):button('箭头','graph-arrow','arrow','class="'+(obj.arrow?'active':'')+'"')+button('复位','graph-route','restore'))+button('删除','graph-delete','trash')+'</div></aside>';
    const marker=isNode?center(obj):route(obj)?.mid;
    if(marker){
      const {x,y,k}=board.view, panel=host.firstElementChild;
      panel.classList.toggle('dock-left',marker.x*k+x>svg.clientWidth/2);
      panel.classList.toggle('dock-low',svg.clientWidth<410&&marker.y*k+y<svg.clientHeight/2);
    }
    if(fresh)UI.openSurface(host.firstElementChild);
    $('graph-text').onfocus=checkpoint;$('graph-text').oninput=e=>{obj.text=e.target.value;Presence.note('boards',board.id,obj.id);draw();App.changed('boards');};host.querySelectorAll('[data-color-pick]').forEach(b=>b.onclick=()=>{checkpoint();obj.color=b.dataset.colorPick;App.changed('boards');draw();inspector();});
  }
  function removeSelected(){if(!selected)return;finishLabel();checkpoint();if(selected.type==='node'){board.nodes=board.nodes.filter(n=>n.id!==selected.id);board.edges=board.edges.filter(e=>e.from!==selected.id&&e.to!==selected.id);}else board.edges=board.edges.filter(e=>e.id!==selected.id);selected=null;connection=null;App.changed('boards');draw();inspector();}
  function copy(){const n=nodeBy(selected?.id);if(n){clipboard=structuredClone(n);App.toast('已复制');}}
  function paste(p){if(!clipboard)return;checkpoint();const n={...structuredClone(clipboard),id:uid(),x:p?p.x-clipboard.w/2:clipboard.x+28,y:p?p.y-clipboard.h/2:clipboard.y+28};board.nodes.push(n);clipboard=structuredClone(n);select(n.id,'node');App.changed('boards');}
  function duplicate(){const n=nodeBy(selected?.id);if(n){clipboard=structuredClone(n);paste();}}
  function toggleArrow(){const e=edgeBy(selected?.id);if(e){checkpoint();e.arrow=!e.arrow;App.changed('boards');draw();inspector();}}
  function resetRoute(){const e=edgeBy(selected?.id);if(e){checkpoint();delete e.bend;delete e.fromPort;delete e.toPort;index.moveEdge(e.id);App.changed('boards');draw();}}
  function connectSelected(){const id=selected?.type==='node'?selected.id:null;if(id){setTool('link');startConnection(id);svg.focus();}}
  function context(e){finishLabel();const p=world(e),picked=hit(e),node=picked?.type==='node'?picked.id:null,edge=picked?.type==='edge'?picked.id:null;if(node)select(node,'node');else if(edge)select(edge,'edge');else select(null);
    const items=node?[{label:'文字',icon:'text',run:()=>editLabel(node)},{label:'连线',icon:'link',run:connectSelected},{label:'复制',icon:'copy',key:'Ctrl C',run:copy},{label:'副本',icon:'plus',run:duplicate},null,{label:'删除',icon:'trash',key:'Del',danger:true,run:removeSelected}]:edge?[{label:'文字',icon:'text',run:()=>$('graph-text')?.focus()},{label:'箭头',icon:'arrow',run:toggleArrow},{label:'反向',icon:'undo',run:()=>{const x=edgeBy(edge);checkpoint();[x.from,x.to]=[x.to,x.from];[x.fromPort,x.toPort]=[x.toPort,x.fromPort];if(Number.isFinite(x.bend))x.bend=-x.bend;index.moveEdge(x.id);App.changed('boards');draw();}},{label:'复位',icon:'restore',run:resetRoute},null,{label:'删除',icon:'trash',key:'Del',danger:true,run:removeSelected}]:[...shapes.map(shape=>({label:labels[shape],icon:shape,run:()=>{setTool(shape);addShape(draftShape(p));}})),null,{label:'粘贴',icon:'copy',key:'Ctrl V',disabled:!clipboard,run:()=>paste(p)},{label:'撤销',icon:'undo',key:'Ctrl Z',disabled:!undo.length,run:()=>history(true)},{label:'复位',icon:'focus',run:fit}];UI.context(e,items);
  }
  function zoom(factor,px,py){if(!svg)return;finishLabel();const r=svg.getBoundingClientRect();px??=r.width/2;py??=r.height/2;const v=board.view,k=clamp(v.k*factor,.02,6);v.x=px-(px-v.x)*k/v.k;v.y=py-(py-v.y)*k/v.k;v.k=k;draw();saveViewport();}
  function wheel(e){e.preventDefault();const r=svg.getBoundingClientRect();zoom(Math.exp(-clamp(e.deltaY,-150,150)*.002),e.clientX-r.left,e.clientY-r.top);}
  function fit(){if(!board)return;if(!board.nodes.length)board.view={x:70,y:80,k:1};else{let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;for(const n of board.nodes){minX=Math.min(minX,n.x);minY=Math.min(minY,n.y);maxX=Math.max(maxX,n.x+n.w);maxY=Math.max(maxY,n.y+n.h);}const r=svg.getBoundingClientRect(),k=clamp(Math.min((r.width-100)/(maxX-minX),(r.height-140)/(maxY-minY)),.02,1.5);board.view={x:(r.width-(maxX-minX)*k)/2-minX*k,y:(r.height-(maxY-minY)*k)/2-minY*k,k};}saveViewport();finishLabel();draw();}
  function rename(){if(!board)return;App.modal('名称','<input class="modal-title-input" id="board-name" placeholder="名称" aria-label="名称" value="'+esc(board.name)+'">',textButton('完成','modal-close','check'));$('board-name').oninput=e=>{board.name=e.target.value;App.changed('boards');const opt=document.querySelector('#board-select option[value="'+board.id+'"]');if(opt)opt.textContent=board.name||'未命名';};}
  function escape(){finishLabel();setTool('cursor');selected=null;connection=null;draw();inspector();}
  function destroy(){cancelAnimationFrame(frame);frame=0;hovered=null;index=new GraphIndex();mounted=false;UI.closeMenu();cleanup.forEach(f=>f());cleanup=[];svg=null;drag=null;connection=null;hover=null;}
  function register(){Object.assign(App.actions,{'board-add':()=>{const b={id:uid(),name:'',nodes:[],edges:[],view:{x:70,y:80,k:1}};App.state.boards.push(b);App.ui.board=b.id;App.changed('boards');App.render();rename();},'board-name':rename,'board-delete':()=>{if(board)App.remove('boards',board.id);},'graph-plus':()=>zoom(1.2),'graph-minus':()=>zoom(1/1.2),'graph-fit':fit,'graph-delete':removeSelected,'graph-undo':()=>history(true),'graph-redo':()=>history(false),'graph-arrow':toggleArrow,'graph-copy':duplicate,'graph-connect':connectSelected,'graph-route':resetRoute});}
  window.addEventListener('DOMContentLoaded',register);
  return {render,destroy,escape,reconcile,receive,peers,locate,fitAfterLayout,redraw(){if(mounted)draw();},get busy(){return !!drag;}};
})();
