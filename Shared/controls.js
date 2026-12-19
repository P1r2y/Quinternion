// Controls keep the value, validation and events on the original form field.
// Only open the floating surface on demand. Never observe the editor subtree.
const faces = new WeakMap();
const longChoices = new WeakMap();
let menu,departing;
function node(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  if (tag === 'button') el.type = 'button';
  return el;
}
function iconButton(label,icon,click) {
  const b=node('button','icon-button');
  b.setAttribute('aria-label', label);
  b.innerHTML=N.icon(icon);
  b.onclick=click;
  return b;
}
function close(refocus=false) {
  if (!menu) return false;
  const {panel,button,abort,observer}=menu;
  menu=null;
  abort.abort();
  observer.disconnect();
  panel.setAttribute('aria-hidden','true');panel.removeAttribute('id');
  departing=panel;
  UI.closeSurface(panel,()=>{panel.remove();if(departing===panel)departing=null;},
    {compact:true,offset:panel.dataset.up==='true'?3:-3});
  button.setAttribute('aria-expanded','false');
  button.removeAttribute('aria-controls');
  button.removeAttribute('aria-activedescendant');
  if(refocus && button.isConnected) button.focus({preventScroll:true});
  return true;
}
function change(field,value) {
  close();
  if (field.value!==value) {
    field.value=value;
    field.dispatchEvent(new Event('input',{bubbles:true}));
    field.dispatchEvent(new Event('change',{bubbles:true}));
    sync(field);
  }
  // Changing boards and maps rebuilds the toolbar synchronously.
  const target=field.isConnected?field:document.getElementById(field.id);
  faces.get(target)?.focus({preventScroll:true});
}
function sync(field) {
  if(!field)return;
  if(field.type==='range'){
    const min=Number(field.min)||0,max=field.max===''?100:Number(field.max);
    const t=max>min?(field.valueAsNumber-min)/(max-min):0;
    field.style.setProperty('--fill',(100*t).toFixed(2)+'%');
    return;
  }
  const b=faces.get(field);
  if(!b)return;
  if(b.classList.contains('tool-segments')){
    for(const [i,btn] of [...b.children].entries()){
      const selected=i===field.selectedIndex;
      btn.setAttribute('aria-checked',String(selected));
      btn.tabIndex=selected?0:-1;
    }
    return;
  }
  if(field.type==='color'){
    b.style.setProperty('--shade',field.value);
    b.classList.toggle('selected',field.classList.contains('selected'));
    return;
  }
  const select=field.localName==='select';
  const value=select?field.options[field.selectedIndex]?.text:field.value;
  b.disabled=field.disabled || (select&&!field.length);
  b.firstChild.textContent=value || (select?'未命名':'日期');
  b.setAttribute('aria-label',field.getAttribute('aria-label')+'  '+(value||''));
}
function position() {
  if(!menu)return;
  const {panel,button}=menu;
  if(!button.isConnected){close();return;}
  const r=button.getBoundingClientRect(), pad=8;
  const vp=window.visualViewport;
  const w=vp?.width||innerWidth,h=vp?.height||innerHeight;
  const above=r.top,below=h-r.bottom;
  const up=below<Math.min(panel.scrollHeight+16,304) && above>below;
  panel.dataset.up=String(up);
  const height=Math.max(86,(up?above:below)-pad-6);
  const width=Math.min(w-2*pad,Math.max(r.width,menu.width));
  Object.assign(panel.style,{
    width:width+'px',left:Math.max(pad,Math.min(r.left,w-width-pad))+'px',
    maxHeight:Math.min(304,height)+'px',transformOrigin:up?'bottom':'top',
    top:up?'auto':Math.max(pad,Math.min(r.bottom+5,h-94))+'px',
    bottom:up?Math.max(pad,h-r.top+5)+'px':'auto',
  });
}
// Large story calendars keep just the current option in the native select.
// The chooser searches the model and mounts one page at a time.
function searchable(field,button,panel,source){
  menu.width=310;
  panel.classList.add('story-options');
  const search=node('input','pick-search'),rows=node('div','pick-results');
  search.type='search';search.placeholder='搜索';search.setAttribute('aria-label',field.getAttribute('aria-label'));
  rows.setAttribute('role','listbox');
  const nav=node('div','story-pages'),back=iconButton('上一页','left',()=>draw(page-1)),next=iconButton('下一页','chevron',()=>draw(page+1)),count=node('span');
  nav.append(back,count,next);panel.append(search,rows,nav);
  const choices=source();
  let filtered=choices,page=0,point=-1;
  const size=30;
  function choose(item){
    if(!item)return;
    const [value,text]=item;
    if(value!==field.value)field.add(new Option(text,value));
    change(field,value);
    if(field.isConnected)for(const option of [...field.options])if(!option.selected)option.remove();
  }
  function mark(i){
    rows.children[point]?.classList.remove('pointed');
    point=i;
    const opt=rows.children[point];
    if(opt){opt.classList.add('pointed');opt.scrollIntoView({block:'nearest'});}
  }
  function draw(n){
    page=n;point=-1;
    const first=n*size;
    rows.replaceChildren();rows.scrollTop=0;
    for(const entry of filtered.slice(first,first+size)){
      const option=node('button','pick-option',entry[1]);
      option.setAttribute('role','option');
      option.setAttribute('aria-selected',String(entry[0]===field.value));
      option.onclick=()=>choose(entry);
      rows.append(option);
    }
    if(!filtered.length)rows.textContent='无结果';
    back.disabled=!n;next.disabled=first+size>=filtered.length;
    count.textContent=(n+1)+' / '+Math.max(1,Math.ceil(filtered.length/size));
    nav.hidden=filtered.length<=size;
  }
  search.oninput=()=>{
    const text=search.value.trim().toLowerCase();
    filtered=text?choices.filter(([,label])=>label.toLowerCase().includes(text)):choices;
    draw(0);position();
  };
  menu.keys=e=>{
    if(e.key==='Enter'){choose(filtered[page*size+Math.max(point,0)]);return true;}
    if(!['ArrowUp','ArrowDown'].includes(e.key))return false;
    if(e.key==='ArrowDown'&&point===rows.children.length-1&&!next.disabled){draw(page+1);mark(0);}
    else if(e.key==='ArrowUp'&&point<=0&&!back.disabled){draw(page-1);mark(rows.children.length-1);}
    else mark(N.clamp(point+(e.key==='ArrowDown'?1:-1),0,rows.children.length-1));
    return true;
  };
  const at=Math.max(0,choices.findIndex(([value])=>value===field.value));
  draw(Math.floor(at/size));
  return ()=>{search.focus({preventScroll:true});mark(at%size);};
}
function list(field,button,panel) {
  const source=longChoices.get(field);
  if(source)return searchable(field,button,panel,source);
  panel.setAttribute('role','listbox');
  menu.width=field.id==='font-family'||field.id==='ui-font'?244:156;
  if(['agent-model-choice','agent-default','agent-stats-model'].includes(field.id)){
    menu.width=258;panel.classList.add('agent-options');
  }
  if(field.id==='story-line'||field.id==='item-line'){
    menu.width=310;panel.classList.add('story-names');
  }
  if(field.closest('.live-tool')){
    const style=getComputedStyle(button);
    panel.style.fontFamily=style.fontFamily;panel.style.fontSize=style.fontSize;
    menu.width=Math.max(156,12*parseFloat(style.fontSize));
    panel.classList.add('tool-options');
  }
  let index=field.selectedIndex, typed='', last=0;
  const options=field.options;
  for (let i=0;i<options.length;i++) {
    const item=node('div','pick-option');
    item.id='quinternion-opt-'+i;
    item.dataset.index=i;
    item.setAttribute('role','option');
    item.setAttribute('aria-selected',String(i===index));
    if(i===index)item.innerHTML=N.icon('check');
    const text=node('span',null,options[i].text);
    item.prepend(text);
    if(panel.classList.contains('agent-options'))item.title=options[i].value||text.textContent;
    panel.append(item);
  }
  function highlight(next,scroll=true){
    panel.children[index]?.classList.remove('pointed');
    index=N.clamp(next,0,options.length-1);
    const item=panel.children[index];
    if(!item)return;
    item.classList.add('pointed');
    button.setAttribute('aria-activedescendant',item.id);
    if(scroll)item.scrollIntoView({block:'nearest'});
  }
  panel.onpointermove=e=>{
    if(e.pointerType!=='mouse')return;
    const item=e.target.closest('.pick-option');
    if(item)highlight(+item.dataset.index,false);
  };
  panel.onmousedown=e=>e.preventDefault();
  panel.onclick=e=>{
    const item=e.target.closest('.pick-option');
    if(item)change(field,options[+item.dataset.index].value);
  };
  menu.keys=e=>{
    const key=e.key;
    if(key==='Enter'||key===' ')change(field,options[index].value);
    else if(key==='Home')highlight(0);
    else if(key==='End')highlight(options.length-1);
    else if(key==='ArrowDown'||key==='ArrowUp')highlight(index+(key==='ArrowDown'?1:-1));
    else if(key==='PageDown'||key==='PageUp')highlight(index+(key==='PageDown'?7:-7));
    else if(key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
      const now=performance.now();
      typed=(now-last>700?'':typed)+key.toLocaleLowerCase();
      last=now;
      for(let i=0;i<options.length;i++){
        if(options[i].text.toLocaleLowerCase().startsWith(typed)){highlight(i);break;}
      }
    }else return false;
    return true;
  };
  return ()=>highlight(index);
}
function dates(field,button,panel) {
  menu.width=254;
  const monthOnly=field.type==='month';
  const initial=field.value||N.dayKey();
  let [y,m]=initial.split('-').map(Number);
  const pad=n=>String(n).padStart(2,'0');
  const head=node('div','date-head'),year=node('input'),label=node('span'),grid=node('div','date-grid');
  const prev=iconButton('上一页','left',()=>step(-1));
  const next=iconButton('下一页','chevron',()=>step(1));
  year.type='text';year.inputMode='numeric';year.maxLength=4;
  year.autocomplete='off';year.setAttribute('aria-label','年');
  head.append(prev,year,label,next);
  panel.append(head,grid);
  if(monthOnly)grid.classList.add('months');
  else{
    const clear=node('button','date-clear','清除');
    clear.onclick=()=>change(field,'');
    panel.append(clear);
  }
  function step(direction){
    if(monthOnly)y+=direction;
    else{
      m+=direction;
      if(m>12){y++;m=1;}
      if(m<1){y--;m=12;}
    }
    draw();
    (direction<0?prev:next).focus({preventScroll:true});
  }
  function draw(){
    year.value=String(y).padStart(4,'0');
    label.textContent=monthOnly?'年':'· '+pad(m)+' 月';
    prev.disabled=y===1&&(monthOnly||m===1);
    next.disabled=y===9999&&(monthOnly||m===12);
    grid.replaceChildren();
    const start=new Date(0);start.setUTCHours(12,0,0,0);start.setUTCFullYear(y,m-1,1);
    const offset=start.getUTCDay();
    start.setUTCMonth(m,0);
    const count=monthOnly?12:start.getUTCDate();
    if(!monthOnly)for(const day of ['日','一','二','三','四','五','六'])grid.append(node('small',null,day));
    for(let i=1;i<=count;i++) {
      const key=year.value+'-'+(monthOnly?pad(i):pad(m)+'-'+pad(i));
      const b=node('button','',monthOnly?i+'月':i);
      if(!monthOnly&&i===1)b.style.gridColumnStart=offset+1;
      b.setAttribute('aria-pressed',String(key===field.value));
      b.onclick=()=>change(field,key);
      grid.append(b);
    }
  }
  year.onfocus=()=>year.select();
  year.oninput=()=>{
    const value=year.value.replace(/\D/g,'');
    if(+value>0 && +value<=9999){
      y=+value;draw();year.value=value;
    }
  };
  year.onblur=()=>{year.value=String(y).padStart(4,'0');};
  year.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();grid.querySelector('button')?.focus();}};
  draw();
  return ()=>(grid.querySelector('[aria-pressed=true]')||grid.querySelector('button')).focus({preventScroll:true});
}
function palette(field,button,panel){
  menu.width=230;
  const hex=node('input'),apply=node('button','button','确定'),foot=node('div','colour-line');
  const channels=[];
  hex.value=field.value;hex.maxLength=7;hex.autocomplete='off';hex.spellcheck=false;
  hex.setAttribute('aria-label','RGB');
  for(const channel of 'RGB'){
    const track=node('input'),row=node('label','colour-line',channel);
    track.type='range';track.min=0;track.max=255;
    track.oninput=()=>{
      hex.value='#'+channels.map(el=>(+el.value).toString(16).padStart(2,'0')).join('');
      update();
    };
    channels.push(track);row.append(track);panel.append(row);
  }
  function update(){
    apply.disabled=!/^#[\da-f]{6}$/i.test(hex.value);
    if(apply.disabled)return;
    for(const [i,el] of channels.entries()){
      el.value=parseInt(hex.value.slice(1+i*2,3+i*2),16);
      sync(el);
    }
    foot.style.setProperty('--shade',hex.value);
  }
  hex.oninput=update;
  hex.onkeydown=e=>{if(e.key==='Enter')apply.click();};
  apply.onclick=()=>change(field,hex.value.toLowerCase());
  foot.append(hex,apply);panel.append(foot);update();
  return ()=>channels[0].focus({preventScroll:true});
}
function open(field,button) {
  if (menu?.button===button){close(true);return;}
  close();
  if(departing){UI.stopSurface(departing);departing.remove();departing=null;}
  UI.closeMenu();
  const select=field.localName==='select';
  const panel=node('div','pick-panel');
  panel.id='quinternion-options';
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-label',field.getAttribute('aria-label'));
  const abort=new AbortController();
  const observer=new ResizeObserver(()=>{if(!field.isConnected)close();});
  observer.observe(button);
  menu={panel,button,abort,observer,field};
  const activate=(select?list:field.type==='color'?palette:dates)(field,button,panel);
  button.setAttribute('aria-expanded','true');
  button.setAttribute('aria-controls',panel.id);
  document.body.append(panel);
  position();
  UI.openSurface(panel,{compact:true,offset:panel.dataset.up==='true'?4:-4});
  activate();
  const opts={signal:abort.signal,capture:true};
  const out=e=>{if(!panel.contains(e.target)&&!button.contains(e.target))close();};
  document.addEventListener('pointerdown',out,opts);
  document.addEventListener('focusin',out,opts);
  // Some WebViews dispatch the scroll used to reveal the trigger *after*
  // click. Keep the list if its anchor has not actually moved.
  const anchor=button.getBoundingClientRect();
  document.addEventListener('scroll',e=>{
    if(panel.contains(e.target)||!e.target.contains?.(button))return;
    const now=button.getBoundingClientRect();
    if(Math.abs(now.x-anchor.x)>.75||Math.abs(now.y-anchor.y)>.75)close();
  },opts);
  window.addEventListener('blur',()=>close(),{signal:abort.signal});
  window.addEventListener('resize',position,opts);
  window.addEventListener('keydown',e=>{
    if(e.isComposing || !menu)return;
    if(e.key==='Escape') close(true);
    else if(e.key==='Tab'){
      if(select){close();return;}
      const nodes=panel.querySelectorAll('input,button:not(:disabled)');
      if(e.shiftKey&&e.target===nodes[0])nodes[nodes.length-1].focus();
      else if(!e.shiftKey&&e.target===nodes[nodes.length-1])nodes[0].focus();
      else return;
    }else if(!menu.keys?.(e))return;
    e.preventDefault();e.stopImmediatePropagation();
  },opts);
}
function segments(field){
  const group=node('span','tool-segments');
  group.setAttribute('role','radiogroup');
  group.setAttribute('aria-label',field.getAttribute('aria-label'));
  const choose=i=>{
    if(field.selectedIndex!==i){
      field.selectedIndex=i;
      sync(field);
      for(const type of ['input','change'])field.dispatchEvent(new Event(type,{bubbles:true}));
    }
    group.children[i].focus({preventScroll:true});
  };
  for(const [i,opt] of [...field.options].entries()){
    const btn=node('button',null,opt.text);
    btn.setAttribute('role','radio');
    btn.onclick=()=>choose(i);
    btn.onkeydown=e=>{
      const n=field.length;
      const to={ArrowRight:(i+1)%n,ArrowDown:(i+1)%n,ArrowLeft:(i+n-1)%n,ArrowUp:(i+n-1)%n,Home:0,End:n-1}[e.key];
      if(Number.isInteger(to)){e.preventDefault();e.stopPropagation();choose(to);}
    };
    group.append(btn);
  }
  faces.set(field,group);field.hidden=true;field.after(group);
  field.addEventListener('change',()=>sync(field));
  sync(field);
}
function attach(field){
  if (faces.has(field) || field.type==='range'){sync(field);return;}
  const select=field.localName==='select',color=field.type==='color';
  if(select&&field.dataset.ui==='segments'&&field.length>=2&&field.length<=6)return segments(field);
  const button=node('button',color?'colour-pick':'pick-trigger');
  faces.set(field,button);
  field.hidden=true;
  if (field.id)button.dataset.field=field.id;
  button.setAttribute('aria-haspopup',select?'listbox':'dialog');
  button.setAttribute('aria-expanded','false');
  if(select)button.setAttribute('role','combobox');
  if(color)button.setAttribute('aria-label','自选');
  else{
    button.innerHTML=N.icon('down');
    button.prepend(node('span'));
  }
  field.after(button);
  sync(field);
  button.onclick=()=>open(field,button);
  button.onkeydown=e=>{
    if(!select||menu||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    e.preventDefault();
    if(e.altKey||longChoices.has(field)){open(field,button);return;}
    const n=e.key==='Home'?0:e.key==='End'?field.length-1:field.selectedIndex+(e.key==='ArrowUp'?-1:1);
    change(field,field.options[N.clamp(n,0,field.length-1)].value);
  };
  field.addEventListener('change',()=>sync(field));
  if(select)new MutationObserver(()=>{
    if(menu?.field===field)close(true);
    sync(field);
  }).observe(field,{childList:true});
}
function mount(root){
  for(const el of root.querySelectorAll('select,input[type=range],input[type=date],input[type=month],input[type=color]'))attach(el);
}
document.addEventListener('input',e=>{if(e.target.type==='range')sync(e.target);},true);
window.Controls={mount,sync,close,choices:(field,source)=>longChoices.set(field,source),get open(){return !!menu;}};
