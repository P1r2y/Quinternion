'use strict';

// Only interface preferences persist. Admin and book codes never enter URLs or storage.
const $ = id => document.getElementById(id);
const root = document.documentElement;
const messages = {
  admin: ['Server admin', '服务管理'],
  server: ['Server', '服务'],
  enter: ['Sign in', '登录'],
  out: ['Sign out', '退出'],
  code: ['Admin code', '管理码'],
  find: ['Where is my code?', '如何获取管理码'],
  hint: ['Open admin.key in the server folder. For Docker, find QUINTERNION_ADMIN_TOKEN in .env.', '打开服务目录里的 admin.key，Docker 部署请查看 .env 中的 QUINTERNION_ADMIN_TOKEN'],
  light: ['Light theme', '浅色'],
  dark: ['Dark theme', '深色'],
  online: ['Online', '在线'],
  offline: ['Offline', '离线'],
  teams: ['Teams', '团队'],
  books: ['Books', '作品'],
  defaultTeam: ['Default', '默认团队'],
  mainBook: ['Main', '默认作品'],
  add: ['New team', '添加团队'],
  addBook: ['New book', '添加作品'],
  create: ['Create', '创建'],
  teamName: ['Team ID', '团队标识'],
  bookName: ['Book ID', '作品标识'],
  format: ['Start with a lowercase letter. Use up to 31 letters, digits or hyphens.', '小写字母开头，可用小写字母、数字和短横线，最多 31 位'],
  pauseTeam: ['Pause team', '暂停团队'],
  resumeTeam: ['Resume team', '恢复团队'],
  pauseBook: ['Pause book', '暂停作品'],
  resumeBook: ['Resume book', '恢复作品'],
  teamWarning: ['All books in this team will stop syncing until you resume the team.', '该团队的所有作品将暂停同步，恢复后可继续'],
  bookWarning: ['Sync will stop for this book until you resume it.', '该作品将暂停同步，恢复后可继续'],
  teamPaused: ['Team paused', '团队已暂停'],
  bookPaused: ['Book paused', '作品已暂停'],
  address: ['Server address', '服务地址'],
  copy: ['Copy address', '复制地址'],
  secret: ['Copy code', '复制协作码'],
  copied: ['Copied', '已复制'],
  manual: ['Select and copy', '请手动复制'],
  local: ['Local only. Use an HTTPS domain for other devices.', '当前仅本机可用，跨设备请使用 HTTPS 域名'],
  devices: ['Online devices', '在线设备'],
  refresh: ['Refresh', '刷新'],
  refreshed: ['Refreshed', '已刷新'],
  empty: ['No devices online', '暂无在线设备'],
  editing: ['Editing', '编辑中'],
  pause: ['Pause', '暂停'],
  resume: ['Resume', '恢复'],
  paused: ['Paused', '已暂停'],
  pauseWarning: ['Pause sync on this device for 10 minutes? Local drafts stay on the device.', '暂停该设备的同步 10 分钟？本地稿件会保留'],
  backup: ['Backup', '备份'],
  revision: ['Revision', '版本'],
  save: ['Back up now', '立即备份'],
  saved: ['Backup saved', '已备份'],
  noData: ['No book data to back up yet.', '暂无可备份的数据'],
  download: ['Download client', '下载客户端'],
  guide: ['Setup guide', '部署指南'],
  check: ['Check for updates', '检查更新'],
  checking: ['Checking…', '检查中…'],
  current: ['Up to date', '已是最新版'],
  unpublished: ['No releases yet', '暂无发布版本'],
  restart: ['All books will be backed up before the server restarts.', '更新前会备份所有作品，随后重启服务'],
  apply: ['Update and restart', '更新并重启'],
  installing: ['Updating…', '更新中…'],
  updated: ['Server updated', '更新完成'],
  later: ['Later', '稍后'],
  done: ['Done', '完成'],
  cancel: ['Cancel', '取消'],
  auth: ['Check your admin code.', '请核对管理码'],
  exists: ['This ID is reserved or already in use.', '该标识已被使用或保留'],
  team: ['The selection changed. Refresh and try again.', '所选项目已变更，请刷新重试'],
  busy: ['Server busy. Try again shortly.', '服务繁忙，请稍后重试'],
  failed: ['Cannot reach the server.', '无法连接服务'],
  checkFailed: ['Could not check for updates.', '检查更新失败'],
  saveFailed: ['Backup failed. Check disk space and permissions.', '备份失败，请检查磁盘空间和写入权限'],
  install: ['Could not install the update.', '未能安装更新'],
  verify: ['Could not confirm the new version. Refresh to check.', '尚未确认新版本，请刷新查看'],
  unmanaged: ['Run the server with node start.mjs to update here.', '请用 node start.mjs 启动服务后再更新'],
};

let zh = (localStorage.getItem('admin-language') || root.dataset.language || 'en') === 'zh-CN';
let dark = (localStorage.getItem('admin-theme') || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light')) === 'dark';
const t = key => messages[key]?.[zh ? 1 : 0] || key;
const labelTeam = id => id === 'default' ? t('defaultTeam') : id;
const labelBook = id => id === 'main' ? t('mainBook') : id;
const el = (tag, cls, text) => {
  const node=document.createElement(tag);
  node.className=cls;
  if(text!==undefined)node.textContent=text;
  return node;
};
function tooltip(button, label) {
  button.title=label;
  button.setAttribute('aria-label',label);
}

let code='', team='default', book='main', data, release;
let session=0, sequence=0, refreshing=false, installing=false, changing=false;
let notification;
function notify(message) {
  clearTimeout(notification);
  $('toast').textContent=message;
  $('toast').hidden=false;
  notification=setTimeout(()=>{$('toast').hidden=true;},3500);
}
function theme() {
  root.dataset.theme=dark?'dark':'light';
  tooltip($('theme'), t(dark?'light':'dark'));
}
function translate() {
  root.lang=zh?'zh-CN':'en';
  document.title='Quinternion · '+t('admin');
  $('lang').textContent=zh?'English':'简体中文';
  $('lang').lang=zh?'en':'zh-CN';
  document.querySelectorAll('[data-t]').forEach(n=>{n.textContent=t(n.dataset.t);});
  document.querySelectorAll('[data-tip]').forEach(n=>tooltip(n,t(n.dataset.tip)));
  $('code').placeholder=t('code');
  $('code').setAttribute('aria-label',t('code'));
  $('address').setAttribute('aria-label',t('address'));
  theme();
  if(data){render(); renderOffer();}
}
$('lang').onclick=()=>{
  zh=!zh;
  localStorage.setItem('admin-language',zh?'zh-CN':'en');
  translate();
};
$('theme').onclick=()=>{
  dark=!dark;
  localStorage.setItem('admin-theme',dark?'dark':'light');
  theme();
};

function signOut(){
  session++;
  sequence++;
  code='';
  team='default';
  book='main';
  data=release=null;
  refreshing=changing=installing=false;
  $('dashboard').hidden=$('out').hidden=$('offer').hidden=true;
  $('login').hidden=$('enter').disabled=$('check').disabled=false;
  $('groups').inert=$('team').inert=false;
  $('prompt').close();
  $('manual').close();
  $('clip').value=$('code').value=$('address').value='';
  for(const id of ['teamlist','booklist','devices','notes','team-title','title'])$(id).replaceChildren();
  $('toast').hidden=true;
  $('code').focus();
}
$('out').onclick=signOut;
window.addEventListener('pagehide',signOut);

async function api(action, extra={}) {
  const start=session;
  const ctrl=new AbortController();
  const timeout=setTimeout(()=>ctrl.abort(),action==='install'?180000:action==='status'?9000:60000);
  try{
    const response=await fetch('/admin/api',{
      method:'POST', signal:ctrl.signal, cache:'no-store', redirect:'error',
      headers:{Authorization:'Bearer '+code,'Content-Type':'application/json'},
      body:JSON.stringify({team,book,action,...extra}),
    });
    const result=await response.json();
    if(start!==session)throw Error('stale');
    if(!response.ok){
      const key=({check:'checkFailed',backup:'saveFailed',manual:'unmanaged'})[result.error]||result.error;
      throw Error(Object.hasOwn(messages,key)?key:'failed');
    }
    return result;
  }catch(e){
    if(start!==session)throw Error('stale');
    throw Object.hasOwn(messages,e.message)?e:Error('failed');
  }finally{clearTimeout(timeout);}
}
function report(error) {
  if(error.message==='stale')return;
  if(error.message==='auth')signOut();
  const msg=t(error.message);
  if($('prompt').open)$('error').textContent=msg;
  else notify(msg);
}

async function status(nextTeam=team,nextBook=book) {
  const ticket=++sequence;
  refreshing=true;
  try{
    const result=await api('status',{team:nextTeam,book:nextBook});
    if(ticket!==sequence)return;
    team=nextTeam;book=nextBook;
    data=result;
    $('connection').classList.remove('down');
    $('login').hidden=true;
    $('dashboard').hidden=$('out').hidden=false;
    render();
  }catch(e){
    if(ticket!==sequence)return;
    $('connection').textContent=t('offline');
    $('connection').classList.add('down');
    throw e;
  }finally{if(ticket===sequence)refreshing=false;}
}
$('login').onsubmit=async event=>{
  event.preventDefault();
  if($('enter').disabled)return;
  code=$('code').value.trim();
  if(!/^[a-zA-Z0-9_-]{32,256}$/.test(code)){signOut();notify(t('auth'));return;}
  $('enter').disabled=true;
  try{await status();$('code').value='';}
  catch(e){code='';report(e);}
  finally{$('enter').disabled=false;}
};
function poll() {
  if(code&&data&&!refreshing&&!changing&&!installing&&!document.hidden){
    status().catch(e=>{if(e.message==='auth')report(e);});
  }
}
setInterval(poll,8000);
document.addEventListener('visibilitychange',poll);
$('refresh').onclick=async()=>{
  try{await status();notify(t('refreshed'));}catch(e){report(e);}
};

// Preserve keyboard focus and scroll positions during background polling.
function choices(host,items,current,kind){
  const label=kind==='team'?labelTeam:labelBook;
  const previous=new Map(Array.from(host.children,n=>[n.dataset.id,n]));
  for(const item of items){
    let option=previous.get(item.id);
    if(!option){
      option=el('button','choice');
      option.dataset.id=item.id;
      option.append(el('span','',label(item.id)),el('span','meta'));
      option.onclick=()=>{
        if(changing||installing)return;
        const isTeam=kind==='team';
        if((isTeam?team:book)===item.id)return;
        status(isTeam?item.id:team,isTeam?'main':item.id).catch(report);
      };
      host.append(option);
    }
    previous.delete(item.id);
    option.firstChild.textContent=label(item.id);
    option.lastChild.textContent=item.paused?t('paused'):item.online||'';
    option.title=item.id;
    option.classList.toggle('selected',item.id===current);
    option.setAttribute('aria-pressed',String(item.id===current));
  }
  for(const stale of previous.values())stale.remove();
}

function renderDevices(){
  const host=$('devices');
  const online=data.devices.filter(d=>!d.paused).length;
  $('count').textContent=online+' / '+data.capacity;
  if(!data.devices.length){host.replaceChildren(el('div','empty',t('empty')));return;}
  const previous=new Map(Array.from(host.children,n=>[n.dataset.id,n]));
  const seen=new Set(), duplicates=new Set();
  for(const d of data.devices){
    if(seen.has(d.name))duplicates.add(d.name);
    seen.add(d.name);
  }
  for(const d of data.devices){
    let row=previous.get(d.id);
    if(!row){
      row=el('div','row device');
      row.dataset.id=d.id;
      row.append(el('div','avatar'),el('span','name'),el('span','meta state'),el('span','meta latency'),el('button',''));
      host.append(row);
    }
    previous.delete(d.id);
    const [avatar,name,state,ping,button]=row.children;
    avatar.textContent=Array.from(d.name)[0]||'·';
    name.textContent=d.name+(duplicates.has(d.name)?' · '+d.id.slice(-4):'');
    name.title=d.name+' · '+d.id.slice(-6);
    state.textContent=t(d.paused?'paused':d.editing?'editing':'online');
    ping.textContent=d.paused?Math.max(1,Math.ceil((d.until-Date.now())/60000))+(zh?' 分':' min'):
      Number.isInteger(d.latency)?d.latency+' ms':'—';
    button.textContent=t(d.paused?'resume':'pause');
    button.onclick=()=>d.paused?mutate('resume',{id:d.id}):ask('pause',d);
  }
  for(const stale of previous.values())stale.remove();
}
function render(){
  $('connection').textContent=t($('connection').classList.contains('down')?'offline':'online');
  $('version').textContent='v'+data.version+(data.stage==='Beta'?' Beta':'');
  $('teamCount').textContent=data.teams.length;
  $('bookCount').textContent=data.books.length;
  choices($('teamlist'),data.teams,team,'team');
  choices($('booklist'),data.books,book,'book');
  $('team-title').textContent=labelTeam(team);
  $('title').textContent=labelBook(book);
  $('suspend').textContent=t(data.teamPaused?'resumeTeam':'pauseTeam');
  $('book-suspend').textContent=t(data.bookPaused?'resumeBook':'pauseBook');
  $('paused').hidden=!(data.teamPaused||data.bookPaused);
  $('paused').textContent=t(data.teamPaused?'teamPaused':'bookPaused');
  $('address').value=location.origin+data.path;
  $('local').hidden=!['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  $('revision').textContent=data.revision?t('revision')+' '+data.revision:'';
  renderDevices();
}

let pendingAction;
function ask(action, device) {
  if(changing||installing||refreshing)return;
  const add=action==='create'||action==='addBook';
  const target=action==='pauseTeam'?labelTeam(team):action==='pauseBook'?labelBook(book):device?.name;
  pendingAction={action,device,add};
  $('question').textContent=add?t(action==='create'?'add':'addBook'):t(action)+' · '+target;
  $('explain').textContent=add?t('format'):t(action==='pauseTeam'?'teamWarning':action==='pauseBook'?'bookWarning':'pauseWarning');
  $('entry').hidden=!add;
  $('entry').value='';
  $('entry').placeholder=t(action==='create'?'teamName':'bookName');
  $('entry').setAttribute('aria-label',$('entry').placeholder);
  $('error').textContent='';
  $('confirm').textContent=t(add?'create':'pause');
  $('prompt').showModal();
  (add?$('entry'):$('cancel')).focus();
}
$('add').onclick=()=>ask('create');
$('add-book').onclick=()=>ask('addBook');
$('suspend').onclick=()=>data.teamPaused?mutate('resumeTeam'):ask('pauseTeam');
$('book-suspend').onclick=()=>data.bookPaused?mutate('resumeBook'):ask('pauseBook');
$('cancel').onclick=()=>$('prompt').close();
$('prompt').oncancel=e=>{if(changing)e.preventDefault();};
$('form').onsubmit=e=>{
  e.preventDefault();
  const {action,add,device}=pendingAction;
  const name=$('entry').value.trim().toLowerCase();
  if(add&&!/^[a-z][a-z0-9-]{0,30}$/.test(name)){
    $('error').textContent=t('format');$('entry').focus();return;
  }
  mutate(action,add?{name}:device?{id:device.id}:{});
};
async function mutate(action,values={}) {
  if(changing||installing)return;
  const start=session;
  changing=true;
  $('confirm').disabled=$('cancel').disabled=true;
  try{
    await api(action,values);
    $('prompt').close();
    if(action==='create')await status(values.name,'main');
    else if(action==='addBook')await status(team,values.name);
    else await status();
    if(action==='create'||action==='addBook'){
      const host=action==='create'?$('teamlist'):$('booklist');
      host.scrollTop=host.scrollHeight;
    }
  }catch(e){report(e);}
  finally{
    if(start===session)changing=false;
    $('confirm').disabled=$('cancel').disabled=false;
  }
}
async function copy(secret) {
  const selected=data.path, start=session;
  try{
    const value=secret?(await api('code')).code:$('address').value;
    if(start!==session||selected!==data.path)return;
    try{await navigator.clipboard.writeText(value);notify(t('copied'));}
    catch{
      // A delayed clipboard failure must not cover a newer prompt.
      if(start!==session||selected!==data.path||document.querySelector('dialog[open]'))return;
      $('clip').value=value;
      $('manual').showModal();
      $('clip').select();
    }
  }catch(e){report(e);}
}
$('copy').onclick=()=>copy(false);
$('secret').onclick=()=>copy(true);
$('address').onfocus=()=>$('address').select();
$('manual').onclose=()=>{$('clip').value='';};
$('done').onclick=()=>$('manual').close();
$('snapshot').onclick=async()=>{
  $('snapshot').disabled=true;
  try{
    const result=await api('backup');
    notify(result.filename?t('saved')+' · '+result.filename:t('noData'));
  }catch(e){report(e);}
  finally{$('snapshot').disabled=false;}
};

function renderOffer(){
  $('offer').hidden=!release;
  if(!release)return;
  $('available').textContent='Quinternion '+release.version;
  const notes=$('notes');
  notes.replaceChildren();
  for(const row of release.releases){
    if(release.releases.length>1)notes.append(el('h3','', 'v'+row.version));
    notes.append(el('p','',row[zh?'zh-CN':'en']||row.en));
  }
  $('restart').textContent=t(data.managed?'restart':'unmanaged');
  $('install').hidden=!data.managed;
  $('install').textContent=t(installing?'installing':'apply');
}
$('later').onclick=()=>{release=null;renderOffer();};
$('check').onclick=async()=>{
  $('check').disabled=true;
  $('check').textContent=t('checking');
  try{
    const result=await api('check');
    release=result.status==='available'?result:null;
    renderOffer();
    if(!release)notify(t(result.status));
  }catch(e){report(e);}
  finally{$('check').disabled=false;$('check').textContent=t('check');}
};
$('install').onclick=async()=>{
  if(!release||!data.managed||installing||changing)return;
  const start=session,target=release.version;
  installing=true;
  $('install').disabled=$('later').disabled=$('check').disabled=true;
  $('groups').inert=$('team').inert=true;
  renderOffer();
  try{
    await api('install',{version:target});
    // The launcher briefly stops accepting connections. Require the expected
    // version from the new worker before showing a successful update.
    const end=Date.now()+55000;
    while(start===session&&Date.now()<end){
      await new Promise(resolve=>setTimeout(resolve,1400));
      if(start!==session)return;
      try{
        await status();
        if(start!==session)return;
        if(data.version===target){
          release=null;
          notify(t('updated'));
          return;
        }
      }catch(e){if(e.message==='auth')throw e;}
    }
    if(start===session)notify(t('verify'));
  }catch(e){report(e);}
  finally{
    installing=false;
    $('install').disabled=$('later').disabled=$('check').disabled=false;
    $('groups').inert=$('team').inert=false;
    renderOffer();
  }
};
translate();
