import {clearLocal, localPreview, mathStyle, paint, fragment} from './fragments.js';
import {forgetPictures} from './pictures.js';
let preview = false,
  worker,
  delay,
  frame,
  observer;
let revision = 0;
let edits=new Map(), mapping=null, lastInput=null, chapter=null, outside=false;
const pendingBlocks=new WeakMap();
// Only update the edited block in the pristine render cache. The live DOM
// also contains widget values and image previews that must stay transient.
function cacheBlock(block,html){
  const group=block.closest('.md-chunk');
  const cached=group&&observer?.fragments.get(group);
  if(!cached)return;
  const copy=document.createElement('template');
  copy.innerHTML=cached;
  const source=copy.content.querySelector('.md-block[data-from="'+block.dataset.from+'"]');
  if(!source)return;
  const button=source.querySelector(':scope > .block-edit');
  source.innerHTML=html;
  if(button)source.append(button);
  observer.fragments.set(group,copy.innerHTML);
}
function track(update) {
  if(!preview || !update.docChanged || chapter!==Writer.chapter)return;
  if(![...edits.values()].some(entry=>entry.writing))outside=true;
  mapping=mapping ? mapping.composeDesc(update.changes.desc) : update.changes.desc;
  for (const range of edits.values()) {
    range.from=update.changes.mapPos(range.from,-1);
    range.to=update.changes.mapPos(range.to,1);
    if (range.writing) continue;
    const value=update.state.sliceDoc(range.from,range.to);
    if (range.input.value===value)continue;
    const {selectionStart,selectionEnd}=range.input;
    range.input.value=value;
    range.input.setSelectionRange(selectionStart,selectionEnd);
    range.resize();
  }
}
function edit(block) {
  if(!block)return;
  return UI.dissolve(block.closest('#rendered'),()=>editBlock(block));
}
function editBlock(block) {
  if (!block?.isConnected || !preview || !Writer.view || chapter!==Writer.chapter ||
      block.closest('[inert]')) return;
  if (edits.has(block)) {
    const entry=edits.get(block);
    edits.delete(block);
    if(!edits.size && outside)draw();
    else entry.close();
    return;
  }
  clearTimeout(delay);
  delay=0;
  const v=Writer.view, doc=v.state.doc, owner=Writer.chapter, stamp=revision;
  let from=Number(block.dataset.from),to=Number(block.dataset.to);
  if (mapping) {from=mapping.mapPos(from,-1);to=mapping.mapPos(to,1);}
  if (from<0 || to<from || to>doc.length) return;
  const input=document.createElement('textarea'),done=document.createElement('button');
  input.className='block-source';input.rows=1;input.value=doc.sliceString(from,to);
  input.setAttribute('aria-label','局部原文');input.spellcheck=false;
  done.className='block-edit';done.innerHTML=N.icon('check');done.title='局部渲染';
  done.setAttribute('aria-label','渲染');
  const resize=()=>{input.style.height='auto';input.style.height=input.scrollHeight+1+'px'};
  const item={from,to,input,resize,close(){
    const painted=UI.awaiting();
    const text=v.state.sliceDoc(item.from,item.to);
    block.classList.remove('editing-source');
    pendingBlocks.set(block,item);
    block.classList.add('repainting');
    block.textContent=text;
    fragment(text).then(html=>{
        if(stamp!==revision||!block.isConnected||edits.has(block)||pendingBlocks.get(block)!==item)return;
        cacheBlock(block,html);
        paint(block,html);done.textContent='原文';done.title='局部原文';done.setAttribute('aria-label','局部原文');block.append(done);painted?.();
      }).catch(()=>{
        if(block.isConnected&&pendingBlocks.get(block)===item){
          cacheBlock(block,N.esc(text));block.append(done);
        }
      }).finally(()=>{
        if(pendingBlocks.get(block)===item){pendingBlocks.delete(block);block.classList.remove('repainting');}
      });
  }};
  pendingBlocks.delete(block);block.classList.remove('repainting');
  edits.set(block,item);
  input.onfocus=()=>{lastInput=item;};
  forgetPictures(block);
  block.classList.add('editing-source');
  block.replaceChildren(input,done);
  resize();input.focus({preventScroll:true});
  input.oninput=()=>{
    if(stamp!==revision || owner!==Writer.chapter || v!==Writer.view ||
        edits.get(block)!==item || !input.isConnected) return;
    const delta=Writer.textEdit(v.state.sliceDoc(item.from,item.to),input.value);
    item.writing=true;
    try {v.dispatch({changes:{from:item.from+delta.from,to:item.from+delta.to,insert:delta.insert},userEvent:'input.type'});}
    finally {item.writing=false;}
    resize();
  };
  input.onkeydown=e=>{
    if(!e.isComposing&&(e.key==='Escape'||(e.ctrlKey&&e.key==='Enter'))){
      e.preventDefault();e.stopPropagation();edit(block);
    }
  };
}
function cancel() {
  clearTimeout(delay);
  delay=0;
  cancelAnimationFrame(frame);
  observer?.disconnect();
  observer = null;
  worker?.terminate();
  worker = null;
  edits.clear();mapping=null;lastInput=null;outside=false;
  forgetPictures(document.getElementById('rendered'));
  revision++;
}
function draw() {
  cancel();
  const panel = document.getElementById('rendered');
  if (!preview || !panel || !Writer.view) return;
  const generation = revision;
  const painted=UI.awaiting();
  const switched=chapter!==Writer.chapter;
  const scroll=switched?0:panel.scrollTop;
  // Leave the old viewport intact and inert until a complete replacement
  // is ready. Neither motion preferences nor a slow worker should clear it.
  chapter=Writer.chapter;
  panel.inert=true;
  mathStyle();
  const dense=Writer.view.state?.doc?.lines>1800;
  if (Writer.length > 128000||dense) {
    const fragments = new WeakMap();
    observer = new IntersectionObserver(
      (entries) => {
        if (generation !== revision) return;
        // A rendered chunk can be much taller than its estimate, especially
        // with headings and equations. Anchor the exposed edge across swaps.
        const oldHeight=panel.scrollHeight;
        const bottom=panel.scrollTop>0 && oldHeight-panel.clientHeight-panel.scrollTop<4;
        const viewport=panel.getBoundingClientRect();
        const anchor=[...panel.children].find(child=>child.getBoundingClientRect().bottom>=viewport.top);
        const oldTop=anchor?.getBoundingClientRect().top;
        for(const entry of entries){
          const node=entry.target;
          if(entry.isIntersecting&&!node.childElementCount){
            paint(node,fragments.get(node));
            node.style.minHeight='';
          }else if(!entry.isIntersecting&&node.childElementCount&&!node.querySelector('.editing-source,.repainting,.live-tool')){
            forgetPictures(node);
            node.style.minHeight=node.getBoundingClientRect().height+'px';
            node.replaceChildren();
          }
        }
        if(bottom)panel.scrollTop=panel.scrollHeight;
        else if(anchor&&oldTop!==undefined)panel.scrollTop+=anchor.getBoundingClientRect().top-oldTop;
      },
      { root: panel, rootMargin: '1500px 0px' }
    );
    observer.fragments = fragments;
  }
  const queue = [];
  let first = true,
    done = false,
    scheduled = false;
  panel.setAttribute('aria-busy', 'true');
  function pump() {
    scheduled = false;
    if (generation !== revision) return;
    const start = performance.now(),initial=first;
    while (queue.length && (first || performance.now() - start < 7)) {
      const chunk = queue.shift(),
        group = document.createElement('div');
      group.className = 'md-chunk';
      if (observer) {
        observer.fragments.set(group, chunk.html);
        if(first)paint(group,chunk.html);
        else group.style.minHeight = Math.max(24, chunk.lines * 24, chunk.size * 0.58) + 'px';
      } else paint(group,chunk.html);
      if(first){
        panel.classList.toggle('virtual-preview',!!observer);
        panel.replaceChildren(group);
        first=false;
      }else panel.append(group);
      observer?.observe(group);
    }
    if(initial){
      // An empty chapter sends only the done message.
      if(first){
        panel.classList.remove('virtual-preview');
        panel.replaceChildren();
        first=false;
      }
      // The source remains visible (but inert) until this same paint. Never
      // composite text into a transition layer while switching formats.
      if(panel.hidden){
        const host=document.getElementById('writer');
        host.classList.add('reading');
        panel.hidden=false;
        host.dispatchEvent(new Event('modechange'));
      }
      if(switched)panel.scrollTop=0;
      panel.inert=false;
      if(document.activeElement?.matches('[data-format=render]')||document.activeElement===document.body)
        panel.focus({preventScroll:true});
    }
    if (scroll > panel.scrollTop) panel.scrollTop = scroll;
    if(initial)painted?.();
    if (queue.length) {
      scheduled = true;
      frame = requestAnimationFrame(pump);
    } else if (done) panel.removeAttribute('aria-busy');
  }
  function fail() {
    if (generation !== revision) return;
    set(false);
    App.toast('渲染失败');
  }
  try {
    worker = new Worker('assets/render-worker.js'+(Locale.en?'?en':''));
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (generation !== revision) return;
      if (data.error) {
        fail();
        return;
      }
      if (data.done) {
        done = true;
        worker.terminate();
        worker = null;
      } else queue.push(data);
      // A view transition suspends animation frames until its update
      // resolves. Materialize the first chunk directly, then resume batching.
      if(first&&(switched||painted)){pump();return;}
      if (!scheduled) {
        scheduled = true;
        frame = requestAnimationFrame(pump);
      }
    };
    // All block offsets address CodeMirror's LF-only document, even when
    // a chapter restored from an older backup still carries Windows CRLF.
    const text=Writer.chapter.text;
    const source=text.includes('\r')?Writer.view.state.doc.toString():text;
    worker.postMessage(dense?{source,dense:true}:source);
  } catch {
    fail();
  }
}
function set(value) {
  const host = document.getElementById('writer'),
    panel = document.getElementById('rendered');
  if (!host || !panel) return;
  if(value && !preview && App.ui.find)App.actions.find();
  clearLocal();
  if(!value&&!preview){Writer.focus();return;}
  preview = value;
  // Keep CodeMirror measured while reading. A hidden (display:none) editor
  // loses its viewport and can paint an empty frame on long chapters.
  host.inert = value;
  Writer.selectionStatus();
  for (const button of document.querySelectorAll('[data-format]')) {
    const active = (button.dataset.format === 'render') === value;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  const toggle=document.querySelector('[data-command="local"]');
  if(toggle) {
    toggle.dataset.tip=value?'局部原文':'局部渲染';
    toggle.setAttribute('aria-label',toggle.dataset.tip);
  }
  if (value) {
    draw();
    return;
  }
  cancel();
  chapter=null;
  host.classList.remove('reading');
  panel.hidden=true;
  panel.inert=false;
  panel.replaceChildren();
  panel.removeAttribute('aria-busy');
  host.dispatchEvent(new Event('modechange'));
  Writer.resize();
  Writer.focus();
}
function mount() {
  const view = document.getElementById('writer');
  if (!view) return;
  for (const button of document.querySelectorAll('[data-format]'))
    button.onclick=()=>{
      const value=button.dataset.format==='render';
      UI.finishTurn();
      if(value===preview)return;
      set(value);
    };
  const panel=document.getElementById('rendered');
  panel.onclick=e=>{
    const block=e.target.closest('.md-block');
    if(e.target.closest('.block-edit'))edit(block);
    else if(block&&!e.target.closest('input,select,button,.html-tool,textarea')) {
      panel.querySelector('.picked')?.classList.remove('picked');
      block.classList.add('picked');
    }
  };
  panel.ondblclick=e=>{
    if(!e.target.closest('input,select,button,.html-tool,textarea'))edit(e.target.closest('.md-block'));
  };
  if (preview) set(true);
}
function changed() {
  if (preview && !edits.size && outside) {
    clearTimeout(delay);
    delay = setTimeout(draw, 140);
  }
}
export const Preview = {
  track,
  sourceSelection(){
    if(!preview || !lastInput?.input.isConnected || ![...edits.values()].includes(lastInput))return null;
    const {input,from}=lastInput;
    return {input,from:from+input.selectionStart,to:from+input.selectionEnd};
  },
  local(){
    if(!preview)return UI.dissolve(document.getElementById('writer'),localPreview);
    const panel=document.getElementById('rendered');
    const focus=panel.querySelector('.editing-source:focus-within,.picked');
    const y=panel.getBoundingClientRect().top;
    edit(focus||[...panel.querySelectorAll('.md-block')].find(block=>block.getBoundingClientRect().bottom>y));
  },
  mount,
  changed,
  cancel,
  set,
  get shown() {
    return preview;
  },
};
