import {ViewPlugin} from '@codemirror/view';
const pref='quinternion-minimap';
// setState tears down view plugins even when the pane itself is unchanged.
// Reattach the same canvas, observers and input handlers within this turn.
const attached = new WeakMap();
class Overview {
  constructor(view){
    const prior=attached.get(view);
    if(prior){
      prior.detached=false;
      prior.refresh();
      return prior;
    }
    this.view=view;
    this.host=view.dom.closest('.pane-content');
    this.preview=document.getElementById('rendered');
    if(!this.host||!this.preview)return;
    attached.set(view,this);
    const root=this.root=document.createElement('div');
    root.className='book-map';
    root.setAttribute('role','scrollbar');root.setAttribute('aria-label','缩略图');
    root.setAttribute('aria-valuemin','0');root.setAttribute('aria-valuemax','100');
    root.setAttribute('aria-controls','editor');root.tabIndex=0;
    const canvas=this.canvas=document.createElement('canvas');
    const thumb=this.thumb=document.createElement('i');
    root.append(canvas,thumb);
    this.host.append(root);
    const saved=localStorage.getItem(pref);
    this.enabled=saved==null?!window.QuinternionAndroid:saved==='yes';
    const scroll=()=>Preview.shown?this.preview:view.scrollDOM;
    this.scroll=()=>{
      if(!this.enabled||this.frame)return;
      this.frame=requestAnimationFrame(()=>{
        this.frame=0;
        if(!root.isConnected)return;
        root.setAttribute('aria-controls',Preview.shown?'rendered':'editor');
        const scroller=scroll(),total=scroller.scrollHeight;
        const h=this.trackHeight||root.clientHeight;
        thumb.hidden=total<=scroller.clientHeight+1;
        const height=Math.max(15,Math.min(h,h*scroller.clientHeight/Math.max(1,total)));
        const ratio=scroller.scrollTop/Math.max(1,total-scroller.clientHeight);
        thumb.style.height=height+'px';
        thumb.style.transform='translateY('+Math.round(Math.max(0,h-height)*ratio)+'px)';
        root.setAttribute('aria-valuenow',Math.round(100*ratio));
      });
    };
    this.refresh=()=>{
      clearTimeout(this.timer);
      this.timer=setTimeout(()=>this.draw(),70);
      this.scroll();
    };
    const jump=e=>{
      const rect=root.getBoundingClientRect(),s=scroll();
      const height=thumb.offsetHeight;
      const ratio=N.clamp((e.clientY-rect.top-this.shift)/Math.max(1,(this.trackHeight||rect.height)-height),0,1);
      s.scrollTop=(s.scrollHeight-s.clientHeight)*ratio;
    };
    root.onpointerdown=e=>{
      if(e.button!==0)return;
      e.preventDefault();root.setPointerCapture(e.pointerId);
      this.shift=e.target===thumb?e.clientY-thumb.getBoundingClientRect().top:thumb.offsetHeight/2;
      root.classList.add('dragging');jump(e);
    };
    root.onpointermove=e=>{if(root.hasPointerCapture(e.pointerId))jump(e)};
    root.onlostpointercapture=()=>root.classList.remove('dragging');
    root.onkeydown=e=>{
      const s=scroll();
      const pos={Home:0,End:s.scrollHeight,PageUp:s.scrollTop-s.clientHeight,PageDown:s.scrollTop+s.clientHeight,
        ArrowUp:s.scrollTop-50,ArrowDown:s.scrollTop+50}[e.key];
      if(pos!=null){e.preventDefault();s.scrollTop=pos;}
    };
    root.onwheel=e=>{e.preventDefault();scroll().scrollTop+=e.deltaY};
    this.observe=new ResizeObserver(this.refresh);
    this.observe.observe(root);this.observe.observe(view.scrollDOM);
    this.mutations=new MutationObserver(this.scroll);
    this.mutations.observe(this.preview,{childList:true,subtree:true});
    this.theme=new MutationObserver(this.refresh);
    this.theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','style']});
    this.preview.addEventListener('scroll',this.scroll,{passive:true});
    view.scrollDOM.addEventListener('scroll',this.scroll,{passive:true});
    this.writer=view.dom.parentElement;
    this.writer.addEventListener('modechange',this.refresh);
    this.show();
  }
  show(){
    this.root.hidden=!this.enabled;
    this.host.classList.toggle('has-minimap',this.enabled);
    this.host.closest('.dock-pane').querySelector('[data-command=map]')?.setAttribute('aria-pressed',String(this.enabled));
    this.refresh();
  }
  toggle(){
    this.enabled=!this.enabled;
    window.Preferences?.set('editor.minimap',this.enabled);
    localStorage.setItem(pref,this.enabled?'yes':'no');window.UserSettings?.changed();
    this.show();
  }
  draw(){
    if(!this.enabled||!this.root?.isConnected)return;
    const {doc}=this.view.state,c=this.canvas,w=c.clientWidth,h=c.clientHeight;
    if(!w||!h)return;
    c.width=w*2;c.height=h*2;
    const ctx=c.getContext('2d');ctx.scale(2,2);
    ctx.fillStyle=getComputedStyle(this.root).color;
    const wrap=Math.max(24,Math.round(this.view.scrollDOM.clientWidth/(parseFloat(getComputedStyle(this.view.scrollDOM).fontSize)||16)));
    const rows=Math.min(960,Math.ceil(h/2),Math.max(doc.lines,Math.ceil(doc.length/wrap)));
    const step=Math.min(3,(h-3)/rows);
    this.trackHeight=Math.max(15,Math.min(h,Math.ceil(rows*step)+3));
    const long=doc.length>doc.lines*wrap*1.6;
    for(let i=0;i<rows;i++){
      const offset=Math.floor(i*doc.length/rows);
      const line=long?doc.lineAt(offset):doc.line(1+Math.floor(i*doc.lines/rows));
      const start=long?offset:line.from;
      const sample=doc.sliceString(start,Math.min(line.to,start+100));
      if(!sample.trim())continue;
      const title=/^#{1,6}\s/.test(sample);
      ctx.globalAlpha=title ? .85 : .34;
      const size=Math.min(w-5,Math.ceil(sample.length/Math.min(80,wrap)*(w-5)));
      for(let j=0;j<size;j+=2){
        const code=sample.charCodeAt(Math.floor(j*sample.length/size));
        if(code<=32)continue;
        ctx.fillRect(j+2,2+i*step,code%3===0?1:1.65,title?2:1.3);
      }
    }
    this.scroll();
  }
  update(u){if(u.docChanged||u.geometryChanged)this.refresh?.();}
  destroy(){
    if(!this.root)return;
    this.detached=true;
    queueMicrotask(()=>{if(this.detached && attached.delete(this.view))this.dispose()});
  }
  dispose(){
    clearTimeout(this.timer);cancelAnimationFrame(this.frame);
    this.observe.disconnect();this.mutations.disconnect();this.theme.disconnect();
    this.writer.removeEventListener('modechange',this.refresh);
    this.view.scrollDOM.removeEventListener('scroll',this.scroll);
    this.preview.removeEventListener('scroll',this.scroll);
    this.host.classList.remove('has-minimap');this.root.remove();
  }
}
export const overview=ViewPlugin.fromClass(Overview);
