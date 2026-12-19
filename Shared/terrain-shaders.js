// The two outputs share a depth test. Keep material color independent of
// the ink pass so a contour or river cannot become a silhouette.
export const surfaceVertex=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 color;
layout(location=2) in vec3 normal;
layout(location=3) in float elevation;
uniform mat4 camera;
uniform int material;
uniform vec4 light;
uniform float span;
out vec3 tint,world,direction;
out float level,depth;
void main(){
  world=position;
  if(material==5){
    vec2 screen=vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.;
    world=vec3(inverse(mat2(camera))*(screen-camera[3].xy),0.);
    gl_Position=vec4(screen,.9999,1.);
  }else{
    if(material==6)world.z+=span*.00035;
    if(material==7)world=vec3(light.xy+position.xy*span,light.z*position.z);
    gl_Position=camera*vec4(world,1.);
  }
  tint=color;
  direction=normal;
  level=elevation;
  depth=.5-gl_Position.z*1.68;
}`;

export const surfaceFragment=`#version 300 es
precision highp float;
precision highp int;
uniform sampler2D shore,bed;
uniform vec2 extent;
uniform vec4 light;
uniform vec3 sea;
uniform float span,interval;
uniform int material;
in vec3 tint,world,direction;
in float level,depth;
#ifdef SEPARATE
uniform bool inkOnly;
layout(location=0) out vec4 outputColor;
vec4 paint,info;
#else
layout(location=0) out vec4 paint;
layout(location=1) out vec4 info;
#endif
vec2 encode(vec3 n){
  n/=abs(n.x)+abs(n.y)+abs(n.z);
  vec2 e=n.xy;
  if(n.z<0.)e=(1.-abs(e.yx))*sign(e.xy);
  return e*.5+.5;
}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noiseAt(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
}
vec3 water(vec2 p,vec2 uv,vec3 mask,float inside){
  float variation=noiseAt(p*.0037)*.65+noiseAt(p*.0081+19.)*.35;
  vec3 color=sea*mix(vec3(1.655,1.382,1.131),vec3(1.793,1.475,1.184),variation);
  vec2 warp=vec2(noiseAt(p*.012+7.),noiseAt(p.yx*.011-23.))-.5;
  vec2 r=texture(bed,uv+warp*.007*span/extent).rg*inside;
  color=mix(color,vec3(.38,.60,.57),r.r*(.66+variation*.18));
  color=mix(color,vec3(.14,.335,.42),r.g*.48);
  color=mix(color,vec3(.39,.65,.66),smoothstep(.004,.38,mask.r)*.68);
  color=mix(color,vec3(.62,.79,.74),smoothstep(.015,.48,mask.g)*.72);
  color=mix(color,vec3(.82,.91,.82),smoothstep(.29,.51,mask.g)*.12);
  return color*(1.-mask.b*.08);
}
vec3 illuminate(vec3 color,vec2 d){
  float a=atan(d.y,d.x),delta=atan(sin(a-.64),cos(a-.64));
  float radius=light.w*(1.+.055*sin(a*3.+.7)-.24*exp(-delta*delta/.1444));
  float exposure=1.-smoothstep(min(span*.05,radius*.8),radius,length(d));
  color*=mix(vec3(.58,.70,.86),vec3(1.08,1.02,.86),exposure);
  if(material==0||material==5||material==6){
    vec2 q=d/span;
    color=mix(color,vec3(.79,.79,.48),exp(-dot(q,q)*1774.)*.26);
  }
  return color;
}
vec3 crystal(vec3 color,vec2 p){
  float a=atan(p.y,p.x),r=length(p);
  float phase=(a-.3)*7.;
  float wave=.38*sin(r*.105+floor(phase/6.283+.5));
  float d=abs(sin((phase-wave)*.5))*r/3.5;
  float aa=max(.25,fwidth(r));
  float veins=(1.-smoothstep(.0,.78*aa,d))*(1.-smoothstep(57.,76.,r));
  float centre=1.-smoothstep(11.,11.+aa,r*(1.-.085*sin(a*5.)));
  color=mix(color,vec3(1.,.795,.385),veins*.92);
  return mix(color,vec3(1.,.945,.69),centre);
}
void shadeSurface(){
  vec2 uv=world.xy/extent,delta=world.xy-light.xy;
  vec3 p=world*(2020./span);
  float inside=step(0.,uv.x)*step(0.,uv.y)*step(uv.x,1.)*step(uv.y,1.);
  vec3 mask=texture(shore,uv).rgb*inside;
  info=vec4(.5,.5,1.,0.);
  if(material==5){
    paint=vec4(illuminate(water(p.xy,uv,mask,inside),delta),1.);
    return;
  }
  if(material==6){paint=vec4(illuminate(vec3(.27,.54,.62),delta),.85);return;}
  if(material==7){paint=vec4(1.,.85,.5,.055);return;}
  vec3 n=normalize(direction);
  info=vec4(encode(n),clamp(depth,0.,1.),material==0?.5:1.);
  #ifdef SEPARATE
  if(inkOnly)return;
  #endif
  vec3 sun=normalize(light.xyz-world+vec3(0.,0.,span*.04455));
  float diffuse=max(0.,dot(n,sun));
  float value=diffuse<.25?.72:(diffuse<.50?.84:(diffuse<.78?.95:1.06));
  vec3 color=tint;
  if(material==2){
    float strata=step(0.,sin(p.z*.26+p.x*.024+p.y*.017));
    color=mix(vec3(.36,.44,.41),vec3(.37,.43,.49),step(.68,uv.x))*(.88+.08*strata);
  }
  if(material==0)value*=1.-smoothstep(.10,.32,mask.b*.4)*.14;
  color=illuminate(color*value,delta);
  if(interval>0.&&material!=2){
    float h=level/interval;
    float gradient=fwidth(h);
    float d=abs(fract(h+.5)-.5)/max(gradient,.0001);
    float stroke=(1.-smoothstep(.12,.73,d))*smoothstep(.001,.02,gradient)*(1.-smoothstep(.48,1.3,gradient));
    color=mix(color,illuminate(vec3(.18,.31,.27),delta),stroke*(material==0?.14:.2));
  }
  if(material==3)color=crystal(color,delta*(2020./span));
  paint=vec4(color,1.);
}
void main(){
  shadeSurface();
  #ifdef SEPARATE
  outputColor=inkOnly?info:paint;
  #endif
}`;

export const inkVertex=`#version 300 es
out vec2 uv;
void main(){
  uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(uv*2.-1.,0.,1.);
}`;
export const inkFragment=`#version 300 es
precision highp float;
in vec2 uv;
uniform vec2 pixel;
uniform sampler2D painted,geometry;
out vec4 result;
vec3 decode(vec2 e){
  vec2 f=e*2.-1.;
  vec3 n=vec3(f,1.-abs(f.x)-abs(f.y));
  if(n.z<0.)n.xy=(1.-abs(n.yx))*sign(n.xy);
  return normalize(n);
}
float edge(vec4 a,vec4 b){
  float silhouette=smoothstep(.12,.35,abs(a.a-b.a));
  float both=step(.25,a.a)*step(.25,b.a);
  float depth=smoothstep(.011,.026,abs(a.b-b.b))*both;
  float bend=smoothstep(.15,.40,1.-dot(decode(a.rg),decode(b.rg)))*both*.65;
  return max(silhouette,max(depth,bend));
}
void main(){
  vec4 p=texture(geometry,uv);
  float ink=max(max(edge(p,texture(geometry,uv+vec2(pixel.x,0.))),edge(p,texture(geometry,uv-vec2(pixel.x,0.)))),
                max(edge(p,texture(geometry,uv+vec2(0.,pixel.y))),edge(p,texture(geometry,uv-vec2(0.,pixel.y)))));
  result=vec4(mix(texture(painted,uv).rgb,vec3(.13,.23,.26),ink*.875),1.);
}`;
