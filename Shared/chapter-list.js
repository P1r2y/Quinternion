// Keep native controls, focus, dragging and the scroll range on long books.
// A position is a UI index; the storage rank never enters the DOM.
export function chapterList(container,scroller,items,markup,connect,detach){
  if(items.length<=96){
    container.innerHTML=items.map(markup).join('');
    if(connect)Array.from(container.children).forEach((el,i)=>connect(el,items[i]));
    return null;
  }
  const root=document.createElement('div');
  root.className='chapter-window';
  const positions=new Map(items.map((entry,i)=>[entry.item.id,i]));
  const mounted=new Map(),events=new AbortController();
  let height,frame,first=-1,last=-1;
  function measure(){
    height=parseFloat(getComputedStyle(root).getPropertyValue('--step-size'))||80;
    root.style.height=height*items.length+'px';
    first=-1;
    draw();
  }
  function draw(pin){
    const top=Math.max(0,Math.floor(scroller.scrollTop/height)-4);
    const end=Math.min(items.length,top+Math.ceil(scroller.clientHeight/height)+10);
    if(first===top&&last===end&&(pin===undefined||mounted.has(pin)))return;
    first=top;last=end;
    for(const [i,node] of mounted){
      if(i===pin||i>=top&&i<end||node.contains(document.activeElement)||App.ui.drag?.id===items[i].item.id)continue;
      detach?.(node,items[i]);node.remove();mounted.delete(i);
    }
    const add=[];
    for(let i=top;i<end;i++)if(!mounted.has(i))add.push(i);
    if(pin!==undefined&&!mounted.has(pin)&&(pin<top||pin>=end))add.push(pin);
    if(!add.length)return;
    const template=document.createElement('template');
    template.innerHTML=add.map(i=>markup(items[i])).join('');
    for(const i of add){
      const node=template.content.firstElementChild;
      node.style.setProperty('--row-index',i);
      node.setAttribute('aria-posinset',String(i+1));node.setAttribute('aria-setsize',String(items.length));
      let before=root.lastElementChild;
      while(before&&before._chapterIndex>i)before=before.previousElementSibling;
      node._chapterIndex=i;
      root.insertBefore(node,before?before.nextSibling:root.firstChild);
      mounted.set(i,node);connect?.(node,items[i]);
    }
  }
  function schedule(){
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw();});
  }
  container.replaceChildren(root);
  measure();
  scroller.addEventListener('scroll',schedule,{passive:true,signal:events.signal});
  const observer=new ResizeObserver(measure);observer.observe(scroller);
  return {
    reveal(id){
      const i=positions.get(id);
      if(i==null)return null;
      if(!mounted.has(i)){
        scroller.scrollTop=Math.max(0,i*height-(scroller.clientHeight-height)/2);
        draw(i);
      }
      return mounted.get(i);
    },
    destroy(){
      events.abort();observer.disconnect();cancelAnimationFrame(frame);
      if(detach)for(const [i,node] of mounted)detach(node,items[i]);
      mounted.clear();
    }
  };
}
