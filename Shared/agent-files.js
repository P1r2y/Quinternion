import {checkFile,prepareFile,decodeText,officeText} from './agent-media.js';
import {fileLabel,mediaKind,offeredFiles} from './agent-file-format.js';
import {fileRecord} from './agent-storage.js';

const el=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;};
const icon=type=>({image:'image',video:'film'}[type]||'file');
const size=n=>n>=1048576?(n/1048576).toFixed(1)+' MiB':Math.ceil(n/1024)+' KiB';
const accept='image/*,video/*,.txt,.md,.markdown,.json,.jsonl,.csv,.tsv,.srt,.vtt,.ass,.log,.tex,.html,.xml,.docx,.xlsx,.pptx,.pdf,.rtf,.js,.py,.css,.ts,.java,.rs,.yml,.yaml,.sql,.ini,.toml';
const max=6;
function button(title,symbol,run,cls='icon-button'){
  const node=el('button',cls);node.type='button';node.title=title;node.setAttribute('aria-label',title);
  if(symbol)node.innerHTML=N.icon(symbol);
  if(cls==='button'||!symbol)node.append(document.createTextNode(title));
  node.onclick=run;return node;
}
function blobView(node,blob){
  const url=URL.createObjectURL(blob);node.src=url;
  const clean=new MutationObserver(()=>{
    if(node.isConnected)return;
    clean.disconnect();node.removeAttribute('src');URL.revokeObjectURL(url);
  });
  clean.observe(document.getElementById('modal-root'),{childList:true,subtree:true});
}
export function fileDesk({root,composer,input,signal,thread,store,refresh,describe}){
  const picker=el('input');picker.type='file';picker.id='agent-picker';picker.multiple=true;picker.accept=accept;picker.hidden=true;
  const attach=button('上传文件','paperclip',()=>{picker.value='';picker.click();});
  attach.id='agent-attach';
  const open=button('会话文件','folder',()=>browse());
  open.id='agent-files';
  const tools=el('div','agent-file-tools');tools.append(attach,open,picker);
  const strip=el('div','agent-file-strip');
  composer.prepend(strip,tools);
  const live=t=>!signal.aborted&&thread()===t;
  const fail=e=>App.toast(describe(e));
  function mark(t){
    if(live(t))draw();
    refresh(t);
  }
  function remove(t,item){
    if(!t.files.includes(item))return;
    item.cancel?.abort();t.files.splice(t.files.indexOf(item),1);mark(t);
  }
  function link(row,t=thread()){
    if(!live(t))return;
    if(t.files.length>=max){App.toast('每条消息最多六个文件');return;}
    if(!t.files.some(x=>x.row?.id===row.id))t.files.push({row});
    mark(t);input.focus({preventScroll:true});
  }
  async function add(batch){
    const t=thread(),drive=store();
    if(!live(t)||!batch.length)return;
    if(t.files.length+batch.length>max){App.toast('每条消息最多六个文件');return;}
    const queue=[];
    for(const original of batch){
      let file=original;
      if(!mediaKind(file.name)&&/^image\/(png|jpeg|webp|gif)$/.test(file.type))
        file=new File([file],'image.'+file.type.split('/')[1],{type:file.type});
      try{checkFile(file);}catch(e){fail(e);continue;}
      const item={file,cancel:new AbortController()};
      queue.push(item);t.files.push(item);
    }
    mark(t);
    for(const item of queue){
      if(item.cancel.signal.aborted||signal.aborted||t.deleted)continue;
      try{
        item.row=await drive.store(t.id,item.file,'uploads',item.cancel.signal);
        if(!t.files.includes(item)||t.deleted)continue;
        delete item.cancel;
        // The original is now in the session folder, not in the history JSON.
        delete item.file;mark(t);
      }catch(e){
        if(!item.cancel?.signal.aborted)fail(e);
        remove(t,item);
      }
    }
  }
  function draw(){
    const t=thread();
    strip.replaceChildren();
    for(const item of t.files){
      const row=item.row,name=row?.name||item.file.name;
      const chip=el('div','agent-attachment');
      const file=button(name,row?icon(mediaKind(name)):'clock',()=>show(row),'agent-file-name');
      file.disabled=!row;file.append(el('span','',name));
      chip.append(file,button('移出消息','close',()=>remove(t,item)));strip.append(chip);
    }
    const note=t.files.some(x=>mediaKind(x.row?.name||x.file.name)==='video');
    if(note)strip.prepend(el('span','agent-file-mode','视频抽帧 · 无音频'));
  }
  picker.onchange=()=>add(Array.from(picker.files));
  input.addEventListener('paste',e=>{
    const data=e.clipboardData;
    const files=Array.from(data?.files||[]);
    if(!files.length)for(const i of data?.items||[])if(i.kind==='file'){
      const file=i.getAsFile();if(file)files.push(file);
    }
    if(files.length){e.preventDefault();e.stopPropagation();add(files);}
  },{signal});
  for(const type of ['dragover','drop'])root.addEventListener(type,e=>{
    if(!Array.from(e.dataTransfer.types).includes('Files'))return;
    e.preventDefault();e.stopPropagation();
    if(type==='drop')add(Array.from(e.dataTransfer.files));
    else e.dataTransfer.dropEffect='copy';
  },{signal});
  async function browse(all=false){
    const t=thread(),drive=store();
    App.modal('会话文件','<div class="agent-folder-head"><input type="search" id="agent-file-search" placeholder="搜索文件名" aria-label="搜索文件名">'+
      '<button id="agent-file-scope" class="button" type="button"></button></div><div id="agent-file-list"></div>','<div id="agent-folder-tools"></div>');
    const list=document.getElementById('agent-file-list'),footer=document.getElementById('agent-folder-tools'),
      field=document.getElementById('agent-file-search'),scope=document.getElementById('agent-file-scope');
    scope.textContent=all?'当前作品':'本次对话';scope.onclick=()=>browse(!all);
    const pick=button('上传文件','paperclip',()=>{App.closeModal();attach.click();},'button');
    const paste=button('粘贴图片','image',async()=>{
      try{
        const file=await drive.clipboard();
        if(live(t)&&list.isConnected){App.closeModal();add([file]);}
      }catch{App.toast('剪贴板中没有可读取的图片');}
    },'button');
    if(window.desktop?.rust)footer.append(button('打开目录','folder',()=>drive.folder(t.id).catch(fail)));
    footer.append(paste,pick);
    try{
      const rows=await drive.list(all?'':t.id);
      if(!list.isConnected||!live(t))return;
      function filter(){
        const q=field.value.trim().toLocaleLowerCase();
        list.replaceChildren();
        const filtered=rows.filter(r=>r.name.toLocaleLowerCase().includes(q));
        if(!filtered.length)list.append(el('div','agent-files-empty',q?'没有匹配的文件':'暂无文件'));
        for(const row of filtered){
          const group=el('div','agent-file-line');
          const file=button(row.name,icon(mediaKind(row.name)),()=>show(row,all),'agent-file-open');
          const info=el('span');
          info.append(el('span','',row.name),el('span','',(row.kind==='uploads'?'上传':'下载')+' · '+size(row.size)+' · '+new Date(row.at).toLocaleDateString()));
          file.append(info);
          group.append(file,button('引用','link',()=>{App.closeModal();link(row,t);}));
          list.append(group);
        }
      }
      field.oninput=filter;filter();
    }catch(e){if(list.isConnected)list.textContent=describe(e);}
  }
  async function show(row,all){
    if(!fileRecord(row))return App.toast('会话文件已移动或删除');
    const t=thread(),drive=store();
    App.modal('文件预览','<div id="agent-file-preview"></div>','<div id="agent-folder-tools"></div>');
    const box=document.getElementById('agent-file-preview'),footer=document.getElementById('agent-folder-tools');
    box.append(el('strong','',row.name),el('span','',size(row.size)));
    if(all!==undefined)footer.append(button('返回','left',()=>browse(all)));
    const exportOne=button('另存为','download',async()=>{
      try{if(await drive.exportFile(row))App.toast('已导出');}catch(e){fail(e);}
    });
    const drop=button('删除文件','trash',()=>{
      App.modal('删除会话文件','<p>'+N.esc(row.name)+'</p>',N.textButton('取消','modal-close')+'<button class="button" id="agent-file-remove">删除</button>');
      document.getElementById('agent-file-remove').onclick=async e=>{
        e.target.disabled=true;
        try{
          await drive.remove(row);
          for(const item of [...t.files])if(item.row?.id===row.id)remove(t,item);
          App.closeModal();App.toast('已删除');
        }catch(e){App.closeModal();fail(e);}
      };
    });
    const quote=button('引用','link',()=>{App.closeModal();link(row,t);},'button');
    footer.append(drop,exportOne,quote);quote.disabled=true;
    const control=new AbortController();
    const observer=new MutationObserver(()=>{if(!box.isConnected){observer.disconnect();control.abort();}});
    observer.observe(document.getElementById('modal-root'),{childList:true,subtree:true});
    try{
      const file=await drive.read(row,control.signal);
      if(!box.isConnected||!live(t))return;
      quote.disabled=false;
      const type=mediaKind(row.name);
      if(type==='image'||type==='video'){
        const media=el(type==='image'?'img':'video');media.controls=true;
        if(type==='image')media.alt=row.name;
        box.append(media);blobView(media,file);
      }else if(type==='text'||type==='office'){
        const text=type==='text'?await decodeText(file):await officeText(file);
        box.append(el('pre','',text.slice(0,64000)+(text.length>64000?'…':'')));
      }else box.append(el('span','', 'PDF'));
    }catch(e){if(box.isConnected)box.append(el('span','',describe(e)));}
  }
  function pills(host,rows){
    if(host.classList.contains('agent-question')){
      const group=el('span','agent-file-pills');host.append(group);host=group;
    }
    for(const row of rows){
      const link=button(row.name,icon(mediaKind(row.name)),()=>show(row),'agent-file-pill');
      link.append(el('span','',row.name));host.append(link);
    }
  }
  async function prepare(job){
    const drive=job.drive,data=[];
    let budget=10*1024*1024;
    for(const row of job.attachments){
      const signal=job.controller.signal;
      if(signal.aborted)throw Error('agent.cancelled');
      job.turn.activity.write(row.id,icon(mediaKind(row.name)),'正在读取'+' · '+row.name,true);
      const file=await drive.read(row,signal);
      const part=await prepareFile(row,file,signal);
      budget-=(part.pdf?.length||0)+(part.images||[]).reduce((n,x)=>n+x.data.length,0)+(part.text?.length||0)*4;
      if(budget<0)throw Error('agent.fileRequest');
      data.push(part);
      job.turn.activity.write(row.id,'check',row.name+' · '+(part.type==='video'?part.images.length+' 帧':part.text?part.text.length+' 字':size(row.size)));
    }
    return data;
  }
  function download(t,turn,text,refreshTurn){
    const group=el('div','agent-downloads');
    const save=(name,value,whole=false)=>{
      const previous=turn.record.downloads?.find(row=>row.name===name);
      if(previous&&fileRecord(previous)){pills(group,[previous]);return;}
      const node=button(whole?'保存回复到会话文件':name,'download',async()=>{
        node.disabled=true;
        try{
          const saved=await store().store(t.id,new File([value],name,{type:'text/plain'}),'downloads',signal);
          if(t.deleted||signal.aborted)return;
          (turn.record.downloads??=[]).push(saved);
          pills(group,[saved]);node.remove();refreshTurn(t,true);
        }catch(e){node.disabled=false;fail(e);}
      },whole?'icon-button agent-download':'agent-file-pill');
      if(!whole)node.append(el('span','',name));
      group.append(node);
    };
    const files=offeredFiles(text);
    for(const item of files)save(item.name,item.text);
    if(!files.length)save(fileLabel(Array.from(turn.record.message).slice(0,35).join('').replace(/[.]+$/,'')||'Agent')+'.md',text,true);
    return group;
  }
  return {draw,prepare,show,pills,browse,download,link};
}
