'use strict';

// Only interface preferences persist. Admin and book codes never enter URLs or storage.
const $ = id => document.getElementById(id);
const root = document.documentElement;
const messages = {
  unit:['Unit','单位'],maximum:['Max','最大'],
  records:['Activity','记录'],directory:['Directory','目录'],
  close:['Close','关闭'],
  searchTeams:['Find team','查找团队'],
  searchBooks:['Find book','查找作品'],
  overview:['Book overview','作品总览'],
  previous:['Previous','上一页'],
  next:['Next','下一页'],
  noResults:['No matches','没有匹配项'],
  running:['Active','运行中'],
  editLimits:['Edit limits','调整限额'],
  saveLimits:['Save limits','保存限额'],
  confirmLimits:['Confirm changes','确认调整'],
  defaults:['Use defaults','恢复默认'],
  day:['Daily','每日'],
  month:['Monthly','每月'],
  dayTraffic:['Daily transfer','今日流量'],
  monthTraffic:['Monthly transfer','本月流量'],
  members:['Online devices','在线人数'],
  trafficBytes:['Transfer','流量上限'],
  bookBytes:['Book size','作品容量'],
  fileBytes:['Image file size','单图大小'],
  galleryBytes:['Image storage','图床容量'],
  galleryCount:['Unique images','图片张数'],
  gallery:['Image library','图床空间'],
  book:['Book','作品'],
  single:['Per image','单图上限'],
  seats:['devices','人'],
  images:['images','张'],
  noLimit:['Unlimited','不限'],
  off:['Off','停用'],
  blockedUploads:['Uploads disabled','已禁止上传'],
  thisWeek:['7 days','7 天'],
  thisMonth:['30 days','30 天'],
  trafficTrend:['Transfer history','流量趋势'],
  inbound:['Upload','上行'],
  outbound:['Download','下行'],
  noTraffic:['No traffic yet','暂无流量'],
  requests:['requests','次请求'],
  trafficHelp:['Combined uploads and downloads, reset at 00:00 UTC.','上行和下行合计，按 UTC 零点结算'],
  memberHelp:['One connected device per seat','同一设备占用一个名额'],
  galleryHelp:['Includes thumbnails. Zero disables uploads.','包含缩略图，设为 0 禁止上传'],
  countHelp:['Duplicate images count once. Zero is unlimited.','相同图片只计一次，设为 0 不限'],
  bookHelp:['Includes revisions and Trash','包含历史和回收站'],
  fileHelp:['WebP received by the server','服务端收到的 WebP 文件'],
  limitRange:['Allowed range','可用范围'],
  limits:['Invalid limits. Check the values and units.','限额无效，请核对数值和单位'],
  limitSaved:['Limits saved','限额已保存'],
  conflict:['Another administrator updated this book. Reload its limits before saving.','其他管理员已经调整此作品，请重新载入限额再修改'],
  reload:['Reload limits','重新载入'],
  warnMembers:['The first connected devices keep their seats. Later arrivals will lose sync.','按加入顺序保留名额，超出的设备将暂时无法同步'],
  warnTraffic:['The current transfer budget will be exhausted. Sync will pause.','本周期流量将耗尽，作品同步将暂停'],
  warnBook:['Only changes that do not increase book size will be accepted.','作品超出新上限，只允许不增加容量的修改'],
  warnGallery:['New images will be blocked. Existing images are kept.','将拦截新增图片，保留原有图片'],
  reached:['At limit','已达上限'],
  above:['Over limit','超出上限'],
  access:['Connection & backup','接入与备份'],
  noRevision:['No book uploaded','尚未上传作品'],
  emptyEvents:['No recent activity','暂无管理记录'],
  seen:['Last contact','最近活跃'],
  latency:['Latency','延迟'],
  state:['Status','状态'],
  device:['Device','设备'],
  pending:['Joining','连接中'],
  snapshot:['Snapshot saved','保存备份'],
  eventLimits:['Changed limits','修改限额'],
  denied:['Limit reached','限额拦截'],
  eventDefaults:['Restored defaults','恢复默认限额'],
  period:['Period','统计周期'],
  busyBook:['Loading book…','正在读取作品…'],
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
  local: ['Local only. Use an HTTPS domain for other devices.', '仅本机可用，跨设备请使用 HTTPS 域名'],
  devices: ['Online devices', '在线设备'],
  refresh: ['Refresh', '刷新'],
  refreshed: ['Refreshed', '已刷新'],
  empty: ['No devices online', '暂无在线设备'],
  editing: ['Editing', '编辑中'],
  writing: ['editing', '人编辑中'],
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

const symbols={
  more:'M5 12h.01M12 12h.01M19 12h.01',
  sidebar:'M3 4h18v16H3zM9 4v16',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 0 1 6 0c0 2-3 2-3 5m0 3h.01',
  book:'M3 4.5c3.1-1.2 6.1-.7 9 1.5c2.9-2.2 5.9-2.7 9-1.5v15c-3.4-1.2-6-.7-9 1-3-1.7-5.6-2.2-9-1zM12 6v14.5M6 8h1.5l1.5.6',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19',
  moon:'M20.5 14.5a9 9 0 1 1-11-11 8.6 8.6 0 0 0 11 11Z',
  exit:'M11 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6M10 12h11m-5-5 5 5-5 5',
  close:'M6 6l12 12M18 6 6 18',plus:'M12 4v16M4 12h16',right:'m9 5 7 7-7 7',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  table:'M3 4h18v16H3zM3 9h18M9 9v11M3 14h18',
  refresh:'M20 10a8 8 0 1 0-1 6M20 4v6h-6',
  sliders:'M4 7h5m5 0h6M4 17h10m5 0h1M14 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M19 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  copy:'M9 8h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM4 16H3V5a2 2 0 0 1 2-2h10v1',
  key:'M14 15a6 6 0 1 0-5-5L3 16v5h5v-3h3l3-3ZM16 8h.01',
  archive:'M4 8h16v12H4zM3 4h18v4H3zM10 12h4',
  members:'M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM3 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1m0-16a4 4 0 0 1 0 8m2 3a5 5 0 0 1 2 4v1',
  trafficBytes:'M7 20V4L3 8M7 4l4 4m6-4v16l-4-4m4 4 4-4',
  bookBytes:'M6 3h9l4 4v14H5V3zM14 3v5h5M9 12h6m-6 4h5',
  galleryBytes:'M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M15 9h.01',
  team:'M4 21V5l10-2v18m0-12h6v12M2 21h20M8 8h2m-2 4h2m-2 4h2',
  pause:'M8 5v14M16 5v14', play:'M6 4l13 8-13 8z',history:'M3 10V4m0 6h6M3 10a9 9 0 1 1 2 8m7-11v5l3 2',
  device:'M3 4h18v13H3zM12 17v3M8 20h8',
};
function icon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',symbols[name]);svg.append(path);return svg;
}
for(const node of document.querySelectorAll('[data-icon]'))node.append(icon(node.dataset.icon));
const unitSizes={B:1,KiB:1024,MiB:1048576,GiB:1073741824,TiB:1099511627776,PiB:1125899906842624};
const unitFor=n=>Object.keys(unitSizes).reverse().find(u=>n>=unitSizes[u])||'B';
const fmt=(n,precision=2)=>n.toLocaleString(zh?'zh-CN':'en-US',{maximumFractionDigits:precision});
function bytes(n){
  const unit=unitFor(n);
  return fmt(n/unitSizes[unit])+' '+unit;
}
function pretty(key,value){
  if(!value&&(key==='trafficBytes'||key==='galleryCount'))return t('noLimit');
  if(key==='period')return t(value);
  if(key==='members'||key==='galleryCount')return fmt(value,0)+' '+t(key==='members'?'seats':'images');
  return bytes(value);
}
const categoryLabel=k=>t(k==='galleryBytes'?'gallery':k);
const flow=d=>d.rx+d.tx;
const usage=d=>({...d.usage,trafficBytes:flow(d.limits.period==='day'?d.traffic.today:d.traffic.month)});
const alertLevel=(obj,key)=>{
  const max=obj.limits[key],used=obj.usage[key];
  if(!max)return key==='galleryBytes'?'off':'normal';
  return used>=max?'high':used>=.8*max?'warn':'normal';
};
let days=7,chartSignature='',recordsSignature='',overviewPage=0,editing=null,overviewSeq=0;

let code='', team='default', book='main', data, release;
let session=0, sequence=0, refreshing=false, installing=false, changing=false;
let notification;
const small=matchMedia('(max-width:820px)');
function directory(open=false){
  open=Boolean(open&&small.matches&&data);
  $('groups').classList.toggle('open',open);
  $('shade').hidden=!open;
  $('menu').hidden=!small.matches||!data;
  $('menu').setAttribute('aria-expanded',String(open));
  $('team').inert=open||installing;
  if(open)$('groups').querySelector('.selected')?.focus({preventScroll:true});
}
$('menu').onclick=()=>directory(true);
$('shade').onclick=()=>directory();
small.addEventListener('change',()=>directory());
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!document.querySelector('dialog[open]')&&$('groups').classList.contains('open')){
    directory();$('menu').focus();
  }
});
function showDialog(id){
  const d=$(id);
  if(d.classList.contains('closing')){clearTimeout(d.exitTimer);d.classList.remove('closing');}
  d.inert=false;
  if(!d.open)d.showModal();
}
function closeDialog(id){
  const d=$(id);
  if(!d.open||d.classList.contains('closing'))return;
  if(document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches){d.close();return;}
  d.inert=true;
  d.classList.add('closing');
  d.exitTimer=setTimeout(()=>{d.classList.remove('closing');d.close();},135);
}
for(const d of document.querySelectorAll('dialog')){
  d.addEventListener('cancel',e=>{
    e.preventDefault();
    if(!changing&&!installing)closeDialog(d.id);
  });
  d.addEventListener('close',()=>{
    if(d.open)return;
    clearTimeout(d.exitTimer);d.classList.remove('closing');d.inert=false;
    if(d.contains($('toast'))){$('toast').hidden=true;document.querySelector('main').append($('toast'));}
  });
}
$('help-open').onclick=()=>showDialog('help');
$('help-close').onclick=()=>closeDialog('help');
$('service').onclick=()=>showDialog('service-dialog');
$('service-close').onclick=()=>{if(!installing)closeDialog('service-dialog')};

function notify(message) {
  const host=document.querySelector('dialog[open]:not(.closing)')||document.querySelector('main');
  if($('toast').parentNode!==host)host.append($('toast'));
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
  for(const input of document.querySelectorAll('[data-search]'))input.placeholder=t(input.dataset.search),input.setAttribute('aria-label',input.placeholder);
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
  $('limits').close();$('overview-dialog').close();
  editing=null;overviewSeq++;chartSignature=recordsSignature='';
  $('connection').hidden=$('service').hidden=$('navigation').hidden=true;
  $('service-dialog').close();$('help').close();directory();
  $('book-query').value=$('team-query').value='';
  for(const name of ['overview-body','policy-fields','metrics','chart','events','book-name'])$(name).replaceChildren();
  tab('traffic');
  $('clip').value=$('code').value=$('address').value='';
  for(const id of ['teamlist','booklist','devices','notes'])$(id).replaceChildren();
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
    if(team!==nextTeam)$('book-query').value='';
    if(team!==nextTeam||book!==nextBook)tab('traffic');
    team=nextTeam;book=nextBook;
    data=result;data.received=Date.now();
    $('connection').classList.remove('down');
    $('login').hidden=true;
    $('dashboard').hidden=$('out').hidden=$('navigation').hidden=$('service').hidden=false;
    $('menu').hidden=!small.matches;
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
  if(code&&data&&!refreshing&&!changing&&!installing&&!document.hidden&&!document.querySelector('dialog[open]')){
    status().catch(e=>{if(e.message==='auth')report(e);});
  }
}
setInterval(poll,8000);
document.addEventListener('visibilitychange',poll);
$('refresh').onclick=async()=>{
  try{await status();notify(t('refreshed'));}catch(e){report(e);}
};

function selectBook(nextTeam,nextBook){
  if(changing||installing)return;
  const start=session;
  // Keep the mobile directory open while the next team's book list loads.
  if(nextTeam===team)directory();
  changing=true;$('team').inert=$('groups').inert=true;
  status(nextTeam,nextBook).catch(report).finally(()=>{
    if(start===session){
      changing=false;
      $('groups').inert=false;
      $('team').inert=$('groups').classList.contains('open');
      if($('team').inert)$('booklist').querySelector('.selected')?.focus({preventScroll:true});
    }
  });
}

// Update existing buttons in place. The list can be polled while the
// administrator is typing a filter or scrolling through a large team.
function choices(host,items,current,kind){
  const isTeam=kind==='team';
  const needle=$(isTeam?'team-query':'book-query').value.trim().toLowerCase();
  const previous=new Map(Array.from(host.children,n=>[n.dataset.id,n]));
  let shown=0;
  for(const item of items){
    const name=isTeam?labelTeam(item.id):item.title||labelBook(item.id);
    let option=previous.get(item.id);
    if(!option){
      option=el('button','choice');option.dataset.id=item.id;
      option.append(icon(isTeam?'team':'book'),el('span','choice-name'),el('span','meta'));
      option.onclick=()=>{
        if((isTeam?team:book)!==item.id)selectBook(isTeam?item.id:team,isTeam?'main':item.id);
        else if(!isTeam)directory();
      };
      host.append(option);
    }
    previous.delete(item.id);
    option.hidden=!!needle&&![name,item.id].some(v=>v.toLowerCase().includes(needle));
    if(!option.hidden)shown++;
    option.children[1].textContent=name;
    option.lastChild.textContent=item.paused?t('paused'):'';
    option.title=name===item.id?name:name+' · '+item.id;
    option.classList.toggle('selected',item.id===current);
    option.setAttribute('aria-pressed',String(item.id===current));
  }
  for(const stale of previous.values())stale.remove();
  if(!shown)host.append(el('div','empty',t('noResults')));
}
function renderChoices(){
  $('team-filter').hidden=data.teams.length<=4&&!$('team-query').value;
  choices($('teamlist'),data.teams,team,'team');
  choices($('booklist'),data.books,book,'book');
}
$('team-query').oninput=$('book-query').oninput=()=>{if(data)renderChoices()};
function metricText(key,value){
  return key==='members'||key==='galleryCount'?fmt(value,0):bytes(value);
}
function drawMetrics(){
  const used=usage(data),alerts=[];
  const period=data.limits.period;
  for(const key of ['members','trafficBytes','bookBytes','galleryBytes']){
    let card=$('metric-'+key);
    if(!card){
      card=el('button','surface metric');card.id='metric-'+key;
      const head=el('span','metric-head'),value=el('span','metric-value');
      head.append(icon(key),el('span',''));
      value.append(el('strong',''),el('span','muted'));
      card.append(head,value,el('progress','track'));
      card.onclick=()=>openPolicy(key);
      $('metrics').append(card);
    }
    const [heading,value,track]=card.children;
    const name=key==='trafficBytes'?t(period==='day'?'dayTraffic':'monthTraffic'):categoryLabel(key);
    const amount=used[key],max=data.limits[key],level=alertLevel({usage:used,limits:data.limits},key);
    const limit=max?metricText(key,max):key==='galleryBytes'?'0 B':t('noLimit');
    card.dataset.level=level;
    heading.lastChild.textContent=name;
    const sameUnit=key!=='members'&&max>0&&unitFor(amount)===unitFor(max);
    value.firstChild.textContent=sameUnit?fmt(amount/unitSizes[unitFor(max)]):metricText(key,amount);
    value.lastChild.textContent='/ '+limit;
    track.max=Math.max(max,1);track.value=Math.min(amount,max);
    track.setAttribute('aria-label',name);
    const footnote=key==='galleryBytes'?fmt(used.galleryCount)+(data.limits.galleryCount?' / '+fmt(data.limits.galleryCount):'')+' '+t('images'):
      key==='members'?data.devices.filter(d=>d.editing).length+' '+t('writing'):
      key==='trafficBytes'?fmt((period==='day'?data.traffic.today:data.traffic.month).requests)+' '+t('requests'):
      t('single')+' '+bytes(data.limits.fileBytes);

    if(level==='high'||level==='off')alerts.push(level==='off'?t('blockedUploads'):name+' · '+t(amount>max?'above':'reached'));
    card.title=name+' · '+fmt(amount,0)+(key==='members'?'':' B')+' / '+limit+' · '+footnote;
  }
  if(alertLevel(data,'galleryCount')==='high')alerts.push(t('galleryCount')+' · '+t('reached'));
  $('alerts').hidden=!alerts.length;$('alerts').textContent=alerts.join('　');
}
function chart(){
  const id=JSON.stringify([zh,days,data.traffic.day,data.traffic.series]);
  if(id===chartSignature)return;
  chartSignature=id;
  const end=Date.parse(data.traffic.day);
  const map=new Map(data.traffic.series.map(row=>[row.day,row]));
  const samples=Array.from({length:days},(_,i)=>{
    const day=new Date(end-(days-1-i)*86400000).toISOString().slice(0,10);
    return map.get(day)||{day,rx:0,tx:0,requests:0};
  });
  const rx=samples.reduce((n,d)=>n+d.rx,0),tx=samples.reduce((n,d)=>n+d.tx,0);
  $('rx').textContent=bytes(rx);$('tx').textContent=bytes(tx);
  const area=$('chart');area.replaceChildren();
  area.dataset.days=days;
  for(const b of $('range').children){
    b.textContent=t(b.dataset.days==='7'?'thisWeek':'thisMonth');
    b.setAttribute('aria-pressed',String(+b.dataset.days===days));
  }
  const caption=$('chart-info');
  caption.textContent='';
  const peak=Math.max(...samples.map(flow));
  if(!peak){
    const empty=el('div','empty',t('noTraffic'));empty.prepend(icon('trafficBytes'));area.append(empty);return;
  }
  const grid=el('div','chart-grid'),scale=el('div','scale'),columns=el('div','columns');
  for(const n of [peak,peak/2,0])scale.append(el('span','',bytes(n)));
  for(const [i,d] of samples.entries()){
    const col=el('button','bar');
    const legend=d.day+' · '+t('inbound')+' '+bytes(d.rx)+' · '+t('outbound')+' '+bytes(d.tx);
    col.setAttribute('aria-label',legend);
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 10 100');svg.setAttribute('preserveAspectRatio','none');
    svg.setAttribute('aria-hidden','true');
    const a=d.rx?Math.max(1.5,100*d.rx/peak):0;
    const b=d.tx?Math.max(1.5,100*d.tx/peak):0;
    const factor=Math.min(1,100/(a+b));
    let y=100;
    for(const [direction,h] of [['rx',a*factor],['tx',b*factor]]){
      if(h===0)continue;
      const rect=document.createElementNS(svg.namespaceURI,'rect');
      rect.setAttribute('width','10');rect.setAttribute('height',h);rect.setAttribute('y',y-=h);
      rect.setAttribute('class',direction);svg.append(rect);
    }
    const tick=days===7||i===days-1||i%7===0&&i<days-5;
    col.append(svg,el('span','tick',tick?d.day.slice(5).replace('-','/'):''));
    const describe=active=>{
      $('rx').textContent=bytes(active?d.rx:rx);$('tx').textContent=bytes(active?d.tx:tx);
      caption.textContent=active?d.day:'';
    };
    col.onmouseenter=col.onfocus=col.onclick=()=>describe(true);
    col.onmouseleave=col.onblur=()=>describe(false);
    columns.append(col);
  }
  grid.append(scale,columns);area.append(grid);
}
for(const button of $('range').children)button.onclick=()=>{days=Number(button.dataset.days);chart();};
function stamp(at){
  return new Date(at).toLocaleString(zh?'zh-CN':'en-GB',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
}
function events(){
  const host=$('events');
  const signature=JSON.stringify([zh,data.path,data.activity]);
  if(recordsSignature===signature)return;
  recordsSignature=signature;host.replaceChildren();
  if(!data.activity.length){host.append(el('div','empty',t('emptyEvents')));return;}
  for(const event of data.activity){
    const row=el('div','event'),details=el('div','');
    const action={limits:'eventLimits',defaults:'eventDefaults',create:'add',backup:'snapshot'}[event.action]||event.action;
    const lines=[];
    if(event.action==='denied'&&event.details.limit)lines.push(t(event.details.limit));
    if(event.details.device)lines.push(t('device')+' · '+event.details.device);
    for(const [k,values] of Object.entries(event.details)){
      if(Array.isArray(values))lines.push(t(k)+' '+pretty(k,values[0])+' → '+pretty(k,values[1]));
    }
    details.append(el('strong','',t(action)));
    if(lines.length)details.append(el('p','muted',lines.join(' · ')));
    row.append(icon(action==='snapshot'?'archive':action==='eventLimits'?'sliders':'history'),details,el('time','muted',stamp(event.at)));
    host.append(row);
  }
}
const tabs=['traffic','devices','events'];
function tab(id){
  $('team').scrollTop=0;
  for(const name of tabs){
    const selected=id===name;
    $(name).hidden=!selected;
    $('tab-'+name).setAttribute('aria-selected',String(selected));
    $('tab-'+name).tabIndex=selected?0:-1;
  }
}
for(const name of tabs){
  const button=$('tab-'+name);
  button.onclick=()=>tab(name);
  button.onkeydown=e=>{
    if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
      e.preventDefault();
      const next=tabs[(tabs.indexOf(name)+(e.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length];
      const target=e.key==='Home'?tabs[0]:e.key==='End'?tabs.at(-1):next;
      tab(target);$('tab-'+target).focus();
    }
  };
}
tab('traffic');
function renderDevices(){
  const host=$('devices');
  $('tab-devices').title=t('devices')+' · '+data.usage.members+' / '+data.capacity;
  if(!data.devices.length){
    const empty=el('div','empty',t('empty'));empty.prepend(icon('device'));host.replaceChildren(empty);return;
  }
  const previous=new Map(Array.from(host.children,n=>[n.dataset.id,n]));
  const seen=new Set(),duplicates=new Set();
  for(const d of data.devices){if(seen.has(d.name))duplicates.add(d.name);seen.add(d.name);}
  for(const d of data.devices){
    let row=previous.get(d.id);
    if(!row){
      row=el('div','device');row.dataset.id=d.id;
      row.append(el('div','avatar'),el('span','name'),el('span','state'),el('span','muted latency'),el('span','muted seen'),el('button',''));
      host.append(row);
    }
    previous.delete(d.id);
    const [avatar,name,state,ping,last,button]=row.children;
    const who=d.name||t('device');
    avatar.textContent=Array.from(who)[0];
    name.textContent=who+(!d.name||duplicates.has(d.name)?' · '+d.id.slice(-4):'');
    name.title=who+' · '+d.id.slice(-6);
    const key=d.paused?'paused':d.pending?'pending':d.editing?'editing':'online';
    state.className='state '+key;state.textContent=t(key);
    ping.textContent=d.paused?Math.max(1,Math.ceil((d.until-Date.now())/60000))+(zh?' 分':' min'):
      Number.isInteger(d.latency)?d.latency+' ms':'—';
    ping.title=t('latency');
    last.textContent=new Date(d.last).toTimeString().slice(0,8);last.title=t('seen');
    button.textContent=t(d.paused?'resume':'pause');
    button.onclick=()=>d.paused?mutate('resume',{id:d.id}):ask('pause',{...d,name:name.textContent});
  }
  for(const stale of previous.values())stale.remove();
}
function render(){
  $('connection').textContent=t($('connection').classList.contains('down')?'offline':'online');
  $('connection').hidden=false;
  $('version').textContent='v'+data.version+(data.stage==='Beta'?' Beta':'');
  renderChoices();
  $('team').dataset.team=team;
  $('team').dataset.book=book;
  $('book-name').textContent=data.title||labelBook(book);
  $('book-name').title=team+' / '+book+' · '+$('book-name').textContent;
  $('suspend').replaceChildren(icon(data.teamPaused?'play':'pause'),el('span','',t(data.teamPaused?'resumeTeam':'pauseTeam')));
  $('book-suspend').textContent=t(data.bookPaused?'resumeBook':'pauseBook');
  $('paused').hidden=!(data.teamPaused||data.bookPaused);
  $('paused').textContent=t(data.teamPaused?'teamPaused':data.bookPaused?'bookPaused':'running');
  $('address').value=location.origin+data.path;
  $('address').title=['localhost','127.0.0.1','[::1]'].includes(location.hostname)?t('local'):$('address').value;
  $('snapshot').title=data.revision?t('revision')+' '+data.revision:t('noRevision');
  $('refresh').title=t('refresh')+' · '+new Date(data.received).toTimeString().slice(0,8);
  drawMetrics();chart();renderDevices();events();
}

let pendingAction;
function ask(action, device) {
  if(changing||installing)return;
  const add=action==='create'||action==='addBook';
  const target=action==='pauseTeam'?labelTeam(team):action==='pauseBook'?(data.title||labelBook(book)):device?.name;
  pendingAction={action,device,add};
  $('question').textContent=add?t(action==='create'?'add':'addBook'):t(action)+' · '+target;
  $('explain').hidden=add;
  $('entry').title=t('format');
  $('explain').textContent=add?'':t(action==='pauseTeam'?'teamWarning':action==='pauseBook'?'bookWarning':'pauseWarning');
  $('entry').hidden=!add;
  $('entry').value='';
  $('entry').placeholder=t(action==='create'?'teamName':'bookName');
  $('entry').setAttribute('aria-label',$('entry').placeholder);
  $('error').textContent='';
  $('confirm').textContent=t(add?'create':'pause');
  showDialog('prompt');
  (add?$('entry'):$('cancel')).focus();
}
$('add').onclick=()=>ask('create');
$('add-book').onclick=()=>ask('addBook');
$('suspend').onclick=()=>data.teamPaused?mutate('resumeTeam'):ask('pauseTeam');
$('book-suspend').onclick=()=>data.bookPaused?mutate('resumeBook'):ask('pauseBook');
$('cancel').onclick=()=>closeDialog('prompt');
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
    closeDialog('prompt');directory();
    if(action==='create')$('team-query').value='';
    if(action==='addBook')$('book-query').value='';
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
      showDialog('manual');
      $('clip').select();
    }
  }catch(e){report(e);}
}
$('copy').onclick=()=>copy(false);
$('secret').onclick=()=>copy(true);
$('address').onfocus=()=>$('address').select();
$('manual').onclose=()=>{$('clip').value='';};
$('done').onclick=()=>closeDialog('manual');
$('snapshot').onclick=async()=>{
  $('snapshot').disabled=true;
  try{
    const result=await api('backup');
    notify(result.filename?t('saved')+' · '+result.filename:t('noData'));
  }catch(e){report(e);}
  finally{$('snapshot').disabled=false;}
};

const limitKeys=['members','trafficBytes','bookBytes','fileBytes','galleryBytes','galleryCount'];
const hints=['memberHelp','trafficHelp','bookHelp','fileHelp','galleryHelp','countHelp'];
function showIssue(message,field){
  $('policy-error').textContent=message;
  $('policy-error').hidden=!message;
  if(field){field.setAttribute('aria-invalid','true');field.focus();}
}
function buildFields(values){
  const host=$('policy-fields');
  host.replaceChildren();
  for(const [index,key] of limitKeys.entries()){
    const [lo,hi]=data.bounds[key];
    const row=el('div','policy-row');
    const label=el('label','',t(key));
    const hint=t(hints[index]);
    const input=el('input','');
    input.type='number';input.id='limit-'+key;input.name=key;
    input.autocomplete='off';input.inputMode='decimal';input.step='any';
    label.htmlFor=input.id;label.title=hint;input.setAttribute('aria-description',hint);
    const controls=el('div','limit-control');
    if(key==='trafficBytes'){
      const period=el('select','period');
      period.id='period';period.setAttribute('aria-label',t('period'));
      for(const value of ['none','day','month'])period.add(new Option(t(value==='none'?'noLimit':value),value));
      period.value=values[key]?values.period:'none';
      controls.append(period);
    }
    const group=el('div','quantity');
    group.append(input);
    controls.append(group);
    if(key==='galleryCount'||key==='galleryBytes'){
      const choice=el('label','limit-switch');
      const toggle=el('input','');
      toggle.type='checkbox';toggle.id='toggle-'+key;
      toggle.checked=!values[key];
      choice.append(toggle,t(key==='galleryCount'?'noLimit':'off'));
      controls.prepend(choice);
      input.disabled=toggle.checked;
      toggle.onchange=()=>{
        input.disabled=toggle.checked;
        const unit=$('unit-'+key);
        if(unit)unit.disabled=toggle.checked;
        if(!toggle.checked){
          if(input.value==='0')input.value=key==='galleryCount'?'100':'512';
          input.focus();input.select();
        }
      };
      input.addEventListener('change',()=>{
        if(input.valueAsNumber===0){toggle.checked=true;toggle.onchange();}
      });
    }
    if(key==='members'||key==='galleryCount'){
      input.inputMode='numeric';input.step=1;input.min=lo;input.max=hi;input.value=values[key];
      group.append(el('span','unit',t(key==='members'?'seats':'images')));
    }else{
      const unit=el('select','unit');unit.id='unit-'+key;unit.setAttribute('aria-label',t(key)+' · '+t('unit'));
      for(const [name,size] of Object.entries(unitSizes)){
        if(size<=hi)unit.add(new Option(name,name));
      }
      unit.value=values[key]?unitFor(values[key]):key==='trafficBytes'?'GiB':'MiB';
      input.value=values[key]/unitSizes[unit.value];
      group.append(unit);
      const update=()=>{
        const off=key==='trafficBytes'?controls.firstChild.value==='none':key==='galleryBytes'&&controls.querySelector('input[type=checkbox]').checked;
        input.disabled=unit.disabled=off;
        if(!off&&key==='trafficBytes'&&input.value==='0')input.value='1';
        input.min=lo/unitSizes[unit.value];input.max=hi/unitSizes[unit.value];
        label.title=hint+' · '+t('maximum')+' '+bytes(hi);
      };
      unit.onchange=update;
      if(key==='trafficBytes')controls.firstChild.onchange=update;
      update();
    }
    row.append(label,controls);
    host.append(row);
  }
}
function getLimits(notifyError=false){
  const result={period:$('period').value==='none'?data.limits.period:$('period').value};
  for(const key of limitKeys){
    const input=$('limit-'+key),select=$('unit-'+key);
    const [min,max]=data.bounds[key];
    const number=input.valueAsNumber;
    const value=input.disabled?0:number*(select?unitSizes[select.value]:1);
    if(!Number.isFinite(value)||value<min||value>max||(!select&&!Number.isInteger(value))||
      (key==='trafficBytes'&&!input.disabled&&value<1)||(value>0&&value<1)){
      if(notifyError){
        const range=select?(min===0?'0 B':bytes(min))+' – '+bytes(max):fmt(min)+' – '+fmt(max);
        showIssue(t(key)+' · '+t('limitRange')+' '+range,input);
      }
      return null;
    }
    result[key]=Math.round(value);
  }
  return result;
}
function impact(values){
  const warnings=[];
  if(values){
    const old=data.limits,s=data.usage;
    if(values.members<old.members&&values.members<s.members){
      const affected=data.devices.filter(d=>!d.paused).slice(values.members);
      const names=affected.slice(0,4).map(d=>d.name||d.id.slice(-6)).join(' · ');
      warnings.push(t('warnMembers')+' ('+affected.length+') '+names+(affected.length>4?'…':''));
    }
    const traffic=flow(values.period==='day'?data.traffic.today:data.traffic.month);
    if((values.period!==old.period||values.trafficBytes!==old.trafficBytes)&&values.trafficBytes&&traffic>=values.trafficBytes)
      warnings.push(t('warnTraffic'));
    if(values.bookBytes<old.bookBytes&&values.bookBytes<s.bookBytes)warnings.push(t('warnBook'));
    if((values.galleryBytes!==old.galleryBytes&&values.galleryBytes<=s.galleryBytes)||
        (values.galleryCount!==old.galleryCount&&values.galleryCount&&values.galleryCount<=s.galleryCount))warnings.push(t('warnGallery'));
  }
  const warning=$('policy-warning');
  warning.hidden=!warnings.length;
  warning.replaceChildren(...warnings.map(value=>el('p','',value)));
  return warnings.length>0;
}
function updatePolicy(){
  if(!editing||changing)return;
  editing.confirmed=false;editing.reset=false;
  for(const input of $('policy').querySelectorAll('[aria-invalid]'))input.removeAttribute('aria-invalid');
  showIssue('');
  const next=getLimits();
  impact(next);
  $('policy-save').textContent=t('saveLimits');
  $('policy-save').disabled=editing.stale||!!next&&Object.keys(data.limits).every(key=>next[key]===data.limits[key]);
}
function openPolicy(focus='members'){
  if(changing||installing||!data)return;
  // A background status request issued before the form opened cannot replace
  // the version, target or values against which this draft will be checked.
  sequence++;refreshing=false;
  editing={team,book,version:data.policyVersion,reset:false,confirmed:false};
  $('limits-title').title=team+' / '+book+(data.title?' · '+data.title:'');
  $('policy-reset').textContent=t('defaults');
  buildFields(data.limits);updatePolicy();
  showDialog('limits');
  const input=$('limit-'+focus);
  (input.disabled?($('toggle-'+focus)||$('period')):input).focus({preventScroll:true});
  if(!input.disabled)input.select();
}
$('edit-limits').onclick=()=>openPolicy();
$('policy').oninput=updatePolicy;
$('policy').onchange=updatePolicy;
$('policy-close').onclick=$('policy-cancel').onclick=()=>{if(!changing)closeDialog('limits')};
$('limits').oncancel=e=>{if(changing)e.preventDefault()};
$('limits').onclose=()=>{if(!$('limits').open)editing=null};
$('policy-reset').onclick=async()=>{
  if(!editing||changing)return;
  if(editing.stale){
    const owner=editing;
    try{
      await status(owner.team,owner.book);
      if(owner!==editing||!$('limits').open)return;
      $('limits').close();openPolicy();
    }catch(e){report(e);}
    return;
  }
  buildFields(data.defaults);updatePolicy();
  editing.reset=true;
  $('policy-save').disabled=!data.custom.length;
  $('policy-save').textContent=t('saveLimits');
  $('policy-save').focus();
};
$('policy').onsubmit=async e=>{
  e.preventDefault();
  if(changing||!editing||editing.stale||$('policy-save').disabled)return;
  const proposed=editing.reset?data.defaults:getLimits(true);
  if(!proposed)return;
  const owner=editing,start=session;
  const limits=Object.fromEntries(Object.entries(proposed).filter(([key,value])=>value!==data.limits[key]));
  const extra={team:owner.team,book:owner.book,policyVersion:owner.version,limits};
  changing=true;$('policy').inert=true;
  try{
    // Polling pauses while editing. Check the current audience and usage
    // again so newly affected writers aren't silently disconnected.
    const latest=await api('status',{team:owner.team,book:owner.book});
    if(start!==session||editing!==owner)return;
    if(latest.policyVersion!==owner.version)throw Error('conflict');
    data=latest;data.received=Date.now();
    if(impact(proposed)){
      const affected=latest.devices.filter(d=>!d.paused).slice(proposed.members).map(d=>d.id);
      const decision=JSON.stringify([proposed,affected,$('policy-warning').textContent]);
      if(owner.confirmed!==decision){
        owner.confirmed=decision;
        $('policy-save').textContent=t('confirmLimits');
        $('policy-warning').scrollIntoView({block:'nearest'});
        return;
      }
    }
    const result=await api(owner.reset?'resetLimits':'setLimits',extra);
    if(start!==session||owner!==editing)return;
    Object.assign(data,{limits:result.limits,policyVersion:result.policyVersion,capacity:result.limits.members});
    closeDialog('limits');
    render();notify(t('limitSaved'));
    await status(owner.team,owner.book);
  }catch(error){
    if(start!==session)return;
    if(error.message==='auth'||!$('limits').open){report(error);return;}
    if(error.message==='conflict'){
      owner.stale=true;
      $('policy-save').disabled=true;
      $('policy-reset').textContent=t('reload');
    }
    showIssue(t(error.message));
  }finally{
    if(session===start)changing=false;
    $('policy').inert=false;
  }
};
let overviewLoading=false;
async function overview(page){
  if(overviewLoading||installing||changing)return;
  const seq=++overviewSeq,host=$('overview-body');
  overviewLoading=true;
  host.replaceChildren(el('div','empty',t('busyBook')));
  $('prev-page').disabled=$('next-page').disabled=true;
  showDialog('overview-dialog');
  try{
    const result=await api('overview',{page});
    if(overviewSeq!==seq||!$('overview-dialog').open)return;
    overviewPage=result.page;
    $('page').textContent=(page+1)+' / '+result.pages;
    $('prev-page').disabled=!page;$('next-page').disabled=page+1===result.pages;
    const columns=['members','trafficBytes','bookBytes','galleryBytes'];
    const grid=el('div','book-grid');
    const head=el('div','overview-row column-head');
    for(const key of ['book',...columns])head.append(el('span','',categoryLabel(key)));
    grid.append(head);
    for(const entry of result.rows){
      const row=el('button','overview-row');
      const name=el('span','overview-name');
      name.append(el('strong','',entry.title||labelBook(entry.id)),el('span','muted',entry.id+(entry.paused?' · '+t('paused'):'')));
      row.append(name);
      for(const key of columns){
        const cell=el('span','overview-value');
        cell.dataset.level=alertLevel(entry,key);
        const n=entry.usage[key],max=entry.limits[key];
        const limit=max?metricText(key,max):key==='galleryBytes'?'0 B':t('noLimit');
        const title=key==='trafficBytes'?t(entry.limits.period==='month'?'monthTraffic':'dayTraffic'):categoryLabel(key);
        cell.append(el('span','narrow-label',title),el('b','',metricText(key,n)),el('span','muted','/ '+limit));
        cell.title=title+' · '+metricText(key,n)+' / '+limit;
        row.append(cell);
      }
      row.append(icon('right'));
      row.onclick=()=>{closeDialog('overview-dialog');selectBook(team,entry.id)};
      grid.append(row);
    }
    host.replaceChildren(grid);host.scrollTop=0;
  }catch(e){
    if(e.message==='auth')report(e);
    else if(overviewSeq===seq)host.replaceChildren(el('p','warning',t(e.message)));
  }finally{if(overviewSeq===seq)overviewLoading=false}
}
$('overview').onclick=()=>overview(0);
$('prev-page').onclick=()=>overview(overviewPage-1);
$('next-page').onclick=()=>overview(overviewPage+1);
$('overview-close').onclick=()=>closeDialog('overview-dialog');
$('overview-dialog').onclose=()=>{overviewSeq++;overviewLoading=false;};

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
