import {StateField, StateEffect} from '@codemirror/state';
import {Decoration, EditorView, WidgetType} from '@codemirror/view';
import {widgets} from './widgets.js';
import {pictures,forgetPictures} from './pictures.js';

let renderer,sequence=0,idle;
const tasks=new Map();
function shutdown() {
  renderer?.terminate();renderer=null;
  for(const {reject} of tasks.values())reject(Error('渲染失败'));
  tasks.clear();
}
export function mathStyle() {
  if(document.getElementById('math-style'))return;
  const link=document.createElement('link');
  link.id='math-style';link.rel='stylesheet';link.href='assets/katex.css';
  document.head.append(link);
}
export function paint(root,html){
  forgetPictures(root);
  root.innerHTML=html;
  widgets(root);
  pictures(root);
}
export function fragment(source,inline=false,agentSources) {
  mathStyle();
  if(!renderer){
    renderer=new Worker('assets/render-worker.js'+(Locale.en?'?en':''));
    renderer.onmessage=({data})=>{
      const task=tasks.get(data.id);
      if(!task)return;
      tasks.delete(data.id);
      if(data.error)task.reject(Error('渲染失败'));else task.resolve(data.html);
      if(!tasks.size)idle=setTimeout(shutdown,20000);
    };
    renderer.onerror=shutdown;
  }
  clearTimeout(idle);
  return new Promise((resolve,reject)=>{
    const id=++sequence;
    tasks.set(id,{resolve,reject});
    renderer.postMessage({id,source,inline,agentSources});
  });
}
const change=StateEffect.define();
let serial=0;
class InlinePreview extends WidgetType {
  constructor(key,source,block) {super();this.key=key;this.source=source;this.block=block;}
  eq(other){return other.key===this.key;}
  toDOM(view) {
    const el=document.createElement(this.block?'div':'span');
    el.className='local-preview'+(this.block?' block':'');
    const edit=document.createElement('button'),content=document.createElement(this.block?'div':'span');
    edit.type='button';edit.className='local-edit';edit.title='恢复原文';edit.setAttribute('aria-label','恢复原文');
    edit.innerHTML=N.icon('pen');
    edit.onclick=()=>{
      const range=view.state.field(localField).list.find(x=>x.widget===this);
      if(!range)return;
      UI.dissolve(view.dom.parentElement,()=>{
        if(view!==Writer.view)return;
        view.dispatch({effects:change.of(this.key),selection:{anchor:range.from,head:range.to}});
        view.focus();
      });
    };
    el.append(content,edit);
    const painted=UI.awaiting();
    content.textContent='…';
    fragment(this.source,!this.block).then(html=>{
      if(!el.isConnected)return;
      paint(content,html);
      view.requestMeasure();painted?.();
      if(this.locate){
        this.locate=false;
        el.classList.add('picture-target');
        const image=content.querySelector('img[data-picture]');
        const top=view.scrollDOM.scrollTop,until=performance.now()+2500;
        const center=()=>requestAnimationFrame(()=>{
          if(!el.isConnected||performance.now()>until||Math.abs(view.scrollDOM.scrollTop-top)>view.scrollDOM.clientHeight)return;
          el.scrollIntoView({block:'center',inline:'nearest'});
        });
        if(image?.naturalWidth)center();
        else image?.addEventListener('load',center,{once:true});
      }
    }).catch(()=>{content.textContent=this.source;});
    el.ondblclick=e=>{if(!e.target.closest('input,select,button,.live-tool'))edit.click()};
    return el;
  }
  destroy(dom){forgetPictures(dom);}
}
function build(list){
  return {list,decos:Decoration.set(list.map(({widget,from,to})=>
    Decoration.replace({widget,block:widget.block,inclusive:false}).range(from,to)),true)};
}
export const localField=StateField.define({
  create:()=>build([]),
  update(value,tr){
    let list=value.list;
    if(list.length && tr.docChanged)list=list.filter(x=>!tr.changes.touchesRange(x.from,x.to))
      .map(x=>({...x,from:tr.changes.mapPos(x.from,1),to:tr.changes.mapPos(x.to,-1)}));
    for(const effect of tr.effects)if(effect.is(change)){
      const next=effect.value;
      if(!next)list=[];
      else if(typeof next==='number')list=list.filter(x=>x.widget.key!==next);
      else list=list.filter(x=>x.to<next.from||x.from>next.to).concat(next);
    }
    return list===value.list?value:build(list);
  },
  provide:field=>[EditorView.decorations.from(field,v=>v.decos),EditorView.atomicRanges.of(v=>v.state.field(field).decos)],
});
export function clearLocal(){
  const view=Writer.view;
  if(view?.state.field(localField).list.length)view.dispatch({effects:change.of(null)});
}
export function revealRange(state,from,to) {
  return state.field(localField).list.filter(x=>x.from<to && x.to>from).map(x=>change.of(x.widget.key));
}
export function localPreview(locate=false){
  const v=Writer.view;
  if(!v||Preview.shown)return;
  const {doc,selection}=v.state;
  let {from,to}=selection.main;
  const old=v.state.field(localField).list.find(x=>x.from<=from&&x.to>=to);
  if(old){v.dispatch({effects:change.of(old.widget.key)});v.focus();return;}
  const first=doc.lineAt(from);
  if(from===to){
    let a=first.number,b=a;
    while(a>1&&first.number-a<400&&doc.line(a-1).text.trim())a--;
    while(b<doc.lines&&b-first.number<400&&doc.line(b+1).text.trim())b++;
    from=doc.line(a).from;to=doc.line(b).to;
  }
  if(from===to){App.toast('请选择正文');return;}
  if(to>from && doc.lineAt(to).from===to)to--;
  const block=doc.lineAt(from).number!==doc.lineAt(to).number ||
    (doc.lineAt(from).from===from && doc.lineAt(to).to===to);
  if(block){from=doc.lineAt(from).from;to=doc.lineAt(to).to;}
  if(to<=from)return;
  if(to-from>128000){App.toast('选区过长，请用整章渲染');return;}
  const widget=new InlinePreview(++serial,doc.sliceString(from,to),block);
  widget.locate=locate===true;
  v.dispatch({effects:change.of({widget,from,to}),selection:{anchor:to}});
}
