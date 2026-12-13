const call=(action,id)=>window.__TAURI__.core.invoke('work_archive',{action,id});
const periods=[0,5,15,30,60];
const key='quinternion-backup-interval';
let period=Number(localStorage.getItem(key)??15),timer,busy,ready=false,dirty=false,generation=0,due=0;
if(!periods.includes(period))period=15;
function schedule(){
  clearTimeout(timer);
  if(!dirty||busy||!period)return;
  if(!due)due=Date.now()+period*60000;
  timer=setTimeout(()=>save().catch(()=>{}),Math.max(0,due-Date.now()));
}
function changed(scope){
  if(!ready||['cloud','team','prefs'].includes(scope))return;
  generation++;
  if(dirty)return;
  dirty=true;
  try{localStorage.setItem('quinternion-archive-due',String(Date.now()));}catch{}
  schedule();
}
function init(){
  ready=true;
  const since=Number(localStorage.getItem('quinternion-archive-due'));
  if(since>0){dirty=true;due=since+period*60000;schedule();}
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()});
}
function save(){
  if(busy)return busy;
  clearTimeout(timer);
  const at=generation;
  busy=(async()=>{
    await App.flush();
    const time=await call('save');
    if(at===generation){
      dirty=false;
      try{localStorage.removeItem('quinternion-archive-due');}catch{}
    }
    return time;
  })().catch(e=>{App.toast('本地备份失败');throw e;}).finally(()=>{busy=null;due=0;schedule()});
  return busy;
}
function settings(){
  const row=document.createElement('div');
  row.className='settings-row backup-row';
  row.innerHTML='<span>定时备份</span><select id="backup-interval" aria-label="定时备份">'+periods.map(n=>'<option value="'+n+'">'+(n?n+' 分钟':'关闭')+'</option>').join('')+'</select><button class="button">本地</button>';
  const select=row.querySelector('select');
  select.value=String(period);
  select.onchange=()=>{period=Number(select.value);localStorage.setItem(key,String(period));due=0;schedule();};
  row.querySelector('button').onclick=manage;
  document.querySelector('#line-height').closest('.settings-row').after(row);
}
async function manage(){
  App.modal('本地备份','<div id="archive-list"></div>','<small>保留最近 12 份</small><button id="archive-now" class="button primary">立即</button>');
  const list=document.getElementById('archive-list');
  const now=document.getElementById('archive-now');
  async function show(){
    const items=await call('list');
    list.replaceChildren();
    if(!items.length)list.textContent='暂无备份';
    for(const {id,at,bytes} of items){
      const date=new Date(at);
      const stamp=N.dayKey(date)+' '+date.toTimeString().slice(0,8);
      const row=document.createElement('div');row.className='archive-entry';
      row.innerHTML='<span>'+stamp+'<small>'+Math.max(1,Math.round(bytes/1024))+' KB</small></span><button class="button">导出</button><button class="button">恢复</button>';
      row.onclick=async e=>{
        if(e.target.tagName!=='BUTTON')return;
        try{
          const text=await call('read',id);
          if(!row.isConnected)return;
          const name='五纸帖-'+stamp.replaceAll(':','-')+'.json';
          if(e.target===row.lastElementChild)await App.importBackup(new File([text],name));
          else await App.exportFile(text,name,'json');
        }catch{App.toast('备份读取失败');}
      };
      list.append(row);
    }
  }
  now.onclick=async()=>{now.disabled=true;try{await save();await show();}catch{}finally{now.disabled=false;}};
  try{await show();}catch{list.textContent='读取失败';}
}
export const Archives={init,settings,changed};
