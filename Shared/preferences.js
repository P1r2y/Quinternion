import {checked,defaults,prefFields,agentFields,parseSettings,brightness,contrast} from './setting-schema.js';
import {loadSettings} from './agent-transport.js';
import {imageKey,readBackground,writeBackground} from './background-image.js';

const fileKey='quinternion.setting.json', cacheKey='quinternion.options.last';
const mobile=!!window.QuinternionAndroid;
const initial=defaults(mobile);
const system=matchMedia('(prefers-color-scheme: dark)');
const native=()=>!!window.desktop?.rust||typeof window.QuinternionAndroid?.invoke==='function';
const invoke=(action,value)=>window.__TAURI__.core.invoke('agent_settings',{action,value});
const serialize=data=>JSON.stringify(data,null,2)+'\n';
let prefs=initial,raw=null,invalid=false,blocked=false,modified=false,started=false,applying=false;
let timer,chain=Promise.resolve(),editor=false,background=null,lastSurface='';
function installBackground(asset){
  if(background===asset)return;
  if(background)URL.revokeObjectURL(background.url);
  background=asset;
  const root=document.documentElement;
  if(asset){
    asset.url=URL.createObjectURL(asset.blob);
    root.style.setProperty('--wallpaper','url("'+asset.url+'")');
  }else root.style.removeProperty('--wallpaper');
  root.toggleAttribute('data-wallpaper',!!asset);
}
function serial(fn){
  const result=chain.then(fn,fn);
  chain=result.catch(()=>{});
  return result;
}
function cache(){
  try{const text=serialize(prefs);if(localStorage.getItem(cacheKey)!==text)localStorage.setItem(cacheKey,text);}catch{}
}
function migrated(book){
  const data=defaults(mobile);
  const assign=(k,v)=>{if(v!=null)try{data[k]=checked(k,v,mobile);}catch{}};
  for(const [key,name] of Object.entries(prefFields))assign(key,book.prefs?.[name]);
  const display=loadSettings().display;
  for(const [key,name] of Object.entries(agentFields))assign(key,display?.[name]);
  data['ui.language']=Locale.en?'en':'zh-CN';
  for(const [k,source] of [['ui.scale','ui-scale'],['history.intervalMinutes','quinternion-backup-interval']]){
    const v=localStorage.getItem(source);
    if(v!=null)assign(k,Number(v));
  }
  const map=localStorage.getItem('quinternion-minimap');
  if(map!=null)data['editor.minimap']=map==='yes';
  return data;
}
const actual=()=>native()?invoke('options_read').then(info=>info.value):Promise.resolve(localStorage.getItem(fileKey));
async function save(asset=background){
  if(!modified||invalid||blocked)return;
  const content=serialize(prefs);
  const upload=asset&&asset.name===prefs[imageKey]&&(asset!==background||raw===null);
  if(native()){
    const image=upload?await writeBackground(asset,true):undefined;
    await invoke('options_write',JSON.stringify({previous:raw,content,image}));
  }else{
    if(upload)await writeBackground(asset,false);
    localStorage.setItem(fileKey,content);
    if(!prefs[imageKey]&&background)await writeBackground(null,false);
  }
  raw=content;
  if(!prefs[imageKey])installBackground(null);
  if(content===serialize(prefs))modified=false;
  cache();
}
function warn(e){
  const stale=String(e?.message||e)==='settings.changed';
  if(stale)blocked=true;
  if(window.App?.state)App.toast(stale?'配置文件已修改，请重新载入':'无法保存 setting.json');
}
function flush(){
  clearTimeout(timer);
  return serial(save).catch(warn);
}
function schedule(){
  if(!started||applying)return;
  if(invalid||blocked){App.toast('请先检查 setting.json');return;}
  modified=true;clearTimeout(timer);timer=setTimeout(flush,240);
}
function set(key,value){
  checked(key,value,mobile);
  if(prefs[key]===value)return;
  prefs={...prefs,[key]:value};schedule();
}
function capture(book){
  if(applying||!started)return;
  for(const [k,name] of Object.entries(prefFields)){
    const v=book.prefs?.[name]??initial[k];
    try{set(k,v)}catch{}
  }
}
function captureDisplay(display){
  for(const [k,name] of Object.entries(agentFields))if(typeof display[name]==='boolean')set(k,display[name]);
}
function applyBook(book){
  if(!book.prefs||typeof book.prefs!=='object'||Array.isArray(book.prefs))book.prefs={};
  for(const [k,name] of Object.entries(prefFields))book.prefs[name]=prefs[k];
}
function apply(){
  const book=App.state;
  if(!book)return;
  applying=true;
  try{
    applyBook(book);App.applyPrefs();App.resizeWriting();
    let mirror=false;
    const scale=String(prefs['ui.scale']);
    if(scale!==(localStorage.getItem('ui-scale')||'100')){
      localStorage.setItem('ui-scale',scale);Scaling.restore();mirror=true;
    }
    const minimap=prefs['editor.minimap']?'yes':'no';
    if(localStorage.getItem('quinternion-minimap')!==minimap){
      localStorage.setItem('quinternion-minimap',minimap);mirror=true;
    }
    Writer.showOverview?.(prefs['editor.minimap']);
    if(localStorage.getItem('quinternion-backup-interval')!==String(prefs['history.intervalMinutes']))mirror=true;
    Archives.period(prefs['history.intervalMinutes']);
    Agent.displayPreferences?.(prefs);
    const lang=prefs['ui.language'];
    if(lang!==localStorage.getItem('quinternion-language')){
      localStorage.setItem('quinternion-language',lang);mirror=true;
    }
    if(mirror)UserSettings.changed();
  }finally{applying=false}
}
async function load(book,{first=false,force=false,seed=false}={}){
  if(!first&&!force&&(modified||editor))return;
  const old=raw;
  const text=await actual();
  if(!first&&!force&&(modified||editor||text===old))return;
  raw=text;blocked=false;modified=false;
  try{
    prefs=text==null?(first?migrated(book):seed?prefs:defaults(mobile)):parseSettings(text,mobile);
    invalid=false;
  }catch{
    invalid=true;
    if(first){
      try{prefs=parseSettings(localStorage.getItem(cacheKey),mobile)}catch{prefs=migrated(book)}
    }
    if(!first)App.toast('请先检查 setting.json');
  }
  if(!invalid)cache();
  if((background?.name||'')!==prefs[imageKey]||(force&&text!=null&&prefs[imageKey])){
    try{installBackground(await readBackground(prefs[imageKey],native()?invoke:null));}
    catch{installBackground(null);App.toast('背景图片不可用');}
  }
  if(text==null){modified=true;await save()}
  if(!first){
    apply();App.changed('prefs');
    window.dispatchEvent(new Event('qi-options-loaded'));
  }
}
async function init(book){
  prefs=migrated(book);
  try{await load(book,{first:true})}catch{blocked=true}
  started=true;
  if(invalid||blocked)App.toast('请先检查 setting.json');
  apply();
  if(prefs['ui.language']!==(Locale.en?'en':'zh-CN')){
    await UserSettings.flush();location.reload();return false;
  }
  window.addEventListener('focus',()=>refresh());
  window.addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();else refresh()});
  return true;
}
function refresh(force=false,seed=false){
  if(!started||(!force&&(editor||modified)))return Promise.resolve();
  return serial(()=>load(App.state,{force,seed})).catch(warn);
}
async function replace(text,prepared){
  const next=parseSettings(text,mobile);
  clearTimeout(timer);
  await serial(async()=>{
    const before={prefs,invalid,blocked,modified};
    if(blocked)throw Error('配置文件已修改，请重新载入');
    const name=next[imageKey];
    const image=prepared?.name===name?prepared:background?.name===name?background:await readBackground(name,native()?invoke:null);
    prefs=next;invalid=false;modified=true;
    try{await save(image)}catch(e){
      ({prefs,invalid,blocked,modified}=before);warn(e);throw Error('无法保存 setting.json');
    }
    installBackground(image);
    apply();App.changed('prefs');
  });
}
function paintBackground(){
  const root=document.documentElement,level=prefs['appearance.transparency'];
  root.toggleAttribute('data-wallpaper',!!background&&background.name===prefs[imageKey]);
  root.style.setProperty('--image-opacity',prefs['appearance.imageOpacity']+'%');
  root.toggleAttribute('data-translucent',level>0);
  root.style.setProperty('--window-fill',Math.max(.5,100-level)+'%');
  const surface=mobile&&window.QuinternionAndroid;
  if(surface?.surface){
    const night=root.dataset.theme==='dark',transparent=level>0;
    const paper=root.hasAttribute('data-custom-theme')?prefs['appearance.colors'].paper:night?'#1f1f1e':'#fefdfb';
    const key=[night,transparent,paper].join('/');
    if(key!==lastSurface){surface.surface(night,transparent,paper);lastSurface=key;}
  }
}
function paint(theme){
  const root=document.documentElement,custom=theme==='custom';
  const colors=prefs['appearance.colors'];
  const night=custom?brightness(colors.paper)<.35:theme==='dark'||theme==='system'&&system.matches;
  root.dataset.theme=night?'dark':'light';
  root.toggleAttribute('data-custom-theme',custom);
  paintBackground();
  const vars={'--bg':colors.background,'--paper':colors.paper,'--pop':colors.paper,'--ink':colors.text,
    '--text':colors.text,'--muted':colors.secondary,'--accent':colors.accent,'--button-face':colors.accent,
    '--button-text':contrast(colors.accent,'#ffffff')>contrast(colors.accent,'#151514')?'#ffffff':'#151514','--line':colors.divider};
  for(const [key,color] of Object.entries(vars)){
    if(custom)root.style.setProperty(key,color);else root.style.removeProperty(key);
  }
}
system.addEventListener('change',()=>{if(started&&prefs['appearance.theme']==='system')App.applyPrefs()});
export const Preferences={
  init,applyBook,apply,paint,paintBackground,flush,set,replace,refresh,capture,captureDisplay,
  setBackground:image=>replace(serialize({...prefs,[imageKey]:image?.name||''}),image),
  get hasBackground(){return !!background&&background.name===prefs[imageKey];},
  folder:()=>invoke('options_folder'),initial,mobile,
  editing(value){editor=value;},
  get values(){return prefs;},
  get text(){return invalid&&raw!=null?raw:serialize(prefs);},
  get invalid(){return invalid||blocked;}
};
