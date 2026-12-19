import {decodeTerrain} from './terrain-format.js';
import {renderer} from './terrain-renderer.js';
import {prepareScene} from './terrain-art.js';

const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const defaults={mode:'3d',yaw:-.18,tilt:.6,zoom:1,x:0,y:0,contours:false};
export function cameraMatrix(scene,v,w,h){
  const flat=v.mode==='2d',a=flat?0:v.yaw,t=flat?0:v.tilt;
  const c=Math.cos(a),s=Math.sin(a),ct=Math.cos(t),st=Math.sin(t);
  const span=Math.max(scene.width,scene.height),distance=1/(span*2.5);
  let fit=Math.min(w/scene.width,h/scene.height)*.85,fx=0,fy=0;
  if(scene.appearance){
    if(flat){
      const [width,height]=scene.appearance.frame;
      fit=Math.min((w-50)/width,(h-60)/height);
    }else{
      // Reframe on orbit, never on pan or zoom. Use the actual projected
      // extent so higher floating layers stay inside the viewport.
      let b=scene.bounds;
      if(!b||b.yaw!==a||b.tilt!==t){
        let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
        for(const {positions:p} of scene.layers)for(let i=0;i<p.length;i+=3){
          const dx=p[i]-scene.width/2,dy=p[i+1]-scene.height/2;
          const x=dx*c-dy*s,y=(dx*s+dy*c)*ct-p[i+2]*st;
          left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
        }
        b=scene.bounds={yaw:a,tilt:t,left,right,top,bottom};
      }
      fit=Math.min((w-60)/(b.right-b.left+span*.04),(h-70)/(b.bottom-b.top+span*.03));
      fx=-(b.left+b.right)/2;fy=-(b.top+b.bottom)/2-span*.0074;
    }
  }
  const unit=Math.max(.00001,fit)*v.zoom;
  const sx=unit*2/w,sy=-unit*2/h;
  const m=new Float32Array([
    c*sx, s*ct*sy, -s*st*distance, 0,
    -s*sx,c*ct*sy, -c*st*distance, 0,
    0,-st*sy,-ct*distance,0,
    0,0,0,1
  ]);
  for(let i=0;i<3;i++)m[12+i]=-(m[i]*scene.width+m[4+i]*scene.height)/2;
  m[12]+=(v.x+fx)*sx;m[13]+=(v.y+fy)*sy;
  return {m,unit,zoom:v.zoom};
}

// Intersect the same triangles used by the renderer. In the absence of a
// camera, sample the upper surface at a stored world coordinate.
export function hit(scene,hidden,x,y,m){
  let best=Infinity,result;
  for(let l=0;l<scene.layers.length;l++){
    if(hidden.includes(l))continue;
    const {positions:p,indices}=scene.layers[l];
    for(let i=0;i<indices.length;i+=3){
      const a=3*indices[i],b=3*indices[i+1],c=3*indices[i+2];
      const ax=m?m[0]*p[a]+m[4]*p[a+1]+m[12]:p[a];
      const bx=m?m[0]*p[b]+m[4]*p[b+1]+m[12]:p[b];
      const cx=m?m[0]*p[c]+m[4]*p[c+1]+m[12]:p[c];
      if(x<Math.min(ax,bx,cx)||x>Math.max(ax,bx,cx))continue;
      const ay=m?m[1]*p[a]+m[5]*p[a+1]+m[9]*p[a+2]+m[13]:p[a+1];
      const by=m?m[1]*p[b]+m[5]*p[b+1]+m[9]*p[b+2]+m[13]:p[b+1];
      const cy=m?m[1]*p[c]+m[5]*p[c+1]+m[9]*p[c+2]+m[13]:p[c+1];
      if(y<Math.min(ay,by,cy)||y>Math.max(ay,by,cy))continue;
      const det=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
      if(Math.abs(det)<1e-15)continue;
      const u=((x-ax)*(cy-ay)-(y-ay)*(cx-ax))/det;
      const v=((y-ay)*(bx-ax)-(x-ax)*(by-ay))/det;
      if(u<0||v<0||u+v>1)continue;
      const px=(1-u-v)*p[a]+u*p[b]+v*p[c];
      const py=(1-u-v)*p[a+1]+u*p[b+1]+v*p[c+1];
      const z=(1-u-v)*p[a+2]+u*p[b+2]+v*p[c+2];
      const depth=m?m[2]*px+m[6]*py+m[10]*z:-z;
      if(depth<best){result={x:px,y:py,z};best=depth;}
    }
  }
  if(result||!m)return result;
  const det=m[0]*m[5]-m[1]*m[4];
  const px=((x-m[12])*m[5]-(y-m[13])*m[4])/det;
  const py=((y-m[13])*m[0]-(x-m[12])*m[1])/det;
  if(px>=0&&py>=0&&px<=scene.width&&py<=scene.height)return {x:px,y:py,z:0};
}

export function mountTerrain(stage,src,options={}){
  const scene=decodeTerrain(src,options.appearance);
  prepareScene(scene);
  const initial=scene.appearance?{...defaults,yaw:-.23,tilt:75*Math.PI/180,contours:scene.appearance.contours}:defaults;
  const v={...initial,hidden:[]},prev=options.view;
  if(prev){
    if(prev.mode==='2d')v.mode='2d';
    if(Array.isArray(prev.hidden))v.hidden=prev.hidden.filter(i=>Number.isInteger(i)&&scene.layers[i]);
    v.contours=!!prev.contours;
    for(const [key,min,max] of [['zoom',.35,18],['tilt',0,1.32],['yaw',-7,7],['x',-1e6,1e6],['y',-1e6,1e6]]){
      if(Number.isFinite(prev[key]))v[key]=clamp(prev[key],min,max);
    }
  }
  const lifetime=new AbortController(),pointers=new Map();
  const on=(name,fn)=>stage.addEventListener(name,fn,{signal:lifetime.signal});
  let frame=0,width,height,transform,cache=new WeakMap(),closed=false;
  const view=renderer(stage,scene,schedule);
  function schedule(){
    if(!closed&&!frame)frame=requestAnimationFrame(draw);
  }
  function draw(){
    frame=0;width=stage.clientWidth;height=stage.clientHeight;
    if(closed||!width||!height)return;
    transform=cameraMatrix(scene,v,width,height);
    view.paint(width,height,transform.m,v.hidden,v.contours);
    const km=scene.kmPerUnit/transform.unit;
    const limit=km*Math.min(100,width*.25);
    const power=Math.pow(10,Math.floor(Math.log10(limit)));
    const length=power*(limit/power>=5?5:limit/power>=2?2:1);
    options.onRender?.({width,height,view:v,scale:length,scaleWidth:length/km});
  }
  function zoom(factor,x=width/2,y=height/2){
    if(!transform)return;
    const unit=transform.unit*v.zoom/transform.zoom;
    const next=clamp(v.zoom*factor,.35,18);
    const delta=(v.zoom/next-1)/unit;
    v.x+=(x-width/2)*delta;v.y+=(y-height/2)*delta;
    v.zoom=next;schedule();
  }
  function rotate(x,y){
    v.yaw=(v.yaw+x*.008)%(2*Math.PI);v.tilt=clamp(v.tilt+y*.007,0,1.32);
    schedule();
  }
  function pan(dx,dy){
    const unit=transform.unit*v.zoom/transform.zoom;
    v.x+=dx/unit;v.y+=dy/unit;schedule();
  }
  function reset(){Object.assign(v,initial,{mode:v.mode,contours:v.contours});schedule();}
  function point(x,y){
    if(!transform)return;
    const rect=stage.getBoundingClientRect();
    return hit(scene,v.hidden,(x-rect.left)*2/rect.width-1,1-(y-rect.top)*2/rect.height,transform.m);
  }
  function project(pin){
    if(!transform)return [0,0];
    const {x,y}=pin;
    let sample=cache.get(pin);
    if(!sample||sample.x!==x||sample.y!==y){
      sample={x,y,z:hit(scene,v.hidden,x,y)?.z||0};cache.set(pin,sample);
    }
    const m=transform.m;
    return [(1+m[0]*x+m[4]*y+m[12])*width/2,(1-m[1]*x-m[5]*y-m[9]*sample.z-m[13])*height/2];
  }
  on('pointerdown',e=>{
    if(!transform||e.button>1||pointers.size>=2||options.intercept?.(e,point))return;
    e.preventDefault();stage.focus({preventScroll:true});
    stage.setPointerCapture(e.pointerId);stage.classList.add('dragging');
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,pan:e.shiftKey||e.button===1});
  });
  on('pointermove',e=>{
    const p=pointers.get(e.pointerId);if(!p)return;
    const dx=e.clientX-p.x,dy=e.clientY-p.y;
    if(pointers.size===2){
      const other=[...pointers.values()].find(q=>q!==p);
      const rect=stage.getBoundingClientRect();
      const before=Math.hypot(p.x-other.x,p.y-other.y);
      if(before>2)zoom(Math.hypot(e.clientX-other.x,e.clientY-other.y)/before,
        (p.x+other.x)/2-rect.left,(p.y+other.y)/2-rect.top);
      pan(dx/2,dy/2);
    }else if(v.mode==='2d'||p.pan||e.shiftKey)pan(dx,dy);
    else rotate(dx,dy);
    p.x=e.clientX;p.y=e.clientY;
  });
  function release(e){
    pointers.delete(e.pointerId);
    if(!pointers.size)stage.classList.remove('dragging');
  }
  for(const key of ['pointerup','pointercancel','lostpointercapture'])on(key,release);
  on('wheel',e=>{
    e.preventDefault();
    const r=stage.getBoundingClientRect();
    zoom(Math.exp(-clamp(e.deltaY,-150,150)*.002),e.clientX-r.left,e.clientY-r.top);
  });
  on('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||!transform)return;
    const key=e.key;
    if(key==='+'||key==='=')zoom(1.2);
    else if(key==='-')zoom(1/1.2);
    else if(key==='Home'||key==='0')reset();
    else if(key.startsWith('Arrow')){
      const move=v.mode==='2d'||e.shiftKey?pan:rotate;
      move(key==='ArrowLeft'?-24:key==='ArrowRight'?24:0,key==='ArrowUp'?-24:key==='ArrowDown'?24:0);
    }else return;
    e.preventDefault();e.stopPropagation();
  });
  const observer=new ResizeObserver(schedule);
  observer.observe(stage);schedule();
  return {
    zoom,reset,project,point,view:v,layers:scene.layers.map(l=>l.name),
    setMode(mode){v.mode=mode==='2d'?'2d':'3d';schedule();},
    setContours(show){v.contours=show;schedule();},
    setLayer(id,visible){
      v.hidden=v.hidden.filter(x=>x!==id);if(!visible)v.hidden.push(id);
      cache=new WeakMap();schedule();
    },
    destroy(){
      closed=true;cancelAnimationFrame(frame);
      lifetime.abort();observer.disconnect();pointers.clear();view.destroy();
    }
  };
}
