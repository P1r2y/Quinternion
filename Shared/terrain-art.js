// Material data is generated once from the validated atlas. The picking mesh
// keeps only the top surfaces, so an opaque pin never snaps to a cliff skirt.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function normals(layer){
  const {positions:p,indices:t}=layer,n=new Float32Array(p.length);
  for(let i=0;i<t.length;i+=3){
    const a=t[i]*3,b=t[i+1]*3,c=t[i+2]*3;
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
    const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
    const nz=x*v-y*u,sign=nz<0?-1:1,nx=(y*w-z*v)*sign,ny=(z*u-x*w)*sign;
    for(let j=i;j<i+3;j++){
      const k=t[j]*3;
      n[k]+=nx;n[k+1]+=ny;n[k+2]+=nz*sign;
    }
  }
  for(let i=0;i<p.length;i+=3){
    const len=Math.sqrt(n[i]**2+n[i+1]**2+n[i+2]**2);
    if(!len){n[i+2]=1;continue;}
    n[i]/=len;n[i+1]/=len;n[i+2]/=len;
  }
  return n;
}

function cliffs(layer,style){
  const {positions:p,parts}=layer;
  let edges=0;
  for(const [,n,,,,depth] of parts)if(depth)edges+=n;
  if(!edges)return;
  // Three rings plus a tapered floor, with a per-segment normal for the rock.
  const positions=new Float32Array(edges*21),directions=new Float32Array(edges*21);
  const indices=new Uint32Array(edges*15);
  let index=0,at=0;
  for(const [start,n,cx,cy,base,depth] of parts){
    if(!depth)continue;
    let area=0;
    for(let i=0;i<n;i++){
      const a=(start+i)*3,b=(start+(i+1)%n)*3;
      area+=p[a]*p[b+1]-p[a+1]*p[b];
    }
    for(let i=0;i<n;i++){
      const a=(start+i)*3,b=(start+(i+1)%n)*3;
      const dx=p[b]-p[a],dy=p[b+1]-p[a+1],len=(Math.hypot(dx,dy)||1)*(area<0?-1:1);
      const mid=.91+Math.sin(p[a]*.08)*Math.cos(p[a+1]*.08)*.02;
      const floor=base*style.lift,drop=depth*style.relief;
      const first=index;
      function put(k,r,z){
        const off=3*index++;
        positions[off]=cx+(p[k]-cx)*r;positions[off+1]=cy+(p[k+1]-cy)*r;positions[off+2]=z;
        directions[off]=dy/len;directions[off+1]=-dx/len;directions[off+2]=-.2;
      }
      put(a,1,p[a+2]);put(b,1,p[b+2]);
      put(a,mid,floor-.4*drop);put(b,mid,floor-.4*drop);
      put(a,.57,floor-.88*drop);put(b,.57,floor-.88*drop);
      put(a,0,floor-1.22*drop);
      for(const v of [0,1,2,1,3,2,2,3,4,3,5,4,4,5,6])indices[at++]=first+v;
    }
  }
  return {positions,indices,normals:directions};
}

export function prepareScene(scene){
  const {width:w,height:h,appearance:style}=scene;
  const span=Math.max(w,h);
  scene.span=span;
  scene.light=style?.light||[w*.48,h*.44,span*.22,span*.55];
  scene.background=parseInt(scene.sea.slice(1),16);
  for(const [index,layer] of scene.layers.entries()){
    const art=style?.layers[index],p=layer.positions;
    layer.parts=art?.parts||[];
    layer.emissive=!!art?.emissive;
    layer.rivers=art?.rivers||[];
    layer.levels=new Float32Array(p.length/3);
    let part=0,base=0;
    for(let i=0;i<p.length;i+=3){
      if(layer.parts[part]?.[0]===i/3)base=layer.parts[part++][4];
      layer.floating ||= base>0;
      const z=p[i+2]-base;
      layer.levels[i/3]=z;
      if(style)p[i+2]=base*style.lift+z*style.relief;
      if(layer.emissive){
        // Remove the broad preview hotspot. The final light is drawn as a
        // small core with veins in world space, including at close zoom.
        const d=Math.hypot(p[i]-scene.light[0],p[i+1]-scene.light[1])/span;
        const glow=Math.exp(-((d/.011)**2));
        const rgb=layer.colors;
        rgb[i]=clamp(rgb[i]-glow*86+3,0,255);
        rgb[i+1]=clamp(rgb[i+1]-glow*69+7,0,255);
        rgb[i+2]=clamp(rgb[i+2]-glow*38+31,0,255);
      }
    }
    layer.normals=normals(layer);
    layer.cliffs=style?cliffs(layer,style):null;
  }
}

// Masks are in world space: an orbit or a window resize never regenerates
// coastlines. A single texture holds outer shelf, surf and island shadows.
function surfacePath(layer,transform){
  const path=new Path2D(),p=layer.positions;
  if(layer.parts.length){
    for(const [start,count,cx,cy,base] of layer.parts){
      const [dx,dy]=transform(cx,cy,base);
      const k=start*3;
      path.moveTo(p[k]+dx,p[k+1]+dy);
      for(let i=k+3;i<k+count*3;i+=3)path.lineTo(p[i]+dx,p[i+1]+dy);
      path.closePath();
    }
  }else{
    // Do not pass all interior faces to the path tessellator. Only the
    // uncancelled edges of the coastline need to be blurred.
    const t=layer.indices,n=p.length/3,edges=new Set();
    function add(a,b){
      const key=a<b?a*n+b:b*n+a;
      if(!edges.delete(key))edges.add(key);
    }
    for(let i=0;i<t.length;i+=3){
      add(t[i],t[i+1]);add(t[i+1],t[i+2]);add(t[i+2],t[i]);
    }
    // Dense disconnected meshes still render their faces, but skip an
    // excessively fragmented optional blur mask.
    if(edges.size>50000)return path;
    const neighbours=new Map();
    function connect(a,b){
      if(!neighbours.has(a))neighbours.set(a,new Set());
      neighbours.get(a).add(b);
    }
    for(const key of edges){
      const a=Math.floor(key/n),b=key%n;connect(a,b);connect(b,a);
    }
    for(const [start,next] of neighbours)while(next.size){
      let i=start;
      path.moveTo(p[3*i],p[3*i+1]);
      do{
        const links=neighbours.get(i);
        if(!links.size)break;
        const j=links.values().next().value;
        links.delete(j);neighbours.get(j).delete(i);i=j;
        path.lineTo(p[3*i],p[3*i+1]);
      }while(i!==start);
      path.closePath();
    }
  }
  return path;
}
function canvas(w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;return c;
}
export function coastline(scene,hidden){
  const ratio=Math.min(1,1536/scene.span);
  const w=Math.max(1,Math.round(scene.width*ratio)),h=Math.max(1,Math.round(scene.height*ratio));
  const out=canvas(w,h),ctx=out.getContext('2d'),tmp=canvas(w,h),brush=tmp.getContext('2d');
  const [x,y]=scene.light;
  const unit=Math.max(w,h)/2000;
  ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);ctx.globalCompositeOperation='lighter';
  brush.scale(w/scene.width,h/scene.height);
  for(const shadow of [false,true]){
    brush.clearRect(0,0,scene.width,scene.height);
    for(const [i,layer] of scene.layers.entries()){
      if(!!layer.floating!==shadow||layer.emissive||hidden.includes(i))continue;
      const path=surfacePath(layer,(cx,cy,base)=>{
        const dx=cx-x,dy=cy-y,f=base*.27*scene.appearance.lift/(Math.hypot(dx,dy)||1);
        return [dx*f,dy*f];
      });
      brush.fillStyle='#fff';brush.fill(path,'evenodd');
    }
    for(const [color,r] of shadow?[['#00f',10]]:[['#f00',30],['#0f0',8]]){
      brush.globalCompositeOperation='source-in';brush.fillStyle=color;
      brush.fillRect(0,0,scene.width,scene.height);
      brush.globalCompositeOperation='source-over';
      ctx.filter='blur('+r*unit+'px)';ctx.drawImage(tmp,0,0);
    }
  }
  tmp.width=tmp.height=1;
  return out;
}
export function seabed(scene){
  if(!scene.appearance)return canvas(1,1);
  const k=768/scene.span;
  const surface=canvas(Math.max(1,Math.round(k*scene.width)),Math.max(1,Math.round(k*scene.height)));
  const ctx=surface.getContext('2d');
  // Keep the mask opaque: otherwise unpremultiplied texture uploads turn
  // the feathered edge of every ridge into a solid block of color.
  ctx.fillStyle='#000';ctx.fillRect(0,0,surface.width,surface.height);
  ctx.scale(k,k);ctx.globalCompositeOperation='lighter';
  const [shelves,ridges,valleys]=scene.appearance.seabed;
  ctx.filter='blur(9px)';ctx.fillStyle='rgb(62,0,0)';
  for(const path of shelves)ctx.fill(new Path2D(path));
  ctx.filter='none';
  const unit=scene.span/2020;
  for(const paths of [ridges,valleys])for(const d of paths){
    const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',d);
    const length=path.getTotalLength(),count=clamp(Math.ceil(length/(58*unit)),2,64);
    for(let i=0;i<=count;i++){
      const t=i/count,at=length*t,p=path.getPointAtLength(at);
      const a=path.getPointAtLength(Math.max(0,at-4)),b=path.getPointAtLength(Math.min(length,at+4));
      ctx.save();ctx.translate(p.x,p.y);ctx.rotate(Math.atan2(b.y-a.y,b.x-a.x));
      const ridge=paths===ridges;
      ctx.scale((ridge?64:76)*unit,(ridge?31:25)*unit);
      const value=Math.round((ridge?73:60)*(.55+.45*Math.sin(t*Math.PI)));
      const base=ridge?value+',0,0':'0,'+value+',0';
      const gradient=ctx.createRadialGradient(0,0,0,0,0,1);
      for(const [stop,alpha] of [[0,1],[.45,.42],[1,0]])gradient.addColorStop(stop,'rgba('+base+','+alpha+')');
      ctx.fillStyle=gradient;ctx.fillRect(-1,-1,2,2);ctx.restore();
    }
  }
  return surface;
}
