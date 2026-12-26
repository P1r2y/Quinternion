import {parts} from './backup-format.js';

export const colorNames={background:'背景',paper:'纸张',text:'正文颜色',secondary:'次要文字',accent:'强调色',divider:'分隔线'};
export const customColors={background:'#edefeb',paper:'#fafbf8',text:'#1c3734',secondary:'#576f67',accent:'#28695b',divider:'#d7e1d9'};
export const partNames={chapters:'正文与大纲',people:'人物',queue:'队列',story:'故事日历',boards:'关系图',maps:'地图',trash:'回收站',stats:'写作统计',versions:'历史'};
export const sections={general:['常规','settings'],appearance:['外观','sun'],editor:['写作','pen'],backup:['导出备份','backup'],history:['本机历史','history'],agent:['Agent','bolt']};
const range=(label,value,min,max,step=1)=>({label,value,min,max,step});
const choice=(label,value,choices)=>({label,value,choices});
export const fields={
  'ui.language':choice('语言','en',['zh-CN','en']),
  'ui.scale':range('界面缩放',100,80,140,5),
  'appearance.theme':choice('主题','light',['light','dark','system','custom']),
  'appearance.colors':{label:'自定义配色',value:customColors},
  'appearance.transparency':range('背景透明度',0,0,100),
  'appearance.backgroundImage':{label:'背景图片',value:''},
  'appearance.imageOpacity':range('图片不透明度',25,0,100),
  'appearance.uiFont':{label:'界面字体',value:''},
  'editor.fontFamily':{label:'正文字体',value:''},
  'editor.fontSize':range('字号',17,10,28),
  'editor.measure':range('行宽',854,590,2400),
  'editor.lineHeight':range('行距',1.85,1.5,2.6,.05),
  'editor.minimap':{label:'缩略图',value:true},
  'backup.format':choice('备份格式','qbook',['qbook','json']),
  'backup.include':{label:'备份内容',value:parts},
  'backup.history':choice('导出历史','all',['all','count','size','none']),
  'backup.perChapter':range('每章最近',3,1,200),
  'backup.historyMB':range('导出历史上限',3,.1,512,.1),
  'history.perChapter':range('每章保留',60,1,200),
  'history.maxMB':range('历史总容量',0,0,2048),
  'history.intervalMinutes':choice('定时备份',15,[0,5,15,30,60]),
  'history.backupCopies':range('自动备份份数',12,1,50),
  'agent.showSpeed':{label:'输出速度 TPS',value:true},
  'agent.showContext':{label:'上下文用量',value:true},
  'agent.showUsage':{label:'总 Token',value:false}
};
export const prefFields={'appearance.theme':'theme','appearance.uiFont':'uiFont','editor.fontFamily':'fontFamily',
  'editor.fontSize':'fontSize','editor.measure':'measure','editor.lineHeight':'lineHeight'};
export const agentFields={'agent.showSpeed':'speed','agent.showContext':'context','agent.showUsage':'tokens'};
export const defaults=(mobile=false)=>({...Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,structuredClone(f.value)])),
  'editor.minimap':!mobile});
export function brightness(hex){
  const [r,g,b]=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
}
export function contrast(a,b){
  const x=brightness(a),y=brightness(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
function invalid(key,detail='设置值无效'){
  throw Object.assign(Error(detail),{key});
}
function validateColors(key,value){
  if(!value||typeof value!=='object'||Object.keys(value).length!==Object.keys(colorNames).length)invalid(key);
  for(const name of Object.keys(colorNames)){
    if(typeof value[name]!=='string'||!/^#[a-f0-9]{6}$/i.test(value[name]))invalid(key,'请使用六位十六进制颜色');
  }
  if(contrast(value.paper,value.text)<3||contrast(value.paper,value.secondary)<2||
     contrast(value.paper,value.accent)<2||contrast(value.background,value.text)<2)
    invalid(key,'文字或强调色与背景过于接近');
}
export function checked(key,v,mobile=false){
  if(!Object.hasOwn(fields,key))invalid(key,'未知设置');
  const field=fields[key];
  if(key==='appearance.colors')validateColors(key,v);
  else if(key==='appearance.backgroundImage'){
    if(typeof v!=='string'||(v!==''&&!/^qi-bg-[0-9a-f]{64}\.webp$/.test(v)))invalid(key,'请在外观中上传背景图片');
  }
  else if(key==='backup.include'){
    if(!Array.isArray(v)||!v.includes('chapters')||!v.every(k=>parts.includes(k))||new Set(v).size!==v.length)invalid(key);
  }else if(field.choices){if(!field.choices.includes(v))invalid(key);}
  else if(field.step){
    const min=mobile&&key==='ui.scale'?85:field.min,max=mobile&&key==='ui.scale'?120:field.max;
    if(!Number.isFinite(v)||v<min||v>max)invalid(key,'范围'+' '+min+' – '+max);
    const x=(v-min)/field.step;
    if(Math.abs(x-Math.round(x))>1e-6)invalid(key,'范围'+' '+min+' – '+max);
  }else if(typeof field.value==='boolean'){if(typeof v!=='boolean')invalid(key);}
  else if(typeof v!=='string'||v.length>80||/["\\;{}\x00-\x1f]/.test(v))invalid(key);
  return v;
}
export function parseSettings(source,mobile=false){
  if(typeof source!=='string'||source.length>131072)invalid(null,'文件过大');
  const input=JSON.parse(source.replace(/^\uFEFF/,''));
  if(!input||typeof input!=='object'||Array.isArray(input))invalid(null,'设置格式无效');
  const out=defaults(mobile);
  for(const [key,v] of Object.entries(input))out[key]=checked(key,v,mobile);
  return out;
}
export function matchesSetting(query,label,keys,values,baseline){
  const flat=s=>String(s).toLowerCase().replace(/[\s_.-]/g,'');
  const hay=flat([label,...keys,...keys.map(k=>fields[k]?.label)].join(' '));
  return query.trim().split(/\s+/).every(word=>word==='@modified'
    ?keys.some(k=>Object.hasOwn(fields,k)&&JSON.stringify(values[k])!==JSON.stringify(baseline[k]))
    :hay.includes(flat(word)));
}
