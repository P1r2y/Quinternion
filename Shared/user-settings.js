// Only explicitly named client preferences cross the native boundary. Work
// snapshots, drafts, connection credentials and live tool state stay out.
const agentKey='quinternion-agent.config.v1',profileKey='quinternion-profile';
const statsKey='quinternion-agent.metrics.v1';
export const choiceKey='quinternion-agent.choices.v1';
const keys=[choiceKey,'quinternion-agent.bounds.v1','quinternion-agent.launch.v1','quinternion-language','ui-scale',
  'quinternion-minimap','quinternion-backup-interval'];
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function parsed(value){
  if(!value)return null;
  const result=JSON.parse(value);
  if(!object(result))throw Error('agent.config');
  return result;
}
export function collect(store,stats=false){
  if(stats)return JSON.stringify({version:1,metrics:parsed(store.getItem(statsKey))});
  const preferences={};
  for(const key of keys){
    const value=store.getItem(key);
    if(value!==null)preferences[key]=value;
  }
  return JSON.stringify({version:1,agent:parsed(store.getItem(agentKey)),profile:parsed(store.getItem(profileKey)),preferences});
}
export function restoreCopy(store,value,stats=false){
  const file=parsed(value);
  if(!file||file.version!==1)throw Error('agent.config');
  const entries=stats?[[statsKey,file.metrics]]:[[agentKey,file.agent],[profileKey,file.profile]];
  const changes=[];
  for(const [key,record] of entries){
    if(record!=null&&!object(record))throw Error('agent.config');
    changes.push([key,record?JSON.stringify(record):null]);
  }
  if(!stats){
    if(!object(file.preferences))throw Error('agent.config');
    for(const key of keys){
      const next=file.preferences[key];
      if(next!=null&&typeof next!=='string')throw Error('agent.config');
      changes.push([key,next??null]);
    }
  }
  // Roll back the WebView mirror if its storage quota is exhausted.
  const old=changes.map(([key])=>[key,store.getItem(key)]);
  function apply(list){
    for(const [key,val] of list){
      if(val===null)store.removeItem(key);
      else if(store.getItem(key)!==val)store.setItem(key,val);
    }
  }
  try{apply(changes);}catch(e){apply(old);throw e;}
}

export function settingsStore(store,invoke,onError){
  let location='',custom=false,unavailable=false,queue=Promise.resolve(),ready=false,picking=false;
  const files=[{key:'quinternion-settings.pending.v1'},{key:'quinternion-metrics.pending.v1'}];
  function serial(run){
    const result=queue.then(run);
    queue=result.catch(()=>{});
    return result;
  }
  function note(path){
    location=path.location;custom=path.custom;unavailable=false;
  }
  function install(file,value){
    // The OS may already have switched the pointer. If the local mirror
    // cannot be restored, no later preference change may overwrite that copy.
    file.blocked=true;
    clearTimeout(file.timer);
    store.removeItem(file.key);
    try{restoreCopy(store,value,file===files[1]);}
    catch(e){if(file===files[0])unavailable=true;throw e;}
    file.blocked=false;
  }
  async function save(file){
    const data=file===files[1];
    if(file.blocked||!store.getItem(file.key))return;
    const value=collect(store,data);
    const result=await invoke(data?'data_save':'save',value);
    if(!data)note(result);
    if(value===collect(store,data))store.removeItem(file.key);
  }
  async function start(){
    for(const [i,file] of files.entries()){
      try{
        const data=i===1;
        const result=await invoke(data?'data_load':'load');
        if(!data)note(result);
        if(store.getItem(file.key)||result.value==null){
          if(result.value==null&&!store.getItem(file.key)&&data&&!store.getItem(statsKey))continue;
          store.setItem(file.key,'1');
          await save(file);
        }else install(file,result.value);
      }catch(e){if(!i)unavailable=true;onError(e);}
    }
    ready=true;
  }
  function changed(stats=false,immediate=false){
    if(!ready)return;
    const file=files[stats?1:0];
    if(file.blocked){onError(Error('agent.storage'));return;}
    try{store.setItem(file.key,'1');}catch(e){onError(e);return;}
    clearTimeout(file.timer);
    if(picking)return;
    if(immediate)return serial(()=>save(file)).catch(onError);
    file.timer=setTimeout(()=>serial(()=>save(file)).catch(onError),stats?700:180);
  }
  async function flush(){
    if(!ready||picking)return;
    for(const file of files){
      clearTimeout(file.timer);
      await serial(()=>save(file)).catch(onError);
    }
  }
  function choose(action){
    if(picking||!['pick','reset'].includes(action))return Promise.reject(Error('agent.busy'));
    picking=true;
    return serial(async()=>{
      const before=collect(store);
      const result=await invoke(action,before);
      if(result.cancelled)return {cancelled:true};
      note(result);
      if(result.value!==before)install(files[0],result.value);
      else files[0].blocked=false;
      if(result.value!==before||before===collect(store))store.removeItem(files[0].key);
      return {restored:result.value!==before};
    }).finally(()=>{
      picking=false;
      if(files.some(f=>store.getItem(f.key)))flush();
    });
  }
  return {start,changed,flush,choose,get location(){return location;},get custom(){return custom;},get unavailable(){return unavailable;}};
}
let store,warning=false;
function report(){
  if(warning)return;
  warning=true;
  if(window.App?.state)App.toast('配置未写入目录，已保留本机副本');
}
async function restore(){
  if(!window.desktop?.rust&&typeof window.QuinternionAndroid?.invoke!=='function')return true;
  const invoke=(action,value)=>window.__TAURI__.core.invoke('agent_settings',{action,value});
  const before=localStorage.getItem('quinternion-language');
  store=settingsStore(localStorage,invoke,report);
  await store.start();
  if(before!==localStorage.getItem('quinternion-language')){
    location.reload();return false;
  }
  Presence.readProfile();
  Scaling.restore();
  window.addEventListener('pagehide',()=>store.flush());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)store.flush();});
  return true;
}
function storageDialog(){
  const $=id=>document.getElementById(id);
  const current=store.location||'目录不可用';
  App.detailModal('配置存储目录','<div id="settings-location"></div><output id="settings-message" role="status"></output>',
    (store.custom||store.unavailable?'<button class="button" id="settings-default">恢复默认</button>':'')+
    '<button class="button primary" id="settings-choose">'+N.icon('folder')+'选择目录</button>');
  $('settings-location').textContent=current;
  const change=async action=>{
    if(Agent.busy||Writer.composing)return App.toast('操作正在进行，请稍后重试');
    const out=$('settings-message'),buttons=[$('settings-choose'),$('settings-default')].filter(Boolean);
    buttons.forEach(item=>item.disabled=true);
    try{
      await App.flush();
      await window.Agent?.flush();
      await window.Preferences?.flush();
      await store.flush();
      const result=await store.choose(action);
      if(result.cancelled)return;
      await window.Preferences?.refresh(true,true);
      warning=false;
      if(result.restored){
        sessionStorage.setItem('qi-show-settings','1');
        location.reload();
      }else{
        if(out.isConnected)App.closeModal();
        bind();App.toast('已保存');
      }
    }catch{
      bind();
      if(out.isConnected){
        $('settings-location').textContent=store.location||'目录不可用';
        out.textContent='无法写入配置目录';
      }
    }
    finally{buttons.forEach(item=>item.disabled=false);}
  };
  function select(action){
    if(action==='pick'&&(Agent.hasWork||App.state.cloud?.auth?.lan)){
      if(App.state.cloud?.auth?.lan){App.toast('请先退出局域网协作');return;}
      const out=$('settings-message');
      out.textContent='选中已有配置会重新加载，请先保留需要的对话内容';
      $('settings-choose').textContent='继续';
      $('settings-choose').onclick=()=>change(action);
      return;
    }
    change(action);
  }
  $('settings-choose').onclick=()=>select('pick');
  if($('settings-default'))$('settings-default').onclick=()=>select('reset');
}
function bind(){
  const btn=document.getElementById('settings-folder');
  if(!btn)return;
  btn.parentElement.hidden=!store;
  if(!store)return;
  btn.title=store.location;
  btn.textContent=store.unavailable?'目录不可用':store.custom?'自定义':'默认目录';
  btn.onclick=storageDialog;
}
export const UserSettings={restore,bind,changed:(...args)=>store?.changed(...args),flush:()=>store?.flush(),
  ready(){if(warning){warning=false;report();}}};
