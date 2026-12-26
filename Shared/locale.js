'use strict';
window.Locale=(()=>{
  const preferred='quinternion-language';
  const initial='en';
  const preview=__PREVIEW__;
  const saved=localStorage.getItem(preferred);
  const en=(saved==='zh-CN'||saved==='en'?saved:initial)==='en';
  globalThis.__qiEnglish=en;
  document.documentElement.lang=en?'en':'zh-CN';
  const native=__NATIVE_LABELS__,labels=__SHELL_LABELS__;
  const message=error=>{
    const s=String(error?.message||error);
    return en && Object.hasOwn(native,s) ? native[s] : s;
  };
  if(en){
    document.title='Quinternion';
    document.documentElement.style.setProperty('--photo-caption','"Image"');
    // The static shell is still empty of user data at this point.
    for(const element of document.body.querySelectorAll('*')){
      for(const name of ['data-state','data-tip','title','aria-label','placeholder']){
        const s=element.getAttribute(name);
        if(s && Object.hasOwn(labels,s))element.setAttribute(name,labels[s]);
      }
      for(const node of element.childNodes)
        if(node.nodeType===3&&Object.hasOwn(labels,node.data))node.data=labels[node.data];
    }
    document.getElementById('brand-icon').setAttribute('aria-label','Quinternion');
  }
  let changing=false;
  async function switchLanguage(reopen=false){
    if(changing||Writer.composing)return;
    if(window.App?.state?.cloud?.auth?.lan){App.toast(en?'Leave the LAN room first.':'请先退出局域网协作');return;}
    changing=true;
    try{
      Writer.rememberPosition();
      App.remember();
      await App.flush();
      await window.Agent?.flush();
      if(reopen)sessionStorage.setItem('qi-show-settings','1');
      localStorage.setItem(preferred,en?'zh-CN':'en');
      window.Preferences?.set('ui.language',en?'zh-CN':'en');
      await window.Preferences?.flush();
      await window.UserSettings?.changed(false,true);
      location.reload();
    }catch(e){changing=false;App.toast(message(e));}
  }
  function ready(){
    const lang=document.getElementById('opening-lang');
    lang.textContent=en?'简体中文':'English';
    lang.lang=en?'zh-CN':'en';
    lang.onclick=e=>{e.stopPropagation();switchLanguage();};
    if(sessionStorage.getItem('qi-show-settings')){
      sessionStorage.removeItem('qi-show-settings');
      App.actions.settings();
    }
    if(!window.QuinternionAndroid && window.__TAURI__)
      window.__TAURI__.core.invoke('window_action',{action:en?'english':'chinese'}).catch(()=>{});
  }
  // A closed settings panel may be reopened before native verification completes.
  let checking, cached;
  function check(invoke){
    if(checking)return checking;
    if(cached && Date.now()<cached.until)return Promise.resolve(cached.reply);
    checking=invoke('update_check',{}).then(reply=>{
      if(reply)cached={reply,until:Date.now()+60000};
      return reply;
    }).finally(()=>{checking=null;});
    return checking;
  }
  async function update(){
    const status=document.getElementById('update-status');
    const button=document.getElementById('check-updates');
    if(!button||button.disabled)return;
    const invoke=window.__TAURI__?.core.invoke;
    if(!invoke){status.textContent=en?'Open the installed app.':'请在客户端中检查更新';return;}
    button.disabled=true;
    button.textContent=en?'Check for updates':'检查更新';
    try{
      status.textContent=en?'Checking '+Locale.platform+'…':'正在检查 '+Locale.platform+' 版本…';
      const reply=await check(invoke);
      if(!UI.live(status))return;
      if(!reply)throw Error(en?'Unable to check for updates.':'检查更新失败');
      if(reply==='current'||reply==='unpublished'){
        status.textContent=reply==='unpublished'?(en?'No release published yet.':'暂无发布版本'):(en?'Up to date.':'已是最新版');
        return;
      }
      const {version,releases,size}=JSON.parse(reply);
      const number=v=>{
        if(!/^(0|[1-9]\d?)\.(0|[1-9]\d?)\.(0|[1-9]\d?)$/.test(v))throw Error(en?'Invalid version':'无效版本');
        return v.split('.').reduce((n,s)=>n*100+Number(s),0);
      };
      const notes=releases.filter(r=>number(r.version)>number(Locale.version)&&number(r.version)<=number(version))
        .sort((a,b)=>number(b.version)-number(a.version));
      if(!notes.some(r=>r.version===version))throw Error(en?'Missing release notes':'更新日志不完整');
      App.modal(Locale.platform+' '+Locale.displayVersion+' → '+version+(notes[0]?.stage==='Beta'?' Beta':''),
        '<div id="update-notes"></div><p role="status" id="install-status"></p>',
        N.textButton(en?'Later':'稍后','modal-close')+'<button class="button primary" id="install-update">'+
        (window.QuinternionAndroid?(en?'Download and install':'下载并安装'):(en?'Update and restart':'更新并重启'))+'</button>');
      const list=document.getElementById('update-notes');
      const detail=document.createElement('small');
      detail.textContent=(en?'Download · ':'下载 · ')+(size/1048576).toFixed(2)+' MiB';
      list.append(detail);
      for(const row of notes){
        const title=document.createElement('strong'),body=document.createElement('p');
        title.textContent='v'+row.version+(row.stage==='Beta'?' Beta':'');
        body.textContent=row[en?'en':'zh-CN']||row.en;
        list.append(title,body);
      }
      document.getElementById('install-update').onclick=()=>install(version);
    }catch(e){cached=null;status.textContent=message(e);button.textContent=en?'Retry':'重试';}
    finally{button.disabled=false;}
  }
  async function install(version){
    if(App.state?.cloud?.auth?.lan){App.toast(en?'Leave the LAN room first.':'请先退出局域网协作');return;}
    const button=document.getElementById('install-update');
    const status=document.getElementById('install-status');
    if(!button||button.disabled)return;
    button.disabled=true;
    const invoke=window.__TAURI__.core.invoke;
    try{
      status.textContent=(en?'Downloading ':'正在下载 ')+version+'…';
      cached=null;
      await invoke('update_download',{});
      if(!UI.live(status))return;
      // A failed local save must not close the app or launch the installer.
      await App.flush();
      if(!UI.live(status))return;
      Writer.rememberPosition();
      App.remember();
      status.textContent=en?'Installing…':'正在安装…';
      await invoke('update_install',{});
      if(window.QuinternionAndroid)status.textContent=en?'Confirm installation in Android.':'请在系统中确认安装';
    }catch(e){
      const text=message(e);
      status.textContent=text|| (en?'Update failed.':'更新失败');
      if(!UI.live(status))App.toast(status.textContent);
    } finally {button.disabled=false;}
  }
  return {en,initial,preview,platform:'__PLATFORM__',version:'__VERSION__',displayVersion:'__DISPLAY_VERSION__',message,ready,switchLanguage,update};
})();
