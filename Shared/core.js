'use strict';
window.N = (() => {
  const paths = {
    braces:'M9 3H7a2 2 0 0 0-2 2v4a3 3 0 0 1-3 3 3 3 0 0 1 3 3v4a2 2 0 0 0 2 2h2M15 3h2a2 2 0 0 1 2 2v4a3 3 0 0 0 3 3 3 3 0 0 0-3 3v4a2 2 0 0 1-2 2h-2',
    turn:'M5 20v-7a6 6 0 0 1 6-6h9 M15 2l5 5-5 5',
    paperclip:'M20.5 11.1 12 19.6a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8L15 5.4',
    film:'M3 5h18v14H3z M10 9l5 3-5 3z',
    shield:'M12 3 4 6v5c0 5 3.5 8.3 8 10 4.5-1.7 8-5 8-10V6l-8-3Z M8.5 12l2.3 2.3 4.7-5',
    overview:'M4 4h16v16H4zM15 4v16M7 8h5M7 12h4M7 16h3M17.5 8v5',
    partial:'M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4M3 12q9-11 18 0-9 11-18 0Zm11 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
    formula:'M15 5c-3-3-5 0-6 5l-1 5q-1 7-5 4m2-9h8m1 2 6 7m0-7-6 7',
    'writing-focus':'M3 8V5h3m12 0h3v3M3 16v3h3m12 0h3v-3M8 10h8M8 14h5',
    columns:'M3 4h18v16H3zM12 4v16',rows:'M3 4h18v16H3zM3 12h18',layout:'M3 4h18v16H3zM10 4v16M10 12h11',
    book:'M4 4h6a3 3 0 0 1 3 3v14a4 4 0 0 0-4-2H4z M20 4h-4a3 3 0 0 0-3 3v14a4 4 0 0 1 4-2h3z',
    pen:'m14.5 5.5 4 4M4 20l4.5-1L20 7.5a2.8 2.8 0 0 0-4-4L4.5 15 4 20Z',
    list:'M9 5h11M9 12h11M9 19h11M4 5h.01M4 12h.01M4 19h.01',
    person:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM5 21v-2a7 7 0 0 1 14 0v2',
    queue:'M9 5h11M9 12h11M9 19h11m-18-7 2 2 3-4M4 5h.01M4 19h.01',
    calendar:'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2ZM7 14h.01M12 14h.01M17 14h.01M7 18h.01M12 18h.01',
    map:'m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
    graph:'M9 6h6M6 9v5a4 4 0 0 0 4 4h5M3 3h6v6H3zM15 3h6v6h-6zM15 15h6v6h-6z',
    plus:'M12 5v14M5 12h14',minus:'M5 12h14',close:'m6 6 12 12M18 6 6 18',
    chevron:'m9 5 7 7-7 7',down:'m5 9 7 7 7-7',left:'m15 5-7 7 7 7',
    file:'M14 3H5v18h14V8zM14 3v5h5M8 12h8M8 16h6',
    search:'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
    backup:'M12 15V3m-4 4 4-4 4 4M4 12v8h16v-8',
    download:'M12 3v12m-4-4 4 4 4-4M4 15v6h16v-6',
    history:'M3 11a9 9 0 1 1 2.7 7M3 4v7h7M12 7v5l3 2',
    trash:'M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
    settings:'M4 7h5m6 0h5M4 17h9m6 0h1M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM19 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    sidebar:'M3 4h18v16H3zM9 4v16',focus:'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5',
    link:'m9 15 6-6M9 6l1-1a4.2 4.2 0 0 1 6 6l-1 1M15 18l-1 1a4.2 4.2 0 0 1-6-6l1-1',
    check:'M5 12 10 17 19 7',more:'M5 12h.01M12 12h.01M19 12h.01',
    clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 6v6l4 2',
    image:'M3 3h18v18H3zm0 14 6-6 4 4 3-3 5 5M16 7h.01',
    move:'M12 2v20M2 12h20m-14-6 4-4 4 4m-8 12 4 4 4-4M6 8l-4 4 4 4m12-8 4 4-4 4',
    cursor:'m4 3 7 18 2-8 8-2z',rect:'M4 4h16v16H4z',circle:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',diamond:'m12 2 10 10-10 10L2 12z',text:'M4 4h16M12 4v16M8 20h8',
    arrow:'M4 12h16m-6-6 6 6-6 6',undo:'M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6',redo:'m15 5 6 6-6 6M21 11H10a6 6 0 0 0-6 6',
    bolt:'m14 2-10 12h7l-1 8 10-13h-7z',
    send:'M12 20V4m-7 7 7-7 7 7',
    stop:'M6 6h12v12H6z',
    globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c6 5 6 15 0 20-6-5-6-15 0-20Z',
    layers:'m12 3 10 5-10 5L2 8Z M2 12l10 5 10-5M2 16l10 5 10-5',
    pin:'M18 9c0 5-6 12-6 12S6 14 6 9a6 6 0 1 1 12 0ZM14 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    grip:'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01',
    indent:'M11 5h10M11 12h10M11 19h10M3 8l4 4-4 4',outdent:'M11 5h10M11 12h10M11 19h10M7 8l-4 4 4 4',
    sun:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',moon:'M21 13A9 9 0 0 1 11 3 9 9 0 1 0 21 13Z',copy:'M8 8h13v13H8zM16 8V3H3v13h5',folder:'M3 6h7l2 2h9v12H3z',restore:'M4 4v6h6M4 10a8 8 0 1 1 1 8',info:'M12 11v6m0-10h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'
  };
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const icon=(name,cls='')=>`<svg class="icon ${cls}" data-icon="${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.file}"/></svg>`;
  const uid=()=>globalThis.crypto?.randomUUID?.()||'n'+Date.now().toString(36)+Math.random().toString(36).slice(2);
  const dayKey=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const prose=value=>value.includes('quinternion-image:')?
    value.replace(/!\[[^\]\r\n]{0,240}\]\(quinternion-image:[a-f0-9]{64}\)/g,''):value;
  function count(value){
    const text=prose(String(value||''));
    let n=0;
    for(let i=0;i<text.length;i++){
      const code=text.charCodeAt(i);
      if(code===32||code===12288||(code>=9&&code<=13))continue;
      if(code>127&&(code<0x3000||code===0xfeff)&&/\s/u.test(text[i]))continue;
      if(code>=0xd800&&code<=0xdbff&&text.charCodeAt(i+1)>=0xdc00&&text.charCodeAt(i+1)<=0xdfff)i++;
      n++;
    }
    return n;
  }
  const delta=(old,next)=>{let a=0,b=old.length,c=next.length;while(a<b&&a<c&&old[a]===next[a])a++;while(b>a&&c>a&&old[b-1]===next[c-1]){b--;c--}return {added:count(next.slice(a,c)),removed:count(old.slice(a,b))}};
  const button=(name,action,ico,extra='')=>{const cls=extra.match(/class="([^"]*)"/);return `<button class="icon-button ${cls?.[1]||''}" data-action="${action}" data-tip="${name}" aria-label="${name}" ${extra.replace(/class="[^"]*"/,'')}>${icon(ico)}</button>`;};
  const textButton=(name,action,ico,extra='')=>`<button class="button" data-action="${action}" ${extra}>${ico?icon(ico):''}<span>${name}</span></button>`;
  const name=o=>o?.title||o?.name||'未命名';
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const time=s=>{const m=Math.floor(Math.max(0,s||0)/60);return m<60?m+' 分钟':Math.floor(m/60)+' 小时 '+m%60+' 分钟'};
  const download=(text,filename,type='application/json')=>{const a=document.createElement('a');const url=URL.createObjectURL(new Blob([text],{type}));a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  const file=(accept)=>new Promise(resolve=>{const input=document.createElement('input');input.type='file';input.accept=accept;input.onchange=()=>resolve(input.files[0]||null);input.oncancel=()=>resolve(null);input.click()});
  const imageData=async f=>{if(f.size>20*1024*1024)throw Error('图片过大');if(!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(f.type))throw Error('格式不支持');const raw=await new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=fail;r.readAsDataURL(f)});if(f.type==='image/svg+xml')return raw;const im=new Image();im.src=raw;await im.decode();const ratio=Math.min(1,2400/Math.max(im.width,im.height));const cv=document.createElement('canvas');cv.width=im.width*ratio;cv.height=im.height*ratio;cv.getContext('2d').drawImage(im,0,0,cv.width,cv.height);return cv.toDataURL('image/webp',.9)};
  function childrenOf(items){
    const children=new Map();
    for(const item of items){
      const parent=item.parentId||null;
      if(!children.has(parent))children.set(parent,[]);
      children.get(parent).push(item);
    }
    return children;
  }
  function tree(items,parent=null,depth=0,seen=new Set()){
    const children=childrenOf(items),result=[],stack=[];
    function push(id,level){
      const siblings=children.get(id)||[];
      for(let i=siblings.length-1;i>=0;i--)stack.push({item:siblings[i],depth:level});
    }
    push(parent,depth);
    while(stack.length){
      const entry=stack.pop(),id=entry.item.id;
      if(seen.has(id))continue;
      seen.add(id);
      entry.hasChildren=children.has(id);
      result.push(entry);
      push(id,entry.depth+1);
    }
    return result;
  }
  function descendants(items,id){
    const found=new Set([id]);
    for(const entry of tree(items,id))found.add(entry.item.id);
    return found;
  }
  return {esc,icon,uid,dayKey,count,prose,delta,button,textButton,name,clamp,time,download,file,imageData,tree,descendants};
})();
