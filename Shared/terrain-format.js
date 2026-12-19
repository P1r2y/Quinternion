// A portable HTML file may contain its own viewer. Only its inert data block
// crosses into the editor. Never attach the document or evaluate its scripts.
export const MAX_HTML = 12 * 1024 * 1024;
const maxVertices = 180000, maxFaces = 360000;
const hex = /^#[0-9a-f]{6}$/i;
const range = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
function check(ok) {
  if (!ok) throw Error('地形数据无效');
}
function encode(bytes) {
  let s = '';
  for (let i=0; i<bytes.length; i+=16384) s += String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(s);
}
function decode(s, stride, limit) {
  check(typeof s === 'string' && s.length > 0 && s.length <= limit * stride * 4 / 3 &&
    s.length % (stride * 4 / 3) === 0 && !/[^A-Za-z0-9+/]/.test(s));
  const raw = atob(s), bytes = new Uint8Array(raw.length);
  for (let i=0;i<raw.length;i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
function budget(limits,n,t) {
  check(n>=3 && t>=1 && n<=limits.vertices && t<=limits.faces);
  limits.vertices-=n;
  limits.faces-=t;
}
function color(z,max) {
  const shades=[0xe0cb97,0xa7bd76,0x609070,0x527968,0x857f68,0xa7a298,0xd7dcd9,0xf9fbff];
  return shades[Math.round(z/max*(shades.length-1))];
}
function pack(layer, width, height, limits) {
  const {heights, vertices, triangles}=layer;
  let n, cols, rows, peak=0;
  const span=Math.max(width,height);
  if (heights!==undefined) {
    check(vertices===undefined && triangles===undefined && Array.isArray(heights) && Array.isArray(heights[0]));
    rows=heights.length;cols=heights[0].length;n=rows*cols;
    check(rows>=2 && cols>=2 && n<=limits.vertices);
    for(const row of heights){
      check(Array.isArray(row) && row.length===cols);
      for(const z of row){check(range(z,0,span));peak=Math.max(peak,z);}
    }
    check(peak>0);
  } else {
    check(Array.isArray(vertices) && vertices.length<=limits.vertices && Array.isArray(triangles) &&
      triangles.length%3===0 && triangles.length<=limits.faces*3);
    n=vertices.length;
  }
  // Quantize only after checking the original numbers. All devices use the
  // same little-endian representation for backup and collaborative pin IDs.
  const points=new Uint8Array(n*9), data=new DataView(points.buffer);
  const indices=[];
  for(let i=0;i<n;i++){
    let x,y,z,rgb;
    if (heights) {
      const row=Math.floor(i/cols), col=i%cols;
      x=width*col/(cols-1);y=height*row/(rows-1);z=heights[row][col];
      rgb=color(z,peak);
      if(row && col){
        const a=i-cols-1,b=i-cols,c=i-1;
        if(z || heights[row-1][col-1] || heights[row-1][col])indices.push(a,b,i);
        if(z || heights[row-1][col-1] || heights[row][col-1])indices.push(a,i,c);
      }
    } else {
      const v=vertices[i];
      check(Array.isArray(v) && v.length===4 && range(v[0],0,width) && range(v[1],0,height) &&
        range(v[2],0,span) && typeof v[3]==='string' && hex.test(v[3]));
      [x,y,z]=v;rgb=parseInt(v[3].slice(1),16);
    }
    const p=i*9;
    data.setUint16(p,Math.round(x/width*65535),true);
    data.setUint16(p+2,Math.round(y/height*65535),true);
    data.setUint16(p+4,Math.round(z/span*65535),true);
    points[p+6]=rgb>>16;points[p+7]=rgb>>8;points[p+8]=rgb;
  }
  const faces=triangles||indices;
  budget(limits,n,faces.length/3);
  const bytes=new Uint8Array(faces.length*4), view=new DataView(bytes.buffer);
  for(let i=0;i<faces.length;i++){
    check(Number.isInteger(faces[i]) && faces[i]>=0 && faces[i]<n);
    view.setUint32(i*4,faces[i],true);
  }
  return {vertices:encode(points),triangles:encode(bytes)};
}

function unpack(layer, width, height, limits, render) {
  const bytes=decode(layer.vertices,9,limits.vertices);
  const faces=decode(layer.triangles,12,limits.faces);
  const n=bytes.length/9, view=new DataView(faces.buffer);
  budget(limits,n,faces.length/12);
  for(let i=0;i<faces.length;i+=4)check(view.getUint32(i,true)<n);
  if(!render)return {vertices:layer.vertices,triangles:layer.triangles};
  const positions=new Float32Array(n*3), colors=new Uint8Array(n*3), data=new DataView(bytes.buffer);
  for(let i=0;i<n;i++){
    const p=i*9,q=i*3;
    positions[q]=data.getUint16(p,true)*width/65535;
    positions[q+1]=data.getUint16(p+2,true)*height/65535;
    positions[q+2]=data.getUint16(p+4,true)*Math.max(width,height)/65535;
    colors[q]=bytes[p+6];colors[q+1]=bytes[p+7];colors[q+2]=bytes[p+8];
  }
  return {positions, colors, indices:new Uint32Array(faces.buffer)};
}

function read(raw, mode){
  check(raw?.version===1);
  const {width,height,kmPerUnit=1,sea='#255277',contour=Math.max(width,height)/100}=raw;
  check(range(width,1,100000) && range(height,1,100000) && range(kmPerUnit,.0001,10000) &&
    typeof sea==='string' && hex.test(sea) && range(contour,.001,100000) &&
    Array.isArray(raw.layers) && raw.layers.length>0 && raw.layers.length<=16);
  const limits={vertices:maxVertices,faces:maxFaces};
  const layers=raw.layers.map(l=>{
    check(l && typeof l.name==='string' && l.name.trim() && l.name.length<=48);
    const packed=typeof l.vertices==='string';
    check(packed ? l.heights===undefined : mode==='import');
    const geometry=packed ? unpack(l,width,height,limits,mode==='render') : pack(l,width,height,limits);
    return {name:l.name.trim(),...geometry};
  });
  return {version:1,width,height,kmPerUnit,sea:sea.toLowerCase(),contour,layers};
}
export function encodeTerrain(raw) {
  return JSON.stringify(read(raw,'import'));
}
// Lighting and ink are separate from the canonical topography. A newer
// illustration can enrich an existing atlas without invalidating shared pins.
function appearance(raw,scene){
  if(raw===undefined)return;
  const span=Math.max(scene.width,scene.height);
  const tuple=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(v=>range(v,0,span*3));
  check(raw && Object.keys(raw).length===7 && tuple(raw.light,4) && raw.light[3]>=span*.001 && tuple(raw.frame,2) &&
    raw.frame.every(n=>n>=span*.001) && range(raw.relief,.1,2) && range(raw.lift,.1,2) &&
    typeof raw.contours==='boolean' && Array.isArray(raw.layers) && raw.layers.length===scene.layers.length);
  const {light,frame,relief,lift,contours}=raw;
  const seabed=raw.seabed;
  check(Array.isArray(seabed)&&seabed.length===3);
  for(const paths of seabed)check(Array.isArray(paths)&&paths.length<=12&&paths.every(s=>
    typeof s==='string'&&s.length<=512&&!/\d{7}/.test(s)&&/^[Mm][MLCQSTHVZmlcqsthvz., 0-9-]+$/.test(s)));
  let partCount=0,segments=0,edges=0;
  const layers=raw.layers.map((l,i)=>{
    const layer=scene.layers[i],count=layer.positions?layer.positions.length/3:layer.vertices.length/12;
    check(l && Object.keys(l).length===3 && Array.isArray(l.parts) && (partCount+=l.parts.length)<=512 &&
      Array.isArray(l.rivers) && l.rivers.length%2===0 && (segments+=l.rivers.length)<=40000 &&
      l.rivers.every(v=>Number.isInteger(v)&&v>=0&&v<count) && typeof l.emissive==='boolean');
    let last=0;
    for(const part of l.parts){
      check(Array.isArray(part)&&part.length===6);
      const [offset,edge,x,y,base,depth]=part;
      check(Number.isInteger(offset)&&offset>=last&&Number.isInteger(edge)&&edge>=3&&offset+edge<=count && (edges+=edge)<=40000 &&
        range(x,0,scene.width)&&range(y,0,scene.height)&&range(base,0,span)&&range(depth,0,span));
      last=offset+edge;
    }
    return {parts:l.parts,rivers:l.rivers,emissive:l.emissive};
  });
  return {light,frame,relief,lift,contours,seabed,layers};
}
export function mapData(raw){
  const scene=read(raw,'import'),src=JSON.stringify(scene);
  const style=appearance(raw.appearance,scene);
  return style?{src,appearance:style}:{src};
}
export function parseMapFile(html) {
  if (typeof html!=='string'||html.length>MAX_HTML)throw Error('地图文件过大');
  // Restrict the opening tag to two quoted attributes in either order.
  const tag=/<script\s+(?:id\s*=\s*(["'])quinternion-map\1\s+type\s*=\s*(["'])application\/json\2|type\s*=\s*(["'])application\/json\3\s+id\s*=\s*(["'])quinternion-map\4)\s*>/ig;
  const start=tag.exec(html);
  if(!start || tag.exec(html))throw Error('需要一个五纸帖地图数据块');
  const body=html.slice(start.index+start[0].length),end=body.search(/<\/script\s*>/i);
  check(end>0);
  let spec;
  try{spec=JSON.parse(body.slice(0,end));}catch{throw Error('地形数据无效');}
  return mapData(spec);
}
export function parseMapHTML(html){return parseMapFile(html).src;}
export function decodeTerrain(src,style){
  check(typeof src==='string' && src.length<=MAX_HTML);
  const scene=read(JSON.parse(src),'render');
  scene.appearance=appearance(style,scene);
  return scene;
}
export function validateTerrain(src,style){
  try{
    check(typeof src==='string' && src.length<=MAX_HTML);
    const scene=read(JSON.parse(src),'validate');
    check(JSON.stringify(scene)===src);
    // Native JSON stores may reorder object keys during a save.
    appearance(style,scene);
  }catch{throw Error('地形数据无效');}
}
