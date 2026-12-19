import {fragment} from './fragments.js';

// Keep stable blocks in place while streaming. Their selections and horizontal
// scroll offsets should survive updates to the last paragraph.
function patch(node,html,sources,cite){
  const template=document.createElement('template');
  template.innerHTML=html;
  const next=template.content;
  for(const link of next.querySelectorAll('[data-cite]')){
    const source=sources[Number(link.dataset.cite)];
    if(!source)continue;
    const button=document.createElement('button');
    button.type='button';button.className='agent-cite';button.title=source.entry?.name||source.url;
    if(source.entry){
      button.classList.add('agent-file-cite');
      button.innerHTML=N.icon('file');
    }
    button.append(...link.childNodes);
    button.onclick=()=>cite(source.url);
    link.replaceWith(button);
  }
  let old=node.firstChild;
  while(old&&old.isEqualNode(next.firstChild)){
    old=old.nextSibling;
    next.firstChild.remove();
  }
  while(old){const stale=old;old=old.nextSibling;stale.remove();}
  node.append(next);
}

// At most one in-flight fragment and one pending snapshot per reply. A final
// answer takes priority over preview frames, including when a stream stops.
export function replyView(node,{alive,follow,scroll,cite}){
  let busy=false,timer,pending,nextAt=0,last;
  function schedule(){
    if(busy||!pending)return;
    const wait=pending.final?0:nextAt-performance.now();
    if(wait>0){
      timer??=setTimeout(()=>{timer=null;render();},wait);
    }else{
      clearTimeout(timer);timer=null;render();
    }
  }
  async function render(){
    if(!alive())return;
    busy=true;
    const {text,sources,final}=pending;
    pending=null;
    nextAt=performance.now()+Math.min(360,75+text.length/95);
    let html;
    try{
      html=text?await fragment(text,false,sources.map(s=>s.url)):'';
    }catch{} // A failed worker should still leave a readable message.
    if(alive()&&!pending?.final){
      const pinned=follow();
      node.classList.toggle('plain',html==null);
      if(html==null)node.textContent=text;
      else patch(node,html,sources,cite);
      if(pinned)scroll();
    }
    busy=false;
    if(final)last=null;
    schedule();
  }
  return (text,sources)=>{
    const final=sources!=null;
    if(!final&&last===text)return;
    last=text;
    pending={text,sources:sources||[],final};
    schedule();
  };
}
