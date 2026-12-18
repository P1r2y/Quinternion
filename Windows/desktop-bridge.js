'use strict';
(()=>{
  if(!window.__TAURI__)return;
  const invoke=(command,args)=>window.__TAURI__.core.invoke(command,args).catch(error=>{throw Error(Locale.message(error));});
  let closeHandler,pendingClose=false;
  const ready=window.__TAURI__.event.listen('work:flush',()=>{if(closeHandler)closeHandler();else pendingClose=true;});
  window.desktop={
    rust:true,
    load:()=>invoke('work_load'),
    save:patch=>invoke('work_save',{patch}),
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
