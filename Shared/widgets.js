const funcs = new Map(['sin','cos','tan','asin','acos','atan','atan2','sinh','cosh','tanh',
  'sqrt','abs','ceil','floor','round','min','max','exp','log','log10','log2','pow','hypot','sign','trunc']
  .map(k=>[k,Math[k]]));
funcs.set('ln',Math.log);
funcs.set('clamp',(x,lo,hi)=>Math.max(lo,Math.min(x,hi)));
funcs.set('if',(ok,a,b)=>ok?a:b);
const ops = {
  '==':[1,(a,b)=>+(a===b)],'!=':[1,(a,b)=>+(a!==b)],
  '<':[1,(a,b)=>+(a<b)],'>':[1,(a,b)=>+(a>b)],'<=':[1,(a,b)=>+(a<=b)],'>=':[1,(a,b)=>+(a>=b)],
  '+':[2,(a,b)=>a+b],'-':[2,(a,b)=>a-b],'*':[3,(a,b)=>a*b],'/':[3,(a,b)=>a/b],
  '%':[3,(a,b)=>a%b],'^':[4,Math.pow]
};
const namePattern=/^[\p{L}_][\p{L}\p{N}_]*$/u;

// Expressions compile to bounded arithmetic closures. No access to the DOM,
// the application bridge, properties or JavaScript evaluation.
export function expression(source) {
  if(!source || source.length>1024)throw Error('公式长度');
  const tokens=source.match(/(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[\p{L}_][\p{L}\p{N}_]*|==|!=|<=|>=|\*\*|\S/giu)||[];
  if(tokens.length>180)throw Error('公式过长');
  let at=0;
  function parse(min=0) {
    const t=tokens[at++];
    let left;
    if(t==='(') {
      left=parse();
      if(tokens[at++]!==')')throw Error('缺少右括号');
    } else if (t==='+'||t==='-') {
      const x=parse(4);left=env=>t==='-'?-x(env):x(env);
    } else if (t && Number.isFinite(Number(t))) {
      const x=Number(t);left=()=>x;
    } else if (t && namePattern.test(t)) {
      if (tokens[at]==='(') {
        const fn=funcs.get(t);if(!fn)throw Error('未知函数 '+t);
        at++;const args=[parse()];
        while(tokens[at]===','){at++;args.push(parse());}
        if(tokens[at++]!==')')throw Error('缺少右括号');
        left=env=>fn(...args.map(arg=>arg(env)));
      } else left=env=>{
        if(!env.has(t))throw Error('缺少参数 '+t);
        return env.get(t);
      };
    } else throw Error('公式无效');
    for(;;){
      const key=tokens[at]==='**'?'^':tokens[at];
      if(!Object.hasOwn(ops,key)||ops[key][0]<min)return left;
      const [prec,fn]=ops[key];at++;
      const right=parse(key==='^'?prec:prec+1), prev=left;
      left=env=>fn(prev(env),right(env));
    }
  }
  const fn=parse();
  if(at!==tokens.length)throw Error('公式无效');
  return fn;
}
function plot(canvas,fn,env) {
  const d=canvas.dataset, start=Number(d.xmin??-10),end=Number(d.xmax??10);
  if(!(end>start)||!Number.isFinite(end-start))throw Error('横轴范围');
  const style=getComputedStyle(canvas);
  const em=parseFloat(style.fontSize)||17;
  const width=canvas.clientWidth,height=canvas.clientHeight;
  if(!width||!height)return;
  const pad=Math.min(width*.32,Math.round(2.1*em)),top=Math.round(.75*em);
  const units=Math.max(1,width-pad-Math.round(em)),h=Math.max(1,height-top-Math.round(1.55*em));
  const ticks=Math.max(1,Math.min(4,Math.floor(units/(em*2.3))));
  const values=[],scope=new Map(env);
  let low=Infinity,high=-Infinity;
  for(let i=0;i<=units;i++){
    scope.set('x',start+(end-start)*i/units);
    const y=fn(scope);
    if(Number.isFinite(y)){low=Math.min(low,y);high=Math.max(high,y);}
    values.push(y);
  }
  const margin=high>low?(high-low)*.08:1;
  low=Number(d.ymin??low-margin);high=Number(d.ymax??high+margin);
  if(!(high>low)||!Number.isFinite(high-low))throw Error('纵轴范围');
  const k=Math.min(2,devicePixelRatio||1,2048/width);
  canvas.width=Math.round(width*k);canvas.height=Math.round(height*k);
  const ctx=canvas.getContext('2d');
  ctx.scale(k,k);
  const ink=style.color;
  ctx.strokeStyle=ctx.fillStyle=ink;
  ctx.font=Math.max(8,em*.69)+'px '+style.fontFamily;
  ctx.lineWidth=Math.max(.7,em/17);
  const line=(x1,y1,x2,y2)=>{ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke()};
  const label=v=>String(+v.toPrecision(3));
  const py=v=>top+h*(high-v)/(high-low);
  for(let i=0;i<=4;i++){
    const y=top+h*i/4;
    ctx.globalAlpha=.12;line(pad,y,pad+units,y);
    ctx.globalAlpha=.75;ctx.textAlign='right';
    ctx.fillText(label(high-(high-low)*i/4),pad-.28*em,y+.22*em,Math.max(1,pad-.4*em));
  }
  for(let i=0;i<=ticks;i++){
    const x=pad+units*i/ticks;
    ctx.globalAlpha=.12;line(x,top,x,top+h);
    ctx.globalAlpha=.75;ctx.textAlign='center';
    ctx.fillText(label(start+(end-start)*i/ticks),x,top+h+em,Math.min(1.92*em,units/ticks*.95));
  }
  ctx.beginPath();ctx.rect(pad,top,units,h);ctx.clip();
  ctx.globalAlpha=.4;
  if(start<0&&end>0)line(pad-start*units/(end-start),top,pad-start*units/(end-start),top+h);
  if(low<0&&high>0)line(pad,py(0),pad+units,py(0));
  ctx.beginPath();ctx.lineWidth=Math.max(1,em*.105);ctx.globalAlpha=1;
  let last;
  values.forEach((v,i)=>{
    const y=py(v);
    if(!Number.isFinite(y)){last=undefined;return;}
    if(last==null||Math.abs(y-last)>h*1.8)ctx.moveTo(pad+i,y);
    else ctx.lineTo(pad+i,y);
    last=y;
  });
  ctx.stroke();
}
const tags=new Set('div p br hr span label b i strong em small u sub sup section h2 h3 h4 ul ol li table tbody tr th td thead input output select option canvas button code pre fieldset legend'.split(' '));
// Only pass known tags and quoted data attributes to the inert HTML parser.
// Even while parsing a fragment, WebView may try to compile on* attributes.
const attrs=new Set('name type value checked selected min max step maxlength placeholder data-layout data-ui data-unit data-show data-text data-set data-value data-expr data-digits data-plot data-xmin data-xmax data-ymin data-ymax'.split(' '));
function markup(source) {
  const html=source.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
  const token=/<(\/?)([a-z][a-z0-9]*)\b((?:[^"'<>]|"[^"]*"|'[^']*')*)>|</gi;
  return html.replace(token,(_,close,tag,raw)=>{
    if(!tag)return '&lt;';
    tag=tag.toLowerCase();
    if(!tags.has(tag))return '';
    if(close)return '</'+tag+'>';
    let result='<'+tag;
    const fields=/([^\s=\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g;
    for(const [,key,a,b,c] of raw.matchAll(fields)){
      const attr=key.toLowerCase();
      if(attrs.has(attr))result+=' '+attr+'="'+(a??b??c??'').replaceAll('"','&quot;')+'"';
    }
    return result+'>';
  });
}
const quiet=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? {matches:true};
let chartTheme;
function watchCharts(){
  if(chartTheme)return;
  // A theme change doesn't resize a canvas, so its pixels must be repainted.
  // Only one observer, with no strong reference to detached widgets.
  chartTheme=new MutationObserver(()=>{
    for(const canvas of document.querySelectorAll('.live-tool canvas'))
      canvas.closest('.live-tool').oninput?.();
  });
  chartTheme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','style']});
}
function visibility(rule,visible,immediate){
  if(rule.visible===visible)return;
  rule.visible=visible;
  const {el}=rule;
  rule.anim?.cancel();
  el.inert=!visible;
  if(immediate||quiet.matches||document.hidden){
    el.hidden=!visible;
    return;
  }
  el.hidden=false;
  const frames=visible?[{opacity:0},{opacity:1}]:[{opacity:1},{opacity:0}];
  const anim=rule.anim=el.animate(frames,{duration:visible?108:82,easing:'ease-out'});
  anim.onfinish=()=>{
    if(rule.anim!==anim)return;
    el.hidden=!visible;
    rule.anim=null;
  };
}
function build(host) {
  const source=host.textContent;
  if(source.length>32768)throw Error('组件过长');
  const template=document.createElement('template');
  template.innerHTML=markup(source);
  const root=document.createElement('div');
  root.className='live-tool';
  const inputs=[],results=[],charts=[],conditions=[];
  let count=0;
  function clone(nodes,parent,depth) {
    if(depth>16)throw Error('嵌套过深');
    for(const node of nodes) {
      if(++count>512)throw Error('组件过大');
      if(node.nodeType===3){parent.append(node.textContent);continue;}
      const tag=node.localName;
      if(!tag||!tags.has(tag)||node.namespaceURI!=='http://www.w3.org/1999/xhtml')continue;
      const el=document.createElement(tag);
      parent.append(el);
      const name=node.getAttribute('name')||'';
      const {layout,ui,unit,show}=node.dataset;
      if(['grid','row','compact'].includes(layout)&&['div','section','fieldset'].includes(tag))
        el.dataset.layout=layout;
      if(['switch','segments','primary'].includes(ui))el.dataset.ui=ui;
      if(show && ['div','p','section','fieldset','span','label','button'].includes(tag))
        conditions.push({el,fn:expression(show)});
      if(unit&&['output','span','strong'].includes(tag))el.dataset.unit=unit.slice(0,16);
      if(tag==='input'||tag==='select') {
        if(!namePattern.test(name)||name.length>48)throw Error('请设置参数名');
        if(tag==='input') {
          el.type=['range','checkbox','text'].includes(node.getAttribute('type'))?node.getAttribute('type'):'number';
          for(const attr of ['min','max','step','value','checked','placeholder'])
            if(node.hasAttribute(attr))el.setAttribute(attr,node.getAttribute(attr));
          el.autocomplete='off';
          if(el.type==='text'){
            el.maxLength=Math.min(256,Math.max(1,parseInt(node.getAttribute('maxlength'),10)||80));
            el.defaultValue=el.value.slice(0,el.maxLength);
            el.value=el.defaultValue;
          }
          if(el.type==='number')el.inputMode='decimal';
        }
        el.setAttribute('aria-label',name);
        if(el.type==='checkbox'&&ui==='switch')el.setAttribute('role','switch');
        let readout;
        if(el.type==='range'){
          // A numeric companion edits the same parameter. Only the range
          // contributes a value, including its own step and clamping rules.
          const group=document.createElement('span');
          group.className='tool-range';
          el.replaceWith(group);
          readout=document.createElement('input');
          readout.className='tool-dial';
          readout.type='text';readout.autocomplete='off';readout.inputMode='decimal';
          readout.setAttribute('aria-label',name+' 数值');
          readout.value=el.value;
          const width=Math.max(el.min.length,el.max.length,el.value.length)+(el.step.split('.')[1]?.length||0)+1;
          readout.style.setProperty('--digits',String(Math.min(12,Math.max(4,width))));
          readout.onfocus=()=>readout.select();
          readout.oninput=()=>{
            if(readout.value.trim()&&Number.isFinite(Number(readout.value))) {
              el.value=String(Number(readout.value));Controls.sync(el);
            }
          };
          readout.onblur=()=>{readout.value=el.value};
          readout.onkeydown=e=>{
            if(e.isComposing)return;
            if(e.key==='Enter'){e.preventDefault();readout.blur();}
            if(e.key==='ArrowUp'||e.key==='ArrowDown'){
              e.preventDefault();
              if(el.step==='any')el.value=String(+el.value+(e.key==='ArrowUp'?1:-1));
              else e.key==='ArrowUp'?el.stepUp():el.stepDown();
              readout.value=el.value;Controls.sync(el);
              el.dispatchEvent(new Event('input',{bubbles:true}));
            }
          };
          group.append(el,readout);
        }
        if(unit&&tag==='input'&&el.type!=='checkbox'){
          const suffix=document.createElement('small');
          suffix.className='tool-unit';suffix.textContent=unit.slice(0,16);
          if(readout)el.parentElement.append(suffix);
          else{
            const box=document.createElement('span');box.className='tool-number';
            el.replaceWith(box);box.append(el,suffix);
          }
        }
        inputs.push({el,name,readout});
      } else if(tag==='option') {
        el.value=node.value;el.defaultSelected=node.hasAttribute('selected');
      } else if(tag==='button') {
        el.type='button';
        const target=node.dataset.set,assign=target?expression(node.dataset.value):null;
        el.onclick=()=>command(target,assign);
      } else if(tag==='output'||node.hasAttribute('data-expr')||node.hasAttribute('data-text')) {
        const text=node.dataset.text;
        const fn=text?null:expression(node.dataset.expr||node.textContent);
        results.push({el,fn,text,name,digits:Math.min(10,Math.max(0,parseInt(node.dataset.digits??'4',10)||0))});
        continue;
      } else if(tag==='canvas') {
        if(charts.length>=4)throw Error('图像过多');
        for(const k of ['xmin','xmax','ymin','ymax'])if(node.dataset[k])el.dataset[k]=node.dataset[k];
        el.setAttribute('aria-label',node.dataset.plot||'函数');
        charts.push({el,fn:expression(node.dataset.plot)});
        continue;
      }
      clone(node.childNodes,el,depth+1);
    }
  }
  clone(template.content.childNodes,root,0);
  const error=document.createElement('small');
  error.className='tool-error';
  root.append(error);
  host.replaceChildren(root);
  error.setAttribute('role','status');
  const params=new Map(inputs.map(item=>[item.name,item.el]));
  let pending=0,first=true;
  function command(target,assign){
    try{
      if(assign){
        const el=params.get(target);
        if(!el||el.type==='text')throw Error('缺少数值参数 '+target);
        const v=assign(evaluate(false));
        if(!Number.isFinite(v))throw Error('无效数值');
        if(el.type==='checkbox')el.checked=!!v;
        else if(el.localName==='select'){
          const option=[...el.options].find(o=>Number(o.value)===v);
          if(!option)throw Error('无效选项');
          el.value=option.value;
        }else{
          el.value=String(v);
          if(el.validity.rangeOverflow)el.value=el.max;
          if(el.validity.rangeUnderflow)el.value=el.min;
        }
        Controls.sync(el);
      }else{
        for(const {el} of inputs){
          if(el.localName==='select')el.selectedIndex=Math.max(0,[...el.options].findIndex(o=>o.defaultSelected));
          else {el.value=el.defaultValue;el.checked=el.defaultChecked;}
          Controls.sync(el);
        }
      }
      draw();
    }catch(e){error.textContent=e.message;}
  }
  function evaluate(paint){
    const env=new Map([['pi',Math.PI],['π',Math.PI],['e',Math.E]]);
    for(const {el,name,readout} of inputs){
      env.set(name,el.type==='checkbox'?Number(el.checked):Number(el.value));
      if(paint&&readout&&readout!==document.activeElement){
        readout.value=el.value;
      }
    }
    for(const {el,fn,text,name,digits} of results){
      let value;
      if(text){
        const src=params.get(text);
        if(!src)throw Error('缺少参数 '+text);
        value=src.localName==='select'?src.selectedOptions[0]?.text||'':
          src.type==='checkbox'?String(Number(src.checked)):src.value;
      }else{
        const v=fn(env);
        if(name)env.set(name,v);
        value=Number.isFinite(v)?String(+v.toFixed(digits)):'—';
      }
      if(paint&&el.textContent!==value){
        const before=el.textContent;
        el.textContent=value;
        if(!first&&before&&el.localName==='output'&&!quiet.matches){
          const now=performance.now();
          // Continuous dragging must never restart an opacity ramp on each frame.
          if(now-(el.lastChange||0)>175&&before.length<=32&&value.length<=32){
            el.dataset.previous=before;
            el.classList.add('tool-change');
          }
          el.lastChange=now;
        }
      }
    }
    return env;
  }
  function draw(){
    try{
      if(error.textContent)error.textContent='';
      const env=evaluate(true);
      for(const rule of conditions){
        const value=rule.fn(env),visible=Number.isFinite(value)&&!!value;
        visibility(rule,visible,first);
      }
      first=false;
      for(const {el,fn} of charts)plot(el,fn,env);
    }catch(e){
      error.textContent=e.message;
      for(const {el} of charts)el.width=el.width;
    }
  }
  Controls.mount(root);
  root.addEventListener('animationend',e=>{
    if(e.animationName==='value-mix-out'){
      e.target.classList.remove('tool-change');
      delete e.target.dataset.previous;
    }
  });
  root.oninput=()=>{if(!pending)pending=requestAnimationFrame(()=>{pending=0;if(root.isConnected)draw()})};
  draw();
  if(charts.length){
    watchCharts();
    const observer=new ResizeObserver(()=>{
      if(!root.isConnected){observer.disconnect();return;}
      root.oninput();
    });
    for(const {el} of charts)observer.observe(el);
  }
}
export function widgets(container) {
  for(const host of container.querySelectorAll('.html-tool:not([data-ready])')){
    host.dataset.ready='true';
    try {build(host);} catch(error) {host.textContent=error.message;host.classList.add('tool-error');}
  }
}
