import {coastline,seabed} from './terrain-art.js';
import {surfaceVertex,surfaceFragment,inkVertex,inkFragment} from './terrain-shaders.js';

function link(gl,vertex,fragment,names){
  const program=gl.createProgram();
  for(const [type,code] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(type);gl.shaderSource(shader,code);gl.compileShader(shader);
    gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
    const messages=gl.getAttachedShaders(program).map(s=>gl.getShaderInfoLog(s));
    console.warn('Terrain shading unavailable',gl.getProgramInfoLog(program),...messages);
    gl.deleteProgram(program);return;
  }
  gl.useProgram(program);
  const uniforms=Object.fromEntries(names.split(' ').map(k=>[k,gl.getUniformLocation(program,k)]));
  return {program,...uniforms};
}
// Some ES translators report complete framebuffers but route both fragment
// outputs to attachment zero. Test the water's opaque alpha once per page.
let separate;
function gpu(canvas,scene){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false});
  if(!gl)return;
  const lose=()=>gl.getExtension('WEBGL_lose_context')?.loseContext();
  function makeSurface(){
    const shader=separate?surfaceFragment.replace('#version 300 es','#version 300 es\n#define SEPARATE') : surfaceFragment;
    const p=link(gl,surfaceVertex,shader,'camera light span interval extent sea material shore bed inkOnly');
    if(!p)return;
    gl.uniform1i(p.shore,0);gl.uniform1i(p.bed,1);
    gl.uniform2f(p.extent,scene.width,scene.height);
    gl.uniform1f(p.span,scene.span);gl.uniform4fv(p.light,scene.light);
    const sea=scene.background;
    gl.uniform3f(p.sea,(sea>>16)/255,((sea>>8)&255)/255,(sea&255)/255);
    return p;
  }
  let surface=makeSurface();
  const ink=link(gl,inkVertex,inkFragment,'pixel painted geometry');
  if(!surface||!ink){lose();return;}
  const buffers=[],arrays=[],textures=[];
  function buffer(type,values){
    const b=gl.createBuffer();buffers.push(b);gl.bindBuffer(type,b);
    gl.bufferData(type,values,gl.STATIC_DRAW);
  }
  function mesh(obj,indices=obj.indices){
    const vao=gl.createVertexArray();arrays.push(vao);gl.bindVertexArray(vao);
    function attr(slot,data,size=3){
      if(!data)return;
      const byte=data instanceof Uint8Array;
      buffer(gl.ARRAY_BUFFER,data);
      gl.enableVertexAttribArray(slot);gl.vertexAttribPointer(slot,size,byte?gl.UNSIGNED_BYTE:gl.FLOAT,byte,0,0);
    }
    attr(0,obj.positions);attr(1,obj.colors);attr(2,obj.normals);attr(3,obj.levels,1);
    buffer(gl.ELEMENT_ARRAY_BUFFER,indices);
    return {vao,length:indices.length};
  }
  function shaft(){
    const positions=[],indices=[];
    for(let i=0;i<42;i++){
      const a=i*Math.PI/21,x=Math.cos(a),y=Math.sin(a),q=i*2,t=(q+2)%84;
      positions.push(.0094*x,.0094*y,.03,.002*x,.002*y,.94);
      indices.push(q,t,q+1,q+1,t,t+1);
    }
    return mesh({positions:new Float32Array(positions),indices:new Uint32Array(indices)});
  }
  const layers=scene.layers.map(layer=>{
    const top=mesh(layer);
    let rivers;
    if(layer.rivers.length){
      const positions=new Float32Array(layer.rivers.length*3);
      layer.rivers.forEach((v,i)=>positions.set(layer.positions.subarray(3*v,3*v+3),3*i));
      rivers=mesh({positions},Uint32Array.from(layer.rivers,(_,i)=>i));
    }
    return {top,material:layer.emissive?3:layer.floating?1:0,rivers,
      wall:layer.cliffs&&mesh(layer.cliffs),beam:layer.emissive&&shaft()};
  });
  gl.bindVertexArray(null);
  const bind=(texture,slot)=>{
    gl.activeTexture(gl.TEXTURE0+slot);gl.bindTexture(gl.TEXTURE_2D,texture);
  };
  function texture(slot){
    const t=gl.createTexture();textures.push(t);bind(t,slot);
    for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR);
    for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
    return t;
  }
  function upload(t,slot,c){
    bind(t,slot);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,c);
    c.width=c.height=1;
  }
  const coast=texture(0),bed=texture(1);
  upload(bed,1,seabed(scene));
  gl.useProgram(ink.program);gl.uniform1i(ink.painted,2);gl.uniform1i(ink.geometry,3);
  const color=texture(2),info=texture(3),depth=gl.createRenderbuffer(),target=gl.createFramebuffer();
  const both=[gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1],onlyColor=[gl.COLOR_ATTACHMENT0];
  let width=0,height=0,mask;
  function allocate(){
    width=canvas.width;height=canvas.height;
    for(const [slot,t] of [color,info].entries()){
      bind(t,slot+2);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,both[slot],gl.TEXTURE_2D,separate&&slot===1?null:t,0);
    }
    gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,width,height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
    return gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
  }
  function paintMesh(data,kind){
    gl.uniform1i(surface.material,kind);gl.bindVertexArray(data.vao);
    gl.drawElements(kind===6?gl.LINES:gl.TRIANGLES,data.length,gl.UNSIGNED_INT,0);
  }
  return {
    paint(w,h,m,hidden,contours){
      if(gl.isContextLost())return;
      const key=hidden.join(',');
      if(mask!==key){upload(coast,0,coastline(scene,hidden));mask=key;}
      gl.bindFramebuffer(gl.FRAMEBUFFER,target);
      if((width!==canvas.width||height!==canvas.height)&&!allocate())return false;
      gl.viewport(0,0,width,height);
      gl.useProgram(surface.program);
      gl.uniformMatrix4fv(surface.camera,false,m);
      if(!separate){
        gl.drawBuffers(both);
        gl.uniform1i(surface.material,5);gl.drawArrays(gl.TRIANGLES,0,3);
        if(separate===undefined){
          const pixel=new Uint8Array(4);
          gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
          separate=pixel[3]!==255;
          if(separate){
            gl.deleteProgram(surface.program);
            surface=makeSurface();
            if(!surface)return false;
            gl.uniformMatrix4fv(surface.camera,false,m);
            gl.framebufferTexture2D(gl.FRAMEBUFFER,both[1],gl.TEXTURE_2D,null,0);
          }
        }
      }
      for(let pass=0;pass<(separate?2:1);pass++){
        if(separate){
          gl.drawBuffers(onlyColor);
          gl.framebufferTexture2D(gl.FRAMEBUFFER,both[0],gl.TEXTURE_2D,pass?info:color,0);
          gl.uniform1i(surface.inkOnly,pass);
          if(pass){gl.clearColor(.5,.5,1,0);gl.clear(gl.COLOR_BUFFER_BIT);}
          else{gl.uniform1i(surface.material,5);gl.drawArrays(gl.TRIANGLES,0,3);}
        }
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
        layers.forEach(({top,wall,material},i)=>{
          if(hidden.includes(i))return;
          gl.uniform1f(surface.interval,contours?scene.contour*(material===0?1:.21):0);
          paintMesh(top,material);
          if(wall&&m[9]!==0)paintMesh(wall,2);
        });
        if(!pass){
          gl.drawBuffers(onlyColor);gl.enable(gl.BLEND);
          gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
          layers.forEach(({rivers,beam},i)=>{
            if(hidden.includes(i))return;
            if(rivers)paintMesh(rivers,6);
            if(beam&&m[9]!==0)paintMesh(beam,7);
          });
          gl.depthMask(true);gl.disable(gl.BLEND);
        }
        gl.disable(gl.DEPTH_TEST);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.useProgram(ink.program);gl.bindVertexArray(null);
      gl.uniform2f(ink.pixel,Math.min(1.05/w,1.28/width),Math.min(1.05/h,1.28/height));
      gl.drawArrays(gl.TRIANGLES,0,3);
    },
    destroy(){
      for(const a of arrays)gl.deleteVertexArray(a);
      for(const b of buffers)gl.deleteBuffer(b);
      for(const t of textures)gl.deleteTexture(t);
      gl.deleteFramebuffer(target);gl.deleteRenderbuffer(depth);
      if(surface)gl.deleteProgram(surface.program);gl.deleteProgram(ink.program);lose();
    }
  };
}

// The software path uses the same projected triangles and shore masks on
// WebViews without WebGL 2. Bake vertex light only once and cap pixel work.
function software(canvas,scene){
  const ctx=canvas.getContext('2d',{alpha:false});
  const [lx,ly,lz,radius]=scene.light,span=scene.span;
  const sat=x=>Math.min(1,Math.max(0,x));
  function smooth(x){x=sat(x);return x*x*(3-2*x);}
  const sea=scene.background;
  const background=(0xff000000|((sea&255)<<16)|(sea&0xff00)|(sea>>16))>>>0;
  function lit(mesh,layer,wall){
    const {positions:p,normals:n,colors:c}=mesh,values=new Uint8ClampedArray(p.length);
    for(let i=0;i<p.length;i+=3){
      const x=lx-p[i],y=ly-p[i+1],z=lz-p[i+2]+.04455*span;
      const d=Math.sqrt(x*x+y*y),exposure=1-smooth((d/span-.05)/Math.max(.001,radius/span-.05));
      const dot=(x*n[i]+y*n[i+1]+z*n[i+2])/(Math.sqrt(x*x+y*y+z*z)||1);
      const tone=dot<.25 ? .72 : dot<.5 ? .84 : dot<.78 ? .95 : 1.06;
      values[i]=(wall?85:c[i])*tone*(.58+.5*exposure);
      values[i+1]=(wall?102:c[i+1])*tone*(.7+.32*exposure);
      values[i+2]=(wall?99:c[i+2])*tone*.86;
      if(layer.emissive&&!wall&&d/span<.006)values.set([255,240,171],i);
    }
    return {...mesh,values,wall,layer};
  }
  const meshes=scene.layers.map(l=>[lit(l,l,false),...(l.cliffs?[lit(l.cliffs,l,true)]:[])]);
  const xy=new Float32Array(Math.max(...meshes.flat().map(m=>m.positions.length)));
  let image,pixels,depth,mask,atlas,surface;
  function water(hidden){
    const m=coastline(scene,hidden),{width:w,height:h}=m;
    const data=m.getContext('2d').getImageData(0,0,w,h);
    const rgba=data.data;
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const k=(j*w+i)*4,dx=i/w*scene.width-lx,dy=j/h*scene.height-ly;
      const light=1-smooth(Math.sqrt(dx*dx+dy*dy)/radius);
      const a=smooth((rgba[k]-1)/96)*.68,b=smooth((rgba[k+1]-4)/120)*.72,shade=1-rgba[k+2]/3200;
      rgba[k]=(((sea>>16)*1.72*(1-a)+99*a)*(1-b)+158*b)*(.58+.5*light)*shade;
      rgba[k+1]=((((sea>>8)&255)*1.43*(1-a)+166*a)*(1-b)+201*b)*(.7+.32*light)*shade;
      rgba[k+2]=(((sea&255)*1.16*(1-a)+168*a)*(1-b)+189*b)*.86*shade;
    }
    m.width=m.height=1;
    return {w,h,colors:new Uint32Array(rgba.buffer)};
  }
  function fill(m,w,h){
    const det=m[0]*m[5]-m[1]*m[4];
    const fx=atlas.w/(scene.width*det),fy=atlas.h/(scene.height*det);
    const dx=2*m[5]*fx/w,dy=-2*m[1]*fy/w;
    for(let j=0;j<h;j++){
      const v=1-2*j/h-m[13];
      let x=((-1-m[12])*m[5]-v*m[4])*fx,y=(v*m[0]+(1+m[12])*m[1])*fy;
      for(let i=0;i<w;i++,x+=dx,y+=dy){
        pixels[j*w+i]=(x<0||x>=atlas.w||y<0||y>=atlas.h)?background:atlas.colors[(x|0)+(y|0)*atlas.w];
      }
    }
  }
  return {
    paint(m,hidden,contours){
      const w=canvas.width,h=canvas.height;
      if(image?.width!==w||image.height!==h){
        image=ctx.createImageData(w,h);
        pixels=new Uint32Array(image.data.buffer);depth=new Float32Array(w*h);surface=new Uint8Array(w*h);
      }
      const key=hidden.join(',');
      if(mask!==key){atlas=water(hidden);mask=key;}
      fill(m,w,h);depth.fill(Infinity);surface.fill(0);
      let work=w*h*40+8000000;
      for(let index=0;index<meshes.length;index++){
        if(hidden.includes(index))continue;
        for(const {positions:p,values:c,indices:t,wall,layer} of meshes[index]){
          if(wall&&!m[9])continue;
          const group=layer.floating?2:1;
          const interval=scene.contour*(group===2 ? .21 : 1);
          for(let i=0;i<p.length;i+=3){
            const x=p[i],y=p[i+1],z=p[i+2];
            xy[i]=(1+m[0]*x+m[4]*y+m[12])*w/2;
            xy[i+1]=(1-m[1]*x-m[5]*y-m[9]*z-m[13])*h/2;
            xy[i+2]=m[2]*x+m[6]*y+m[10]*z+m[14];
          }
          for(let i=0;i<t.length;i+=3){
            const a=t[i]*3,b=t[i+1]*3,d=t[i+2]*3;
            const ax=xy[a],ay=xy[a+1],bx=xy[b],by=xy[b+1],dx=xy[d],dy=xy[d+1];
            const x0=Math.max(0,Math.ceil(Math.min(ax,bx,dx))),x1=Math.min(w-1,Math.max(ax,bx,dx));
            const y0=Math.max(0,Math.ceil(Math.min(ay,by,dy))),y1=Math.min(h-1,Math.max(ay,by,dy));
            if(x0>x1||y0>y1)continue;
            const det=(bx-ax)*(dy-ay)-(by-ay)*(dx-ax);
            if(Math.abs(det)<1e-8)continue;
            work-=(x1-x0+1)*(y1-y0+1);
            if(work<0)break;
            for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
              const u=((x-ax)*(dy-ay)-(y-ay)*(dx-ax))/det;
              const v=((y-ay)*(bx-ax)-(x-ax)*(by-ay))/det,s=1-u-v;
              if(u<0||v<0||s<0)continue;
              const z=s*xy[a+2]+u*xy[b+2]+v*xy[d+2],k=y*w+x;
              if(z>=depth[k])continue;
              depth[k]=z;surface[k]=group;
              const tone=contours&&!wall&&((s*p[a+2]+u*p[b+2]+v*p[d+2])/interval)%1<.055 ? .88 : 1;
              pixels[k]=0xff000000|((s*c[a]+u*c[b]+v*c[d])*tone)|
                (((s*c[a+1]+u*c[b+1]+v*c[d+1])*tone)<<8)|(((s*c[a+2]+u*c[b+2]+v*c[d+2])*tone)<<16);
            }
          }
        }
      }
      for(let k=w+1;k<pixels.length-w-1;k++){
        if(!surface[k])continue;
        if(surface[k-1]!==surface[k]||surface[k+1]!==surface[k]||surface[k-w]!==surface[k]||
          surface[k+w]!==surface[k]||Math.abs(depth[k]-depth[k+1])>.012||Math.abs(depth[k]-depth[k+w])>.012)
          pixels[k]=0xff433a24;
      }
      ctx.putImageData(image,0,0);
    },
    destroy(){pixels=image=depth=surface=atlas=null;}
  };
}

export function renderer(stage,scene,redraw){
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');stage.prepend(canvas);
  const gpuView=gpu(canvas,scene);
  let active=gpuView, target=canvas;
  function fallback(){
    canvas.remove();
    target=document.createElement('canvas');
    target.setAttribute('aria-hidden','true');stage.prepend(target);
    active=software(target,scene);stage.dataset.renderer='canvas';
  }
  function lost(){
    canvas.removeEventListener('webglcontextlost',lost);
    fallback();redraw();
  }
  if(!gpuView)fallback();
  else {stage.dataset.renderer='webgl';canvas.addEventListener('webglcontextlost',lost);}
  return {
    paint(w,h,m,hidden,contours){
      const factor=Math.min(active===gpuView?Math.min(devicePixelRatio||1,2):1,
        Math.sqrt((active===gpuView?3800000:900000)/(w*h)),4096/w,4096/h);
      const width=Math.max(1,Math.round(w*factor)),height=Math.max(1,Math.round(h*factor));
      if(target.width!==width)target.width=width;
      if(target.height!==height)target.height=height;
      if(active===gpuView){
        if(active.paint(w,h,m,hidden,contours)===false){lost();gpuView.destroy();}
      }else active.paint(m,hidden,contours);
    },
    destroy(){
      canvas.removeEventListener('webglcontextlost',lost);
      active.destroy();target.remove();target.width=target.height=1;
    }
  };
}
