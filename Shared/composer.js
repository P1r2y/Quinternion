import {fragment,paint} from './fragments.js';
import {upload,forgetPictures} from './pictures.js';
import {overview} from './minimap.js';

const tick=String.fromCharCode(96),fence=tick.repeat(3);
const sample='<section data-layout="grid">\n'+
  '<label>a <input name="a" type="range" min="-3" max="3" step="0.1" value="1"></label>\n'+
  '<label>b <input name="b" type="number" value="2"></label>\n</section>\n'+
  '<p>f(2) = <output data-expr="a*2^2+b"></output></p>\n'+
  '<canvas data-plot="a*x^2+b" data-xmin="-4" data-xmax="4" data-ymin="-10" data-ymax="10"></canvas>\n<button>复位</button>';
const snippets={
  Markdown:[
    ['标题','## ',''],['粗体','**','**'],['斜体','*','*'],['删除','~~','~~'],['引用','> ',''],
    ['列表','- ',''],['序号','1. ',''],['代码',tick,tick],['代码块',fence+'\n','\n'+fence],
    ['表格','| 项目 | 数值 |\n| --- | ---: |\n| ',' | 0 |'],['分隔','\n---\n','']
  ],
  LaTeX:[
    ['分式','\\frac{','}{b}'],['根式','\\sqrt{','}'],['上标','^{','}'],['下标','_{','}'],
    ['求和','\\sum_{i=1}^{n} ', ''],['积分','\\int_{a}^{b} ','\\,dx'],['极限','\\lim_{x\\to 0} ',''],
    ['向量','\\vec{','}'],['矩阵','\\begin{pmatrix} ',' & b \\\\ c & d \\end{pmatrix}'],
    ...['α','β','π','θ','λ','Δ','∞','±','×','≤','≥','≠','≈','→'].map((v,i)=>[v,'\\'+
      ['alpha','beta','pi','theta','lambda','Delta','infty','pm','times','le','ge','ne','approx','to'][i]+' ',''])
  ],
  HTML:[
    ['滑块','<label>a <input type="range" name="a" min="0" max="10" step="0.1" value="1"></label>\n',''],
    ['数值','<label>b <input type="number" name="b" value="2"></label>\n',''],
    ['结果','<output data-expr="','"></output>'],['曲线','<canvas data-plot="','" data-xmin="-10" data-xmax="10"></canvas>'],
    ['输入','<label>名称 <input name="title" type="text" placeholder="名称"></label>\n<output data-text="title"></output>\n',''],
    ['下拉','<label>倍率 <select name="k"><option value="1">一倍</option><option value="2">两倍</option></select></label>\n',''],
    ['开关','<label>显示 <input name="on" type="checkbox" data-ui="switch" checked></label>\n<div data-show="on">','</div>'],
    ['分栏','<section data-layout="grid">\n','\n</section>'],
    ['按钮','<button data-set="a" data-value="a+1">增加</button> <button>复位</button>\n',''],
    ['示例',sample,'']
  ]
};
let panel, draft, timer, ticket=0;
const targets=new Set();
function capture(pos) {
  const view=Writer.view;
  const source=Preview.sourceSelection();
  if(Preview.shown && !source)Preview.set(false);
  const range=source||view.state.selection.main;
  const target={view,chapter:Writer.chapter,from:pos??range.from,to:pos??range.to,input:source?.input};
  targets.add(target);
  return target;
}
function track(update){
  if(!update.docChanged)return;
  for(const t of targets){
    if(t.view!==update.view||t.chapter!==Writer.chapter)continue;
    if(t.from<t.to&&update.changes.touchesRange(t.from,t.to))t.conflict=true;
    t.from=update.changes.mapPos(t.from,1);
    t.to=Math.max(t.from,update.changes.mapPos(t.to,-1));
  }
}
function put(t,value,select=null) {
  targets.delete(t);
  if(!t || Writer.chapter!==t.chapter || Writer.view!==t.view){App.toast('章节已切换');return false;}
  if(t.conflict){App.toast('选区已更新，请重新选择');return false;}
  const inSource=Preview.shown && t.input?.isConnected;
  if(Preview.shown && !inSource)Preview.set(false);
  const {from,to,view}=t;
  const selection=select?{anchor:from+select[0],head:from+select[1]}:{anchor:from+value.length};
  view.dispatch({changes:{from,to,insert:value},selection,scrollIntoView:true,userEvent:'input'});
  if(inSource)t.input.focus();else view.focus();
  return true;
}
function wrap(left,right) {
  const t=capture(), selected=t.view.state.sliceDoc(t.from,t.to);
  if(selected.startsWith(left)&&selected.endsWith(right)&&selected.length>=left.length+right.length){
    const raw=selected.slice(left.length,-right.length);
    put(t,raw,[0,raw.length]);
  } else put(t,left+selected+right,[left.length,left.length+selected.length]);
  return true;
}
let leaving;
function close(){
  clearTimeout(timer);ticket++;
  if(panel){
    const last=leaving=panel;
    UI.closeSurface(last,()=>{forgetPictures(last);last.remove();if(leaving===last)leaving=null;});
  }
  targets.delete(draft);
  panel=draft=null;
}
function assistant(mode='Markdown'){
  if(panel){close();return;}
  if(leaving){UI.stopSurface(leaving);forgetPictures(leaving);leaving.remove();leaving=null;}
  draft=capture();
  const target=draft;
  let raw=target.view.state.sliceDoc(target.from,target.to);
  if(raw.length>64000){App.toast('选区过长');close();return;}
  const match=/^\s*(\$\$?)([\s\S]*?)\1\s*$/.exec(raw);
  const html=/^(`{3,}|~{3,})(?:html|widget|quinternion)\s*\n([\s\S]*)\n\1$/i.exec(raw);
  const inline=/^<widget>([\s\S]*)<\/widget>$/.exec(raw);
  if(match){raw=match[2].trim();mode='LaTeX';}
  if(html||inline){raw=html?.[2]??inline[1];mode='HTML';}
  const el=panel=document.createElement('section');
  el.className='composer';el.setAttribute('role','dialog');el.setAttribute('aria-label','编辑器');
  el.innerHTML='<header><span class="handle">'+N.icon('grip')+'</span><div class="segmented">'+
    Object.keys(snippets).map(k=>'<button type="button" data-lang="'+k+'">'+k+'</button>').join('')+
    '</div><button class="icon-button" aria-label="关闭">'+N.icon('close')+'</button></header>'+
    '<div class="snippet-keys"></div><textarea spellcheck="false" aria-label="源码" placeholder="源码"></textarea>'+
    '<div class="snippet-preview" aria-label="预览"></div><footer><label><input type="checkbox"> 独行</label>'+
    '<button class="button" id="snippet-retarget" hidden>重选</button><button class="button primary" id="snippet-add">插入</button></footer>';
  document.body.append(el);
  const $=s=>el.querySelector(s), input=$('textarea'), output=$('.snippet-preview'), block=$('input');
  input.value=raw;block.checked=match?.[1]==='$$';
  function value(){
    const text=input.value;
    if(mode==='LaTeX')return block.checked?'$$\n'+text+'\n$$':'$'+text+'$';
    if(mode==='HTML')return block.checked?fence+'html\n'+text+'\n'+fence:'<widget>'+text+'</widget>';
    return text;
  }
  function update(){
    clearTimeout(timer);
    const id=++ticket;
    $('#snippet-add').disabled=!input.value.trim();
    timer=setTimeout(async()=>{
      try{
        const html=await fragment(value());
        if(id===ticket&&el.isConnected){
          paint(output,html);
        }
      }catch{if(id===ticket)output.textContent='无法预览';}
    },105);
  }
  function switchTo(key){
    mode=key;
    for(const b of el.querySelectorAll('[data-lang]'))b.classList.toggle('active',b.dataset.lang===key);
    $('label').hidden=mode==='Markdown';
    if(mode==='HTML')block.checked=!inline;
    const keys=$('.snippet-keys');keys.replaceChildren();
    for(const [label,left,right] of snippets[key]){
      const b=document.createElement('button');
      b.textContent=label;
      b.onpointerdown=e=>e.preventDefault();
      b.onclick=()=>{
        const {selectionStart:a,selectionEnd:z}=input;
        const picked=input.value.slice(a,z);
        const content=left+picked+right;
        input.setRangeText(content,a,z,'end');
        if(right)input.setSelectionRange(a+left.length,a+left.length+picked.length);
        input.focus();update();
      };
      keys.append(b);
    }
    update();
  }
  el.querySelectorAll('[data-lang]').forEach(b=>b.onclick=()=>{
    if(mode!==b.dataset.lang)UI.resizeHeight(el,()=>switchTo(b.dataset.lang));
    input.focus({preventScroll:true});
  });
  $('header button.icon-button').onclick=()=>{close();if(!Preview.shown)Writer.focus();};
  input.oninput=block.onchange=update;
  $('#snippet-add').onclick=()=>{
    let text=value();
    if(block.checked&&mode!=='Markdown'){
      const doc=draft.view.state.doc;
      if(doc.lineAt(draft.from).from!==draft.from)text='\n\n'+text;
      if(doc.lineAt(draft.to).to!==draft.to)text+='\n\n';
    }
    if(put(draft,text))close();
    else $('#snippet-retarget').hidden=false;
  };
  $('#snippet-retarget').onclick=()=>{targets.delete(draft);draft=capture();$('#snippet-retarget').hidden=true;};
  el.onkeydown=e=>{
    e.stopPropagation();
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))$('#snippet-add').click();
  };
  const bar=$('header');
  bar.onpointerdown=e=>{
    if(e.target.closest('button'))return;
    UI.stopSurface(el);
    const r=el.getBoundingClientRect(),dx=e.clientX-r.left,dy=e.clientY-r.top;
    bar.setPointerCapture(e.pointerId);
    bar.onpointermove=event=>{
      if(!bar.hasPointerCapture(event.pointerId))return;
      el.style.left=N.clamp(event.clientX-dx,5,innerWidth-r.width-5)+'px';
      el.style.top=N.clamp(event.clientY-dy,5,innerHeight-r.height-5)+'px';
      el.style.bottom=el.style.right='auto';
    };
    bar.onlostpointercapture=()=>{bar.onpointermove=null;};
  };
  switchTo(mode);UI.openSurface(el);input.focus();input.select();
}
function showGallery(){App.browse('images');}
async function file(file,at){
  const t=capture(at);
  try{App.toast('上传中');const code=await upload(file);if(put(t,code))App.toast('已插入');}
  catch(e){App.toast(e.message||'上传失败');}
  finally{targets.delete(t);}
}
function toggleMap(){Writer.view?.plugin(overview)?.toggle();}
function mount(){
  close();
  const bar=document.querySelector('[data-pane=write] .pane-bar');
  if(!bar)return;
  for(const b of bar.querySelectorAll('[data-command]'))b.onclick=e=>{
    const cmd=b.dataset.command;
    if(cmd==='local')Preview.local();
    if(cmd==='map')toggleMap();
    if(cmd==='compose')assistant();
    if(cmd==='image')showGallery();
    if(cmd==='more')UI.context(e,[
      ...(bar.clientWidth<=315?[{label:'查找',icon:'search',run:()=>App.actions.find()}]:[]),
      {label:'图床',icon:'image',run:showGallery},
      {label:'缩略图',icon:'overview',run:toggleMap},
      ...['context','history','export','focus'].map((name,i)=>({label:['关联','历史','导出','专注'][i],
        icon:['link','history','download','focus'][i],run:()=>App.actions[name]()}))
    ]);
  };
}
function controls(){
  const icon=(cmd,title,ico)=>'<button type="button" class="icon-button cmd-'+cmd+'" data-command="'+cmd+'" data-tip="'+title+'" aria-label="'+title+'">'+N.icon(ico)+'</button>';
  return icon('local','局部','partial')+icon('compose','编辑器','formula')+icon('image','图床','image')+
    icon('map','缩略图','overview')+icon('more','更多','more');
}
document.addEventListener('keydown',e=>{
  if(panel && e.key==='Escape'&&!e.isComposing&&!document.querySelector('.modal')&&!UI.menuOpen){e.stopImmediatePropagation();e.preventDefault();close();Writer.focus();}
},true);
window.addEventListener('resize',()=>{
  if(panel){for(const prop of ['top','left','right','bottom'])panel.style[prop]='';}
});
export const Composer={mount,controls,close,track,file,wrap,assistant,get open(){return !!panel;}};
