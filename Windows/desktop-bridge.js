'use strict';
(()=>{
  if(!window.__TAURI__)return;
  const invoke=(command,args)=>window.__TAURI__.core.invoke(command,args).catch(error=>{throw Error(Locale.message(error));});
  let closeHandler,pendingClose=false;
  const ready=window.__TAURI__.event.listen('work:flush',()=>{if(closeHandler)closeHandler();else pendingClose=true;});
  // Pass large patches as UTF-8 bytes so the transport need not decode the
  // same object before handing it to the storage worker. Freeze before I/O.
  function save(patch){
    const bulk=patch.upserts.some(r=>r.value?.text?.length>=128000)||
      (patch.upserts.length>=24&&patch.upserts.some(r=>r.value?.text?.length>=512));
    if(bulk){
      const text=JSON.stringify(patch);
      if(text.length>=128000&&text.length<=64*1024*1024){
        const bytes=new TextEncoder().encode(text);
        if(bytes.length<=150*1024*1024)return invoke('work_save_bulk',bytes);
      }
    }
    return invoke('work_save',{patch});
  }
  window.desktop={
    rust:true,
    load:()=>invoke('work_load'),
    save,
    recovery:state=>invoke('work_recovery',{state}),
    export:request=>invoke('work_export',{request}),
    folder:()=>invoke('work_folder'),
    window:action=>invoke('window_action',{action}),
    onClose:fn=>{closeHandler=fn;ready.then(()=>{if(pendingClose){pendingClose=false;fn();}});},
    closed:()=>invoke('window_flushed')
  };
  document.addEventListener('DOMContentLoaded',()=>{
    const title=document.querySelector('.titlebar');
    title.addEventListener('mousedown',e=>{if(e.button===0&&!e.target.closest('button,input'))invoke('window_action',{action:'drag'});});
    title.addEventListener('dblclick',e=>{if(!e.target.closest('button,input'))invoke('window_action',{action:'maximize'});});
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='F5'||((e.ctrlKey||e.metaKey)&&['r','+','-','=','0'].includes(e.key.toLowerCase())))e.preventDefault();
  });
})();
