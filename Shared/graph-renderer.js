'use strict';
window.GraphIndex=(()=>{
  const intersects=(a,b)=>a.x<=b.x+b.w&&a.x+a.w>=b.x&&a.y<=b.y+b.h&&a.y+a.h>=b.y;
  class Space {
    constructor(){this.items=new Map();this.cells=new Map();this.large=new Set();}
    keys(r){const x0=Math.floor(r.x/400),y0=Math.floor(r.y/400),x1=Math.floor((r.x+r.w)/400),y1=Math.floor((r.y+r.h)/400);if((x1-x0+1)*(y1-y0+1)>2048)return null;const keys=[];for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)keys.push(x+','+y);return keys;}
    put(id,value,rect){this.remove(id);const keys=this.keys(rect);this.items.set(id,{value,rect,keys});if(!keys){this.large.add(id);return;}for(const key of keys){if(!this.cells.has(key))this.cells.set(key,new Set());this.cells.get(key).add(id);}}
    remove(id){const old=this.items.get(id);if(!old)return;if(old.keys)for(const key of old.keys){const bucket=this.cells.get(key);bucket.delete(id);if(!bucket.size)this.cells.delete(key);}this.large.delete(id);this.items.delete(id);}
    query(rect){const keys=this.keys(rect),ids=keys?new Set(this.large):new Set(this.items.keys());if(keys)for(const key of keys)for(const id of this.cells.get(key)||[])ids.add(id);const found=[];for(const id of ids){const item=this.items.get(id);if(intersects(item.rect,rect))found.push(item.value);}return found;}
  }
  return class {
    ensure(board){if(this.board===board&&this.nodesRef===board.nodes&&this.edgesRef===board.edges&&this.nodeCount===board.nodes.length&&this.edgeCount===board.edges.length)return;this.board=board;this.nodesRef=board.nodes;this.edgesRef=board.edges;this.nodeCount=board.nodes.length;this.edgeCount=board.edges.length;this.nodes=new Map();this.edges=new Map();this.order=new Map();this.pairs=new Map();this.adj=new Map();this.routes=new Map();this.nodeSpace=new Space();this.edgeSpace=new Space();
      board.nodes.forEach((n,i)=>{this.nodes.set(n.id,n);this.order.set(n.id,i);this.adj.set(n.id,[]);this.nodeSpace.put(n.id,n,n);});
      for(const e of board.edges){this.edges.set(e.id,e);const pair=this.pair(e);if(!this.pairs.has(pair))this.pairs.set(pair,[]);this.pairs.get(pair).push(e);this.adj.get(e.from)?.push(e);this.adj.get(e.to)?.push(e);}
      for(const e of board.edges)this.edgeSpace.put(e.id,e,this.bounds(e));
    }
    pair(e){return e.from<e.to?e.from+'|'+e.to:e.to+'|'+e.from;}
    bounds(e){const a=this.nodes.get(e.from),b=this.nodes.get(e.to);if(!a||!b)return{x:0,y:0,w:0,h:0};const pad=Math.max(420,Math.abs(e.bend||0)+200,(this.pairs.get(this.pair(e))?.length||1)*35+240);const x=Math.min(a.x,b.x)-pad,y=Math.min(a.y,b.y)-pad;return{x,y,w:Math.max(a.x+a.w,b.x+b.w)+pad-x,h:Math.max(a.y+a.h,b.y+b.h)+pad-y};}
    moveNode(id){const n=this.nodes.get(id);if(!n)return;this.nodeSpace.put(id,n,n);for(const e of this.adj.get(id)||[])this.moveEdge(e.id);}
    moveEdge(id){const e=this.edges.get(id);if(e){this.routes.delete(id);this.edgeSpace.put(id,e,this.bounds(e));}}
    nearby(p,pad=0){return this.nodeSpace.query({x:p.x-pad,y:p.y-pad,w:pad*2,h:pad*2}).sort((a,b)=>this.order.get(b.id)-this.order.get(a.id));}
    visible(rect){return {nodes:this.nodeSpace.query(rect).sort((a,b)=>this.order.get(a.id)-this.order.get(b.id)),edges:this.edgeSpace.query(rect)};}
  };
})();
window.GraphCanvas=(()=>{
  const point=(r,t)=>({x:(1-t)**2*r.start.x+2*(1-t)*t*r.c.x+t*t*r.end.x,y:(1-t)**2*r.start.y+2*(1-t)*t*r.c.y+t*t*r.end.y});
  function path(ctx,n){ctx.beginPath();if(n.shape==='circle')ctx.ellipse(n.x+n.w/2,n.y+n.h/2,n.w/2,n.h/2,0,0,Math.PI*2);else if(n.shape==='diamond'){ctx.moveTo(n.x+n.w/2,n.y);ctx.lineTo(n.x+n.w,n.y+n.h/2);ctx.lineTo(n.x+n.w/2,n.y+n.h);ctx.lineTo(n.x,n.y+n.h/2);ctx.closePath();}else ctx.roundRect(n.x,n.y,n.w,n.h,n.shape==='text'?3:9);}
  function draw(canvas,svg,board,index,route,selected,focus,related,textLines){
    const width=svg.clientWidth,height=svg.clientHeight;if(!width||!height)return;
    const dpr=Math.min(2,devicePixelRatio||1);if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)){canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);}
    const ctx=canvas.getContext('2d'),style=getComputedStyle(document.documentElement),bg=style.getPropertyValue('--bg'),accent=style.getPropertyValue('--accent'),ink=style.getPropertyValue('--text'),{x,y,k}=board.view;
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);ctx.fillStyle=bg;ctx.fillRect(0,0,width,height);
    const grid=24*k;ctx.fillStyle='#88888838';if(grid>=8){ctx.beginPath();for(let gx=((x%grid)+grid)%grid;gx<width;gx+=grid)for(let gy=((y%grid)+grid)%grid;gy<height;gy+=grid){ctx.moveTo(gx+1,gy);ctx.arc(gx,gy,.8,0,Math.PI*2);}ctx.fill();}
    ctx.translate(x,y);ctx.scale(k,k);index.labels=new Map();
    const visible=index.visible({x:-x/k-40,y:-y/k-40,w:width/k+80,h:height/k+80});
    for(const e of visible.edges){const r=route(e);if(!r)continue;const linked=e.from===focus||e.to===focus,active=selected?.id===e.id;ctx.globalAlpha=focus&&!linked ? .2 : 1;ctx.strokeStyle=linked||active?accent:'#929292';ctx.lineWidth=(linked||active?2.3:1.8)/k;ctx.beginPath();ctx.moveTo(r.start.x,r.start.y);ctx.quadraticCurveTo(r.c.x,r.c.y,r.end.x,r.end.y);ctx.stroke();
      if(e.arrow){const a=Math.atan2(r.end.y-r.c.y,r.end.x-r.c.x),size=8/k;ctx.beginPath();ctx.moveTo(r.end.x-Math.cos(a-.45)*size,r.end.y-Math.sin(a-.45)*size);ctx.lineTo(r.end.x,r.end.y);ctx.lineTo(r.end.x-Math.cos(a+.45)*size,r.end.y-Math.sin(a+.45)*size);ctx.stroke();}
      if(e.text&&(linked||active||(k>=.6&&visible.edges.length<=300))){const lines=textLines(e.text,190).slice(0,4);ctx.font='11px '+style.getPropertyValue('--content-font');const tw=Math.max(24,...lines.map(t=>ctx.measureText(t).width))+16,th=lines.length*16+8;index.labels.set(e.id,{x:r.mid.x-tw/2,y:r.mid.y-th/2,w:tw,h:th});ctx.fillStyle=bg;ctx.fillRect(r.mid.x-tw/2,r.mid.y-th/2,tw,th);ctx.fillStyle=ink;ctx.textAlign='center';lines.forEach((line,i)=>ctx.fillText(line,r.mid.x,r.mid.y-(lines.length-1)*8+4+i*16));}
    }
    for(const n of visible.nodes){const active=selected?.id===n.id;ctx.globalAlpha=focus&&!related.has(n.id) ? .34 : 1;path(ctx,n);ctx.fillStyle=n.shape==='text'?'transparent':n.color||'#fafafa';ctx.fill();if(n.shape!=='text'||active){ctx.strokeStyle=active?accent:'#bcbcbc';ctx.lineWidth=(active?1.8:1)/k;ctx.stroke();}
      if(k>=.38&&(visible.nodes.length<800||related.has(n.id)||active)){ctx.fillStyle='#272727';ctx.font='13px '+style.getPropertyValue('--content-font');ctx.textAlign='center';const lines=textLines(n.text,n.shape==='diamond'?n.w*.7:n.w).slice(0,Math.max(1,Math.floor((n.h-16)/20)));lines.forEach((line,i)=>ctx.fillText(line,n.x+n.w/2,n.y+n.h/2-(lines.length-1)*10+5+i*20));}
    }
    ctx.globalAlpha=1;canvas.dataset.nodes=visible.nodes.length;canvas.dataset.edges=visible.edges.length;
  }
  function hit(p,index,route,k){
    for(const n of index.nearby(p)){const dx=(p.x-n.x-n.w/2)/(n.w/2),dy=(p.y-n.y-n.h/2)/(n.h/2);if(n.shape==='circle'&&dx*dx+dy*dy>1)continue;if(n.shape==='diamond'&&Math.abs(dx)+Math.abs(dy)>1)continue;return{id:n.id,type:'node'};}
    const tolerance=7/k;for(const e of index.edgeSpace.query({x:p.x-tolerance,y:p.y-tolerance,w:tolerance*2,h:tolerance*2}).reverse()){const r=route(e);if(!r)continue;const label=index.labels?.get(e.id);if(label&&p.x>=label.x&&p.x<=label.x+label.w&&p.y>=label.y&&p.y<=label.y+label.h)return{id:e.id,type:'edge'};let a=r.start;for(let i=1;i<=24;i++){const b=point(r,i/24),dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));if(Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy)<tolerance)return{id:e.id,type:'edge'};a=b;}}
    return null;
  }
  return {draw,hit};
})();
