import {preferences,loadSettings,seal,disconnect} from './agent-transport.js';
import {choiceKey} from './user-settings.js';
import {createPanel} from './agent-panel.js';
import {defaultColor,foreground} from './author-colors.js';
import {terra,modelSettings,displaySettings,statsSettings} from './agent-options.js';

const $=s=>document.querySelector(s);
const base='http://127.0.0.1:3425/v1';
const defaults=()=>({name:'墨砚',handle:'ink',id:N.uid(),model:terra,effort:'xhigh',stream:true,persona:'',style:'',avatar:'',enabled:false});
let panel,config,sheet;
const messages={
  'agent.address':'请输入 HTTPS 地址或本机回环地址',
  'agent.config':'请检查接口地址和密钥',
  'agent.network':'无法连接接口',
  'agent.limit':'内容过长，请缩小范围',
  'agent.invalid':'接口返回格式无效',
  'agent.timeout':'接口响应超时',
  'agent.duration':'任务已达时间上限，请分段继续',
  'agent.lookup':'检索未能完成，请指定范围或目标',
  'agent.busy':'操作正在进行，请稍后重试',
  'agent.incomplete':'回复中断，未应用改动',
  'agent.cancelled':'已停止',
  'agent.action':'无法识别改动，请重新生成',
  'agent.permission':'本次对话未授权此操作',
  'agent.conflict':'原文已改变或定位不唯一，请重新生成',
  'agent.selection':'请先选中正文',
  'agent.scope':'请检查上下文范围',
  'agent.coordinates':'无法定位标记，请确认地图和坐标',
  'agent.target':'未找到对应条目，请核对名称或编号',
  'agent.ambiguous':'存在同名条目，请指定所在分组或编号',
  'agent.search':'未收到搜索结果，请检查联网接口',
  'agent.file':'无法读取文件',
  'agent.fileMissing':'会话文件已移动或删除',
  'agent.fileLimit':'文件或会话存储超出限制',
  'agent.fileUnsupported':'不支持此文件格式',
  'agent.media':'无法解码这段媒体',
  'agent.fileRequest':'附件过大，请减少文件或缩短内容',
  'agent.storage':'本机保存失败'
};
const actionHints={
  json:'格式解析失败',
  op:'不支持的操作',
  duplicate:'同一位置有多条改动',
  empty:'正文内容为空',
  unchanged:'内容未变化',
  time:'时间格式无效'
};
function describe(e){
  const code=String(e?.message||e);
  const status=/^agent\.http\.(\d+)$/.exec(code)?.[1];
  if(status)return 'HTTP '+status+' · '+(['401','403'].includes(status)?'请检查密钥':status==='429'?'请求过于频繁':'请检查模型和接口');
  if(code==='agent.action'&&typeof e?.cause==='string'){
    if(e.cause.startsWith('op:'))return messages[code]+' · '+actionHints.op+' ('+e.cause.slice(3)+')';
    if(Object.hasOwn(actionHints,e.cause))return messages[code]+' · '+actionHints[e.cause];
  }
  return messages[code]||'操作失败';
}
function face(text,shade){
  const c=document.createElement('canvas');c.width=c.height=88;
  const g=c.getContext('2d');
  g.fillStyle=shade;g.fillRect(0,0,88,88);
  g.fillStyle=foreground(shade);g.font='500 50px "Microsoft YaHei",sans-serif';
  g.textAlign='center';g.textBaseline='middle';g.fillText(Array.from(text)[0]||'Q',44,45);
  return c.toDataURL('image/webp',.9);
}
function stop(){
  panel?.destroy();panel=null;disconnect();Presence.leaveAgent();
  sheet?.remove();sheet=null;
}
function identity(){
  const color=config.color||defaultColor(config.id);
  return {name:config.name+' · @'+config.handle,id:config.id,color,
    avatar:config.avatar||face(config.name,color)};
}
function editProfile(updated){
  Presence.editAgent(config,changes=>{
    const next={...config,...changes};
    localStorage.setItem(preferences,JSON.stringify(next));
    window.UserSettings?.changed(false,true);
    config=next;updated?.(next);
    panel?.update(next,identity());
  });
}
function activate(open=false){
  if(!config?.enabled||sheet)return;
  // Both clients serve this stylesheet internally. Wait for it before
  // presenting the launcher so there is no unstyled first frame.
  const link=sheet=document.createElement('link');
  link.rel='stylesheet';
  link.href='assets/agent-panel.css';
  link.onload=()=>{
    if(sheet!==link||!config.enabled)return;
    panel=createPanel(config,identity(),{describe,settings:configure,profile:()=>editProfile()});
    if(open)panel.open();
  };
  link.onerror=()=>{
    if(sheet!==link)return;
    link.remove();sheet=null;
    App.toast('Agent 加载失败');
  };
  document.head.append(link);
}
function configure(tab='account'){
  if(typeof tab!=='string')tab='account';
  if(!config)config={...defaults(),...loadSettings()};
  let old=config;
  const source=old.api;
  const input=(id,label,value='',extra='')=>'<label>'+label+'<input name="'+id+'" value="'+N.esc(value)+'" autocomplete="off" '+extra+'></label>';
  const protocol=source?.kind||'responses';
  const url=source?.url.replace(/\/(chat\/completions|responses)$/,'')||base;
  const keys=source?.auth?'已保存，留空保留':'本机可留空';
  const tabs=[['account','接入'],['models',Locale.en?'Models':'模型'],['display',Locale.en?'Display':'显示'],['stats','统计']];
  const html='<form class="agent-form" id="agent-settings" novalidate>'+
    '<div class="agent-tabs" role="tablist" aria-label="Agent">'+tabs.map(([key,label])=>
      '<button type="button" role="tab" data-tab="'+key+'" id="agent-tab-'+key+'" aria-controls="agent-'+key+'">'+label+'</button>').join('')+'</div>'+
    '<section id="agent-account" class="agent-pane" role="tabpanel">'+
    '<button type="button" id="agent-face" class="agent-identity" aria-haspopup="dialog" aria-label="Agent 资料">'+
    '<img alt=""><strong></strong><span></span>'+N.icon('chevron')+'</button>'+
    '<div class="agent-config-row"><label>接口<select name="api" aria-label="接口"><option value="responses">Responses</option><option value="chat">Chat Completions</option></select></label>'+
    '<button id="agent-preset" class="button" type="button">Magpie</button></div>'+
    input('address','API 地址',url,'required maxlength="1800"')+
    input('secret','API Key','','type="password" maxlength="4096" placeholder="'+keys+'"')+
    '<label>默认模型<select name="model" id="agent-default" aria-label="默认模型"></select></label>'+
    '<label>回复人设<textarea name="persona" maxlength="1600" rows="2" placeholder="称呼、语气、回复习惯…">'+N.esc(old.persona)+'</textarea></label>'+
    '<label>写作风格<textarea name="style" maxlength="1600" rows="2" placeholder="叙事视角、文风、禁用词…">'+N.esc(old.style)+'</textarea></label>'+
    '<div class="agent-settings-check"><label><input type="checkbox" name="stream">流式回复</label>'+
    '<label><input type="checkbox" name="external">独立搜索接口</label></div>'+
    '<div id="agent-search-fields">'+input('searchURL','Tavily API',old.search?.url||'https://api.tavily.com/search')+
    input('searchKey','API Key','','type="password" maxlength="4096" placeholder="'+(old.search?'已保存，留空保留':'')+'"')+'</div></section>'+
    '<section id="agent-models" class="agent-pane" role="tabpanel" hidden>'+
    '<div id="agent-model-browser"><div id="agent-model-list"></div><div class="agent-model-footer">'+
    '<button class="button" id="agent-model-add" type="button">'+N.icon('plus')+'添加模型</button>'+
    '<button class="button" id="agent-model-fetch" type="button">'+N.icon('download')+'从接口获取</button></div></div>'+
    '<div id="agent-model-edit" hidden><label>模型 ID<input id="agent-edit-id" maxlength="150" autocomplete="off" placeholder="provider/model"></label>'+
    '<label>显示名称<input id="agent-edit-alias" maxlength="40" autocomplete="off"></label>'+
    '<label>上下文上限 · Token<input id="agent-edit-limit" type="number" min="1" max="1000000000" step="1" inputmode="numeric" placeholder="可选"></label>'+
    '<label class="agent-flag"><span>设为默认</span><input type="checkbox" id="agent-default-model"></label>'+
    '<div class="agent-model-footer"><button type="button" class="button" id="agent-model-keep">取消</button>'+
    '<button type="button" class="button" id="agent-model-commit">'+N.icon('check')+'完成</button></div></div>'+
    '<output id="agent-model-message" role="status"></output></section>'+
    '<section id="agent-display" class="agent-pane" role="tabpanel" hidden></section>'+
    '<section id="agent-stats" class="agent-pane" role="tabpanel" hidden>'+
    '<div class="agent-stats-filters"><select id="agent-stats-period" aria-label="统计范围" data-ui="segments">'+
    '<option value="session">本次</option><option value="today">今天</option><option value="all" selected>累计</option></select>'+
    '<select id="agent-stats-model" aria-label="模型"></select></div><dl class="agent-stat-grid"></dl>'+
    '<button type="button" class="button" id="agent-stats-clear">清空统计</button></section>'+
    '<output id="agent-notice" role="status"></output></form>';
  App.modal('Agent',html,
    (source?'<button type="button" class="icon-button" id="agent-reset" aria-label="清除设置" data-tip="清除设置">'+N.icon('trash')+'</button>':'')+
    (old.enabled?'<button type="button" class="button" id="agent-off">停用</button>':'')+
    '<button class="button primary" id="agent-save" form="agent-settings">'+(old.enabled?'保存':'启用')+'</button>');
  const form=$('#agent-settings'),f=form.elements,out=$('#agent-notice');
  const provider=()=>seal(f.address.value,f.api.value,f.secret.value.trim(),old.api);
  const display=displaySettings(form,old.display);
  const models=modelSettings(form,old,provider,describe);
  const renderStats=statsSettings(form,{...old,models:models.rows,display});
  let page='';
  const buttons=[...form.querySelectorAll('[data-tab]')];
  function select(key){
    if(page===key)return;
    const active=buttons.find(b=>b.dataset.tab===key)||buttons[0];
    Controls.close();
    const show=()=>{
      out.textContent='';
      for(const btn of buttons){
        const selected=btn===active;
        btn.setAttribute('aria-selected',String(selected));btn.tabIndex=selected?0:-1;
        const content=document.getElementById(btn.getAttribute('aria-controls'));
        content.setAttribute('aria-labelledby',btn.id);content.hidden=!selected;
      }
      if(key==='stats')renderStats();
      form.closest('.modal-body').scrollTop=0;
      page=key;
    };
    if(page)UI.resizeHeight(form,show);else show();
    active.focus({preventScroll:true});
  }
  buttons.forEach((btn,i)=>{
    btn.onclick=()=>select(btn.dataset.tab);
    btn.onkeydown=e=>{
      const at={ArrowLeft:(i+3)%4,ArrowRight:(i+1)%4,Home:0,End:3}[e.key];
      if(at!==undefined){e.preventDefault();select(buttons[at].dataset.tab);}
    };
  });
  f.api.value=protocol;Controls.sync(f.api);
  f.stream.checked=old.stream!==false;f.external.checked=!!old.search;
  const ext=$('#agent-search-fields');ext.hidden=!f.external.checked;
  f.external.onchange=()=>UI.resizeHeight(form,()=>{ext.hidden=!f.external.checked;});
  const profile=$('#agent-face');
  function showProfile(){
    const card=identity();
    profile.querySelector('img').src=card.avatar;
    profile.querySelector('strong').textContent=old.name;
    profile.querySelector('span').textContent='@'+old.handle;
    profile.style.setProperty('--person',card.color);
  }
  showProfile();
  profile.onclick=()=>editProfile(next=>{old=next;showProfile();});
  $('#agent-preset').onclick=()=>{
    if(!models.preset()){select('models');return;}
    f.api.value='responses';Controls.sync(f.api);
    f.address.value=base;f.secret.value='';f.stream.checked=true;
  };
  select(tab);
  if(old.enabled)$('#agent-off').onclick=()=>{
    const disable=()=>{
      localStorage.setItem(preferences,JSON.stringify({...old,enabled:false}));
      window.UserSettings?.changed(false,true);
      config={...old,enabled:false};stop();App.closeModal();
    };
    if(!panel?.hasWork){disable();return;}
    App.modal('停用 Agent','<p>停用将停止请求，保留已保存的对话和文件。</p>',
      '<button class="button" id="agent-stay">取消</button><button class="button primary" id="agent-disable">停用</button>');
    $('#agent-stay').onclick=()=>configure();$('#agent-disable').onclick=disable;
  };
  if(source)$('#agent-reset').onclick=()=>{
    App.modal('清除 Agent 设置','<p>清除本机接口、密钥和个人资料？对话和文件仍会保留。</p>',
      '<button class="button" id="agent-keep">取消</button><button class="button primary" id="agent-remove">清除</button>');
    $('#agent-keep').onclick=configure;
    $('#agent-remove').onclick=()=>{
      localStorage.removeItem(preferences);localStorage.removeItem(choiceKey);
      window.UserSettings?.changed(false,true);stop();config=defaults();App.closeModal();
    };
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    const save=$('#agent-save');if(save.disabled)return;save.disabled=true;
    try{
      if(panel?.busy)throw Error('agent.busy');
      if(!models.commit()){select('models');return;}
      if(!f.address.value.trim()){
        select('account');form.reportValidity();throw Error('agent.config');
      }
      const model=f.model.value.trim();
      if(!model)throw Error('agent.config');
      const api=await provider();
      const search=f.external.checked?await seal(f.searchURL.value,'search',f.searchKey.value.trim(),old.search):null;
      if(!UI.live(form))return;
      const next={...old,model,models:models.rows,display,api,search,
        persona:f.persona.value.trim().slice(0,1600),
        style:f.namedItem('style').value.trim().slice(0,1600),stream:f.stream.checked,enabled:true};
      const saveConfig=()=>{
        localStorage.setItem(preferences,JSON.stringify(next));
        window.Preferences?.captureDisplay(display);
        if(old.api?.url!==next.api.url||old.model!==next.model)localStorage.removeItem(choiceKey);
        window.UserSettings?.changed(false,true);
        const opened=!old.enabled||!panel||panel.visible;
        config=next;
        App.closeModal();
        if(panel&&old.api?.url===next.api.url)panel.update(next,identity());
        else{stop();activate(opened);}
      };
      if(panel?.hasWork&&old.api?.url!==next.api.url){
        App.modal('切换接口','<p>切换接口将停止当前请求，已保存的对话和文件仍会保留。</p>',
          '<button class="button" id="agent-back">取消</button><button class="button primary" id="agent-change">切换</button>');
        $('#agent-back').onclick=()=>configure();
        $('#agent-change').onclick=saveConfig;
      }else saveConfig();
      f.secret.value=f.searchKey.value='';
    }catch(e){out.textContent=describe(e);}
    finally{save.disabled=false;}
  };
}
function settings(){
  const button=$('#agent-manage');
  if(!button)return;
  button.textContent=config?.enabled?'设置':'启用';
  button.onclick=()=>configure();
}
async function init(){
  // Only restore preferences. Never execute a previously installed package.
  config={...defaults(),...loadSettings()};
  displayPreferences(window.Preferences?.values);
  settings();
  if(config.enabled&&config.api?.url)activate();
}
function displayPreferences(values){
  if(!config||!values)return;
  const display={...config.display,speed:values['agent.showSpeed'],context:values['agent.showContext'],tokens:values['agent.showUsage']};
  if(config.display&&Object.keys(display).every(key=>display[key]===config.display[key]))return;
  config={...config,display};
  panel?.update(config,identity());
}
export const Agent={settings,init,displayPreferences,flush:()=>panel?.flush(),get busy(){return !!panel?.busy;},get hasWork(){return !!panel?.hasWork;},get visible(){return !!panel?.visible},back(){return !!panel?.back()},onBook(){panel?.checkBook()}};
