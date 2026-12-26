import {fields,sections,colorNames,partNames} from './setting-schema.js';
import {parts} from './backup-format.js';
import {Preferences} from './preferences.js';

const icon=name=>N.icon(name);
const names=globalThis.__qiEnglish?{appearance:'Style',editor:'Text',backup:'Backup',history:'History',general:'App',agent:'Agent'}:
  {appearance:'外观',editor:'写作',backup:'备份',history:'历史',general:'常规',agent:'Agent'};
export const jump=key=>'<button type="button" class="option-jump" data-to-key="'+key+'" title="'+key+'" aria-label="setting.json · '+fields[key].label+'">'+icon('braces')+'</button>';
export const fileLabel=()=>icon('braces')+'<span class="opt-full">setting.json</span>';
const label=key=>'<span>'+fields[key].label+'</span>'+jump(key);
const button=(id,name)=>'<button id="'+id+'" type="button" class="button">'+name+'</button>';
const row=(key,control,cls='',extra='')=>'<div class="option-row '+cls+'" data-option="'+key+'"><div class="option-label">'+
  label(key)+extra+'</div><div class="option-value">'+control+'</div></div>';
const action=(label,body,extra='',cls='')=>'<div class="option-row '+cls+'" data-entry="'+extra+'"><span>'+label+'</span>'+body+'</div>';
const segment=(key,items)=>'<div class="option-segments" role="group" aria-label="'+fields[key].label+'">'+
  Object.entries(items).map(([id,name])=>'<button type="button" data-choice="'+id+'" data-option-key="'+key+'">'+name+'</button>').join('')+'</div>';
function numeric(key,unit){
  const {label,min,max,step}=fields[key];
  return '<input type="number" data-pref="'+key+'" aria-label="'+label+'" min="'+min+'" max="'+max+'" step="'+step+'"><span class="option-unit">'+unit+'</span>';
}
function range(key,id,output,unit=''){
  const {label,min,max,step}=fields[key],scale=key==='ui.scale',mobile=Preferences.mobile;
  return row(key,'<input type="range" min="'+(mobile&&scale?85:min)+'" max="'+(mobile&&scale?120:max)+'" step="'+step+
    '" data-pref="'+key+'" id="'+id+'" aria-label="'+label+'"><output id="'+output+'" for="'+id+'" data-unit="'+unit+'"></output>','option-range',
    scale?'<button class="icon-button" data-scale-reset aria-label="复位" data-tip="复位">'+icon('restore')+'</button>':'');
}
const toggle=k=>row(k,'<button class="option-switch" role="switch" data-switch="'+k+'" aria-label="'+fields[k].label+'"><span></span></button>');
const summary=(id,label)=>'<div class="option-summary" id="'+id+'" aria-live="polite"><div><span>'+label+'</span><strong>—</strong></div><div><span></span><span></span></div></div>';
const show=(id,label,ico)=>'<button class="option-next" data-tab="'+id+'">'+icon(ico)+label+icon('chevron')+'</button>';

function general(){
  return row('ui.language','<button class="button" id="language-switch" lang="'+(Locale.en?'zh-CN':'en')+'">'+
    (Locale.en?'&#31616;&#20307;&#20013;&#25991;':'English')+'</button>')+
    action('Agent',button('agent-manage','设置'),'model API key 搜索 模型 权限 人设 头像 统计')+
    action('导入','<div class="option-value">'+N.textButton('正文','import-text','file')+N.textButton('备份','import-backup','backup')+'</div>','import JSON qbook TXT markdown')+
    (window.desktop?.rust?action('文件',N.textButton('打开','folder','folder'),'folder'):'')+
    action('配置目录',button('settings-folder',''),'settings directory','profile-path')+
    action('图片缓存',button('clear-image-cache','清理'),'cache','image-cache')+
    action(Locale.platform+' · '+Locale.displayVersion,button('check-updates','检查更新'),'update','release-row')+
    '<output role="status" id="update-status"></output>';
}
function appearance(){
  const colors=Object.entries(colorNames).map(([name,label])=>'<div class="option-colour"><span>'+label+
    '</span><output></output><input type="color" data-colour="'+name+'" aria-label="'+label+'"></div>').join('');
  return row('appearance.theme',segment('appearance.theme',{light:'浅色',dark:'深色',system:'跟随系统',custom:'自定义'}),'option-wide')+
    range('appearance.transparency','window-transparency','window-transparency-output','%')+
    row('appearance.backgroundImage','<button class="button" type="button" id="background-upload">'+
      '<span class="background-swatch" hidden></span>'+icon('image')+'<span>上传</span></button>'+
      '<button type="button" class="button" id="background-remove" hidden>移除</button>','option-image')+
    range('appearance.imageOpacity','image-opacity','image-opacity-output','%')+
    '<section id="option-palette" data-option="appearance.colors"><div class="option-label">'+label('appearance.colors')+
    '<div class="option-presets">'+['sun','moon','restore'].map((ico,i)=>{
      const title=['从浅色开始','从深色开始','复位'][i];
      return '<button class="icon-button" data-base="'+ico+'" aria-label="'+title+'" data-tip="'+title+'">'+icon(ico)+'</button>';
    }).join('')+'</div></div><div class="option-colours">'+colors+'</div></section>'+
    row('appearance.uiFont','<select id="ui-font" aria-label="界面字体"></select>','option-font')+range('ui.scale','ui-scale','ui-ratio','%');
}
function writing(){
  const sample=(Writer.chapter?.text||'').slice(0,256).split('\n').map(x=>x.trim())
    .find(x=>x&&!/[|<>$`]/.test(x)&&!/^!?\[/.test(x))?.replace(/^#+\s*|[*_~]/g,'').slice(0,38)||'云开月明，灯火渐远。';
  return row('editor.fontFamily','<select id="font-family" aria-label="正文字体"></select>','option-font')+
    '<div id="font-preview">'+N.esc(sample)+'</div>'+
    range('editor.fontSize','font-size','font-output')+range('editor.measure','measure','measure-output')+
    range('editor.lineHeight','line-height','line-height-output')+toggle('editor.minimap');
}
function backup(){
  return summary('option-size','预计备份大小')+
    row('backup.format',segment('backup.format',{qbook:'压缩备份',json:'兼容 JSON'}))+
    '<section class="option-content" data-option="backup.include"><div class="option-label">'+label('backup.include')+
    '<button class="button" data-parts>全选</button></div><div class="option-parts">'+
    parts.map(k=>'<label><input type="checkbox" data-part="'+k+'" '+(k==='chapters'?'checked disabled':'')+'>'+partNames[k]+'</label>').join('')+
    '</div></section>'+
    row('backup.history',segment('backup.history',{all:'全部',count:'按条数',size:'按容量',none:'不包含'}),'option-wide')+
    row('backup.perChapter',numeric('backup.perChapter','条'))+
    row('backup.historyMB',numeric('backup.historyMB','MB'))+
    '<output id="option-history-bytes" class="option-info"></output>'+show('history','管理本机历史与自动备份','history');
}
function history(){
  const k='history.intervalMinutes';
  return summary('option-storage','历史原始大小')+
    row('history.perChapter',numeric('history.perChapter','条'))+
    row('history.maxMB','<label class="option-unlimited"><input id="history-unlimited" type="checkbox">不限</label>'+
       '<div id="history-cap">'+numeric('history.maxMB','MB')+'</div>')+
    '<output id="option-local-bytes" class="option-info"></output>'+
    row(k,'<select aria-label="定时备份" data-pref="'+k+'" id="backup-interval">'+
      fields[k].choices.map(n=>'<option value="'+n+'">'+(n?n+' 分钟':'关闭')+'</option>').join('')+'</select>')+
    row('history.backupCopies',numeric('history.backupCopies','份'))+
    action('本地备份',button('archive-manage','管理'),'archives local backups')+show('backup','调整导出内容','backup');
}
function agent(){
  return action('Agent',button('options-agent-open','设置'),'模型 联网 密钥 API key')+
    toggle('agent.showSpeed')+toggle('agent.showContext')+toggle('agent.showUsage');
}
const pages={general,appearance,editor:writing,backup,history,agent};
export function markup(){
  const nav=Object.entries(sections).map(([id,[name,ico]])=>'<button role="tab" data-tab="'+id+'" id="tab-'+id+
    '" aria-controls="options-'+id+'" aria-label="'+name+'">'+icon(ico)+'<span class="opt-full">'+name+'</span><span class="opt-short">'+names[id]+'</span></button>').join('');
  const forms=Object.entries(pages).map(([key,fn])=>'<div class="option-page" id="options-'+key+'" role="tabpanel" aria-labelledby="tab-'+key+'" data-group-name="'+key+'" hidden>'+fn()+'</div>').join('');
  return '<div class="settings-workspace"><nav role="tablist" class="option-nav">'+nav+'</nav><section class="option-main">'+
    forms+'<div id="option-hits" hidden></div></section><section id="settings-source" hidden></section></div>';
}
export function tools(){
  return '<div class="settings-tools"><label class="settings-search">'+icon('search')+
    '<input type="search" id="settings-query" placeholder="'+(innerWidth<480?'查找':'查找设置')+'" aria-label="查找设置" spellcheck="false" autocomplete="off"></label>'+
    '<button class="button" id="settings-json" title="setting.json" aria-label="setting.json">'+fileLabel()+'</button></div>';
}
export function footer(){
  return button('settings-default-page','恢复默认')+'<output role="status" id="option-message"></output>'+
    '<button class="button" id="settings-reload" hidden>重新载入</button>'+
    '<button class="icon-button" id="options-folder" aria-label="配置目录" data-tip="配置目录" hidden>'+icon('folder')+'</button>'+
    '<button class="button" id="settings-backup" hidden>'+icon('backup')+'备份</button>'+
    '<button class="button primary" id="settings-finish">完成</button>';
}
