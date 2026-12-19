import {markdown,upload,pictures,forgetPictures,forgetPicture,clearPictures} from './pictures.js';

let current;
const size=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(2)+' MB';
function time(ms){
  const d=new Date(ms);
  return N.dayKey(d)+' '+[d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':');
}
function insert(item) {
  if(!App.state.chapters.length){App.toast('请先添加章节');return;}
  App.closeModal();
  App.go('write',App.ui.chapter);
  if(Preview.shown)Preview.set(false);
  const view=Writer.view;
  if(!view)return;
  const text=markdown(item.name,item.hash);
  const from=view.state.selection.main.head;
  view.dispatch({changes:{from,insert:text},selection:{anchor:from+text.length},scrollIntoView:true,userEvent:'input'});
  view.focus();
}
function describe(item){
  const fields=[['上传者',item.author],['时间',time(item.at)],['大小',size(item.size)],['像素',item.w+' × '+item.h]];
  if(item.originalW&&item.originalH&&item.originalBytes)
    fields.push(['原图',size(item.originalBytes)+' · '+item.originalW+' × '+item.originalH]);
  return fields.map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+N.esc(value)+'</dd></div>').join('');
}
function details(item) {
  const project=App.state.cloud.id;
  App.modal('图片','<strong class="picture-name">'+N.esc(item.name)+'</strong><div class="photo-full"><img data-picture="'+item.hash+'" alt="图片"></div>'+
    '<dl class="photo-info">'+describe(item)+'</dl><div id="upload-history"></div>',
    '<button class="button" id="picture-remove">删除</button><button class="button primary" id="picture-insert">插入</button>');
  const box=document.querySelector('.photo-full');
  pictures(box);
  const obs=new MutationObserver(()=>{
    if(!box.isConnected){obs.disconnect();forgetPictures(box);}
  });
  obs.observe(document.getElementById('modal-root'),{childList:true,subtree:true});
  const records=document.getElementById('upload-history');
  async function history(before){
    try{
      const {items,next}=await Collaboration.images({op:'history',hash:item.hash,seq:item.seq,before});
      if(!UI.live(records))return;
      for(const row of items){
        const el=document.createElement('div');
        el.textContent=time(row.at)+' · '+row.author+' · '+row.name;
        records.append(el);
      }
      if(next){
        const b=document.createElement('button');b.className='button';b.textContent='更多';
        b.onclick=()=>{b.remove();history(next);};records.append(b);
      }
    }catch(e){App.toast(String(e.message||e));}
  }
  if(item.count>1)history();
  document.getElementById('picture-insert').onclick=()=>insert(item);
  document.getElementById('picture-remove').onclick=()=>{
    App.modal('删除','<p class="picture-name">'+N.esc(item.name)+' · '+item.count+' 条记录</p>',
      '<button class="button" data-action="modal-close">取消</button><button id="confirm-picture-delete" class="button primary">删除</button>');
    document.getElementById('confirm-picture-delete').onclick=async e=>{
      if(App.state.cloud?.id!==project)return;
      e.target.disabled=true;
      try {
        const result=await Collaboration.images({op:'delete',hash:item.hash,seq:item.seq,count:item.count});
        if(!result.blocked&&!result.stale&&project===App.state.cloud?.id)forgetPicture(item.hash);
        if(UI.live(e.target))App.closeModal();
        App.toast(result.blocked?'作品或历史仍在引用':result.stale?'记录已更新':'已删除');
        refresh();
      }catch(err){e.target.disabled=false;App.toast(String(err.message||err));}
    };
  };
}

function stop(){
  if(!current)return;
  clearTimeout(current.delay);
  current.abort.abort();
  current=null;
}
function refresh(version){
  const s=current;
  if(!s || version!=null && s.version>=version)return;
  clearTimeout(s.delay);
  s.delay=setTimeout(()=>s.load(true),100);
}
function mount(){
  stop();
  const host=App.view(), toolbar=Dock.tools;
  const s=current={abort:new AbortController(),stack:[],serial:0};
  const live=()=>s===current && host.isConnected;
  App.tools('<button class="button" id="picture-merge" hidden>合并</button>'+
    N.button('刷新','picture-refresh','restore')+'<button id="picture-upload" class="button primary">'+N.icon('plus')+'上传</button>',
    '<label class="search-field toolbar-search">'+N.icon('search')+'<input id="picture-search" placeholder="搜索" aria-label="文件名或上传者" maxlength="120"></label>');
  const search=toolbar.querySelector('#picture-search'), merge=toolbar.querySelector('#picture-merge'),
    send=toolbar.querySelector('#picture-upload');
  host.innerHTML='<div class="shelf"><div class="photo-list"></div><output id="picture-status" role="status"></output>'+
    '<div class="photo-pages"><button class="button" hidden>上页</button><button class="button" hidden>下页</button></div></div>';
  const rows=host.querySelector('.photo-list'),status=host.querySelector('output'),[back,next]=host.querySelectorAll('.photo-pages button');
  function error(e){
    const message=String(e.message||e);
    return message.includes('服务地址')?'服务端未启用图床':message;
  }
  function render(items){
    const fragment=document.createDocumentFragment();
    for(const item of items){
      if(!/^[a-f0-9]{64}$/.test(item.hash))continue;
      const card=document.createElement('article');
      card.className='photo-card';
      const preview=document.createElement('button');
      preview.className='photo-thumb';
      const img=new Image();
      img.decoding='async';img.src='data:image/webp;base64,'+item.thumb;img.alt=item.name;
      preview.append(img);
      if(item.count>1) {
        const tag=document.createElement('small');tag.textContent=item.count+' 条';preview.append(tag);
      }
      preview.onclick=()=>details(item);
      const info=document.createElement('div');
      info.innerHTML='<div class="photo-caption"><strong>'+N.esc(item.name)+'</strong>'+
        '<button class="icon-button" title="插入" aria-label="插入">'+N.icon('plus')+'</button></div>'+
        '<p><span>'+N.esc(item.author)+'</span><time>'+time(item.at)+'</time></p>'+
        '<p><span>'+item.w+' × '+item.h+'</span><span title="'+item.size+' B">'+size(item.size)+'</span></p>';
      info.querySelector('button').onclick=()=>insert(item);
      info.querySelector('strong').onclick=preview.onclick;
      card.append(preview,info);
      fragment.append(card);
    }
    rows.replaceChildren(fragment);
  }
  s.load=async(reset=false)=>{
    if(!live())return;
    if(reset)s.stack=[];
    const id=++s.serial;
    const c=App.state.cloud;
    if(!c||s.project!==c.id) {
      s.project=c?.id;rows.replaceChildren();s.stack=[];s.version=null;
      merge.hidden=back.hidden=next.hidden=true;send.hidden=!c;
    }
    if(c?.auth?.lan){send.hidden=true;status.textContent='局域网不提供图床';return;}
    if(!c){
      status.innerHTML='<button class="button" id="gallery-connect">'+N.icon('cloud')+'连接</button>';
      status.firstChild.onclick=()=>Collaboration.openDialog();return;
    }
    if(!rows.childElementCount)status.textContent='加载中';
    try{
      const page=await Collaboration.images({op:'list',query:search.value.trim(),before:s.stack.at(-1)});
      if(!live()||id!==s.serial)return;
      s.version=page.version;
      render(page.items);
      merge.hidden=!page.duplicates;
      merge.textContent='合并 '+page.duplicates;
      status.textContent=page.items.length?'':search.value?'无结果':'暂无图片';
      next.hidden=!page.next;back.hidden=!s.stack.length;
      next.onclick=()=>{s.stack.push(page.next);s.load();host.scrollTop=0;};
      back.onclick=()=>{s.stack.pop();s.load();host.scrollTop=0;};
    }catch(e){if(live()&&id===s.serial)status.textContent=error(e);}
  };
  async function sendFiles(files){
    if(!live()||!files.length||send.disabled)return;
    if(!App.state.cloud){App.toast('请先连接云端');return;}
    send.disabled=true;
    let done=0;
    try{
      const project=App.state.cloud.id;
      for(const file of files){
        if(!live()||project!==App.state.cloud?.id)break;
        send.textContent=(done+1)+' / '+files.length;
        await upload(file);done++;
      }
      if(live()){search.value='';App.toast('已上传 '+done);}
    }catch(e){App.toast(error(e));}
    finally{if(live()){send.disabled=false;send.innerHTML=N.icon('plus')+'上传';s.load(true);}}
  }
  send.onclick=()=>{
    const input=document.createElement('input');
    input.type='file';input.accept='image/png,image/jpeg,image/webp,image/gif';input.multiple=true;
    input.onchange=()=>sendFiles([...input.files]);input.click();
  };
  const options={signal:s.abort.signal};
  host.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()},options);
  host.addEventListener('drop',e=>{if(e.dataTransfer.files.length){e.preventDefault();sendFiles([...e.dataTransfer.files]);}},options);
  document.addEventListener('paste',e=>{
    if(App.ui.view==='images' && !document.querySelector('.modal') && e.clipboardData?.files.length){
      e.preventDefault();sendFiles([...e.clipboardData.files]);
    }
  },options);
  search.oninput=()=>{clearTimeout(s.delay);s.delay=setTimeout(()=>s.load(true),175)};
  toolbar.querySelector('[data-action=picture-refresh]').onclick=()=>s.load(true);
  merge.onclick=async()=>{
    merge.disabled=true;
    try{
      const result=await Collaboration.images({op:'merge'});
      App.toast('已合并 '+result.merged);s.load(true);
    }catch(e){App.toast(error(e));}
    finally{merge.disabled=false;}
  };
  s.load();
}
function cacheSettings(){
  const button=document.getElementById('clear-image-cache');
  if(!button||!window.desktop?.rust&&typeof window.QuinternionAndroid?.invoke!=='function')return;
  button.parentElement.hidden=false;
  function sizeLabel(bytes){button.textContent='清理'+(bytes>0?' · '+size(bytes):'');}
  window.__TAURI__.core.invoke('image_cache',{action:'size'}).then(n=>{if(button.isConnected)sizeLabel(Number(n));}).catch(()=>{});
  button.onclick=async()=>{
    button.disabled=true;
    try{const remaining=Number(await clearPictures());sizeLabel(remaining);App.toast(remaining?'操作失败':'已清理');}
    catch{App.toast('操作失败');}
    finally{button.disabled=false;}
  };
}
export const Shelf={mount,stop,refresh,cacheSettings};
