import {Preferences as config} from './preferences.js';
import {fields,sections,partNames,matchesSetting,customColors} from './setting-schema.js';
import {markup,tools,footer,jump,fileLabel} from './settings-view.js';
import {loaded,snapshot,restoreVersion} from './chapter-history.js';
import {settingsEditor} from './settings-json.js';
import {estimateController,prettySize,readBackup,saveBook} from './backups.js';
import {parts} from './backup-format.js';
import {fileTypes,imageKey,prepareBackground} from './background-image.js';

const values=()=>config.values;
const omitted=(list,book)=>list.map(key=>key==='versions'&&book.versions.length?'部分历史':partNames[key]).filter(Boolean).join(' · ');
let current;
function open(initial,fillFonts){
  App.modal('设置',markup(),footer(),true);
  const dialog=document.querySelector('#modal-root .modal'),root=dialog.querySelector('.settings-workspace');
  const $=selector=>dialog.querySelector(selector),all=selector=>Array.from(dialog.querySelectorAll(selector));
  $('.modal-head button').insertAdjacentHTML('beforebegin',tools());
  const main=$('.option-main'),nav=$('.option-nav'),query=$('#settings-query'),hits=$('#option-hits');
  const save=$('#settings-finish'),file=$('#settings-json'),reset=$('#settings-default-page'),output=$('#option-message');
  const reload=$('#settings-reload'),folder=$('#options-folder'),exporter=$('#settings-backup');
  const upload=$('#background-upload'),remove=$('#background-remove');
  let tab=Object.hasOwn(sections,initial)?initial:'general',code,disarm=false,inspector,
    noticeTimer,mode='',active=true,saving=false;
  const events=new AbortController();
  function notify(text='',error=false){
    clearTimeout(noticeTimer);
    output.textContent=text;output.classList.toggle('invalid',error);
    if(!error&&text)noticeTimer=setTimeout(()=>{output.textContent=''},2800);
  }
  function estimate(){
    if(code||hits.hidden===false||!['backup','history'].includes(tab)){
      inspector?.dispose();inspector=null;
      return;
    }
    const local=tab==='history',summary=$(local?'#option-storage':'#option-size');
    summary.setAttribute('aria-busy','true');
    const amount=summary.querySelector('strong'),info=summary.lastElementChild;
    const bytes=$(local?'#option-local-bytes':'#option-history-bytes');
    if(mode!==tab){inspector?.dispose();inspector=null;}
    mode=tab;
    inspector??=estimateController((result,error)=>{
      summary.setAttribute('aria-busy','false');
      if(error){
        amount.textContent='—';notify(error,true);info.replaceChildren(document.createElement('span'),document.createElement('span'));return;
      }
      amount.textContent=prettySize(result.size);amount.title=result.size.toLocaleString()+' B';
      const {total,kept,history}=result;
      if(local){
        info.firstElementChild.textContent='历史'+' · '+total;
        info.lastElementChild.textContent='保留'+' · '+(App.state.cloud?total:kept);
        bytes.textContent=App.state.cloud?'协作期间保留共享历史':'调整后'+' · '+prettySize(history);
      }else{
        const partial=result.omitted.length>0;
        info.firstElementChild.textContent=(partial?'自选备份':'完整备份')+' · .'+values()['backup.format'];
        info.lastElementChild.textContent='历史'+' · '+kept+' / '+total;
        bytes.textContent='历史原始大小'+' · '+prettySize(history);
      }
    });
    inspector.update(App.state,App.revision,values(),local);
  }
  function update(){
    const v=values();
    for(const el of all('[data-pref]')){
      const key=el.dataset.pref;
      if(el!==document.activeElement||el.type!=='number')el.value=v[key];
      if(el.type==='range'){
        const out=el.nextElementSibling;
        out.textContent=el.value+(out.dataset.unit||'');
      }
      Controls.sync(el);
    }
    for(const el of all('[data-choice]'))el.setAttribute('aria-pressed',String(v[el.dataset.optionKey]===el.dataset.choice));
    for(const el of all('[data-switch]'))el.setAttribute('aria-checked',String(v[el.dataset.switch]));
    for(const el of all('[data-colour]')){
      el.value=v['appearance.colors'][el.dataset.colour];
      el.previousElementSibling.textContent=el.value.toUpperCase();
      Controls.sync(el);
      el.nextElementSibling?.setAttribute('aria-label',el.getAttribute('aria-label'));
    }
    const list=v['backup.include'];
    for(const el of all('[data-part]'))el.checked=list.includes(el.dataset.part);
    $('[data-parts]').textContent=list.length===parts.length?'取消全选':'全选';
    $('#option-palette').hidden=v['appearance.theme']!=='custom';
    remove.hidden=!v[imageKey];
    upload.querySelector('.background-swatch').hidden=!config.hasBackground;
    upload.querySelector('.icon').toggleAttribute('hidden',config.hasBackground);
    upload.lastElementChild.textContent=v[imageKey]?'替换':'上传';
    $('[data-option="appearance.imageOpacity"]').hidden=!config.hasBackground;
    $('[data-option="backup.perChapter"]').hidden=v['backup.history']!=='count';
    $('[data-option="backup.historyMB"]').hidden=v['backup.history']!=='size';
    $('#history-unlimited').checked=!v['history.maxMB'];
    $('#history-cap').hidden=!v['history.maxMB'];
    if(config.invalid&&!code)notify('请先检查 setting.json',true);
  }
  function show(target,key){
    tab=target;hits.hidden=true;query.value='';
    for(const b of nav.children){
      const selected=b.dataset.tab===tab;
      b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;
    }
    for(const panel of all('.option-page'))panel.hidden=panel.dataset.groupName!==tab;
    main.scrollTop=0;exporter.hidden=tab!=='backup';reset.hidden=false;
    notify();update();estimate();
    if(!key)return;
    let targetRow=all('[data-option],[data-entry]').find(n=>(n.dataset.option||n.dataset.entry)===key);
    if(!targetRow)return;
    if(targetRow.hidden&&tab==='backup')targetRow=$('[data-option="backup.history"]');
    if(targetRow.hidden&&tab==='appearance')targetRow=$(key==='appearance.imageOpacity'?'[data-option="appearance.backgroundImage"]':'[data-option="appearance.theme"]');
    targetRow.scrollIntoView({block:'nearest'});
    targetRow.querySelector('input:not([hidden]),.pick-trigger,[aria-pressed=true],[role=switch],button:not(.option-jump)')?.focus({preventScroll:true});
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      targetRow.animate([{backgroundColor:'var(--accent-soft)'},{backgroundColor:'transparent'}],{duration:650});
  }
  const aliases={
    'appearance.theme':'深色 浅色 暗色 自定义 dark light system',
    'appearance.colors':'配色 纸张 主题 背景 颜色 强调色',
    'appearance.transparency':'透明 背景 opacity transparency',
    'appearance.backgroundImage':'图片 背景 壁纸 上传 替换 移除 wallpaper photo',
    'appearance.imageOpacity':'图片 透明度 壁纸 背景 opacity',
    'backup.include':parts.map(k=>partNames[k]).join(' '),
    'backup.format':'备份 体积 大小 JSON 压缩 qbook',
    'backup.perChapter':'历史 数量 上限 条数',
    'backup.historyMB':'历史 容量 体积 大小 MB',
    'history.perChapter':'数量 条数 次数 上限',
    'history.maxMB':'占用 上限 大小 MB',
    'history.backupCopies':'份数 数量 本地 自动'
  };
  function search(){
    const q=query.value.trim();
    if(!q){show(tab);return;}
    const found=[];
    for(const el of all('.option-page')){
      const name=el.dataset.groupName;
      el.hidden=true;
      for(const field of el.querySelectorAll('[data-option],[data-entry]')){
        const key=field.dataset.option||field.dataset.entry;
        const cfg=fields[key];
        if(!cfg&&field.hidden)continue;
        const title=cfg?.label||field.firstElementChild.textContent;
        const label=sections[name][0]+' '+title+' '+(aliases[key]||'');
        if(!matchesSetting(q,label,[key],values(),config.initial))continue;
        found.push('<div class="option-hit"><button data-page="'+name+'" data-locate="'+N.esc(key)+'"><span>'+
          N.esc(title)+(cfg?'<code>'+key+'</code>':'')+'</span><span>'+sections[name][0]+'</span></button>'+(cfg?jump(key):'')+'</div>');
      }
    }
    for(const b of nav.children)b.setAttribute('aria-selected','false');
    hits.innerHTML=found.join('')||'<div class="empty">未找到</div>';
    hits.hidden=false;reset.hidden=exporter.hidden=true;main.scrollTop=0;estimate();
  }
  function change(key,value){
    try{config.set(key,value);}
    catch(e){update();notify(e.message,true);return;}
    notify();
    if(key==='appearance.imageOpacity'||key==='appearance.transparency'){
      const input=$('[data-pref="'+key+'"]');
      input.nextElementSibling.value=value+'%';
      Controls.sync(input);
      config.paintBackground();
      return;
    }else if(key.startsWith('appearance.')||key.startsWith('editor.')){
      config.applyBook(App.state);App.applyPrefs();App.resizeWriting();App.changed('prefs');
    }
    if(key==='editor.minimap'){
      localStorage.setItem('quinternion-minimap',value?'yes':'no');Writer.showOverview(value);UserSettings.changed();
    }else if(key==='ui.scale'){
      Scaling.set(value);
    }else if(key==='history.intervalMinutes'){
      Archives.period(value);UserSettings.changed();
    }else if(key.startsWith('agent.'))Agent.displayPreferences(values());
    if(key.startsWith('backup.')||key.startsWith('history.'))estimate();
    update();
  }
  function jsonView(key){
    if(code)return;
    Controls.close();config.editing(true);query.value='';notify();
    query.placeholder=innerWidth<480?'查找':'查找键或值';
    root.classList.add('json-editing');nav.hidden=main.hidden=true;
    file.innerHTML=N.icon('left')+'<span class="opt-full">设置</span>';
    file.setAttribute('aria-label','设置');
    file.title='设置';
    const box=$('#settings-source');box.hidden=false;
    save.textContent='应用';reload.hidden=false;reset.hidden=exporter.hidden=true;
    folder.hidden=!window.desktop?.rust;
    $('.modal-head>span').textContent='setting.json';
    code=settingsEditor(box,config.text,config.mobile,notify);
    estimate();
    if(key)code.find(JSON.stringify(key));else code.focus();
  }
  function leaveJSON(){
    code.destroy();code=null;disarm=false;config.editing(false);
    $('#settings-source').hidden=true;root.classList.remove('json-editing');nav.hidden=main.hidden=false;
    $('.modal-head>span').textContent='设置';
    file.innerHTML=fileLabel();
    file.title='setting.json';file.setAttribute('aria-label','setting.json');
    query.placeholder=innerWidth<480?'查找':'查找设置';query.value='';
    save.textContent='完成';reload.hidden=folder.hidden=true;
    fillFonts();show(tab);
  }
  function discard(){
    if(!code.changed||disarm)return true;
    disarm=true;notify('再次操作将放弃未保存的修改',true);return false;
  }
  function guard(){
    if(!code)return false;
    if(!saving&&discard())leaveJSON();
    return true;
  }

  async function commit(){
    if(saving)return;
    if(!code){await config.flush();if(UI.live(save))App.closeModal();return;}
    const typed=code.validate(true);
    if(!typed)return;
    const language=typed['ui.language']!==(Locale.en?'en':'zh-CN');
    if(language&&(Agent.busy||Writer.composing||App.state.cloud?.auth?.lan)){
      notify('操作正在进行，请稍后重试',true);return;
    }
    saving=save.disabled=true;
    try{
      await config.replace(code.value());
      if(language){
        await App.flush();await Agent.flush();await UserSettings.flush();
        sessionStorage.setItem('qi-show-settings','1');location.reload();return;
      }
      if(active){leaveJSON();notify('已保存');}
    }catch(e){notify(e.message||'保存失败',true);}
    finally{saving=save.disabled=false;}
  }
  root.addEventListener('dispose',()=>{
    active=false;events.abort();clearTimeout(noticeTimer);inspector?.dispose();code?.destroy();
    config.editing(false);config.flush();current=null;
  },{once:true});
  window.addEventListener('qi-options-loaded',()=>{
    if(!active||code||!UI.live(root))return;
    fillFonts();update();estimate();
  },{signal:events.signal});
  query.oninput=()=>{if(!code)search()};
  query.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Enter'){
      e.preventDefault();e.stopPropagation();
      if(code)code.find(query.value,true);
      else if(query.value.trim())hits.querySelector(e.ctrlKey?'[data-to-key]':'[data-locate]')?.click();
    }
    if(!code&&e.key==='ArrowDown'&&!hits.hidden)hits.querySelector('button')?.focus();
  };
  dialog.addEventListener('keydown',e=>{
    if(e.isComposing||Controls.open)return;
    if(e.key==='Escape'&&query.value){e.preventDefault();e.stopPropagation();query.value='';if(!code)show(tab);return;}
    if(!e.ctrlKey&&!e.metaKey)return;
    if(['f',','].includes(e.key.toLowerCase())){e.preventDefault();e.stopPropagation();query.focus();query.select();}
    if(e.key.toLowerCase()==='s'&&code){e.preventDefault();e.stopPropagation();commit();}
  },true);
  nav.onkeydown=e=>{
    const keys=['ArrowDown','ArrowRight','ArrowUp','ArrowLeft'],i=keys.indexOf(e.key);
    if(i<0)return;
    e.preventDefault();
    const next=nav.children[(Array.from(nav.children).indexOf(e.target)+(i>1?-1:1)+nav.children.length)%nav.children.length];
    next.click();next.focus();
  };
  root.addEventListener('input',e=>{
    if(code){disarm=false;return;}
    const el=e.target,key=el.dataset.pref;
    if(!key)return;
    if(el.type==='range')change(key,Number(el.value));
    if(el.type==='number'&&el.value&&el.validity.valid)change(key,Number(el.value));
  });
  root.addEventListener('change',e=>{
    if(code)return;
    const el=e.target,key=el.dataset.pref;
    if(el.dataset.part){
      change('backup.include',all('[data-part]:checked').map(n=>n.dataset.part));
    }else if(el.id==='history-unlimited'){
      change('history.maxMB',el.checked?0:64);
    }else if(el.dataset.colour){
      change('appearance.colors',{...values()['appearance.colors'],[el.dataset.colour]:el.value});
    }else if(key){
      if(!el.validity.valid||!el.value){el.value=values()[key];notify('设置值无效',true);}
      else change(key,Number(el.value));
    }
  });
  root.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b||code)return;
    const d=b.dataset;
    if(d.tab)show(d.tab);
    else if(d.locate)show(d.page,d.locate);
    else if(d.toKey){tab=b.closest('.option-page')?.dataset.groupName||b.parentElement.querySelector('[data-page]')?.dataset.page||tab;jsonView(d.toKey);}
    else if(d.choice)change(d.optionKey,d.choice);
    else if(d.switch)change(d.switch,!values()[d.switch]);
    else if('scaleReset' in d)change('ui.scale',100);
    else if(d.base){
      const light={background:'#f9f8f6',paper:'#fefdfb',text:'#181817',secondary:'#5e5e59',accent:'#181817',divider:'#e2e1de'};
      const dark={background:'#161615',paper:'#1f1f1e',text:'#f3f2ed',secondary:'#b6b5af',accent:'#f2f1ec',divider:'#3a3a38'};
      change('appearance.colors',d.base==='moon'?dark:d.base==='sun'?light:{...customColors});
    }
    else if('parts' in d)change('backup.include',values()['backup.include'].length===parts.length?['chapters']:[...parts]);
  });
  $('#language-switch').onclick=()=>Locale.switchLanguage(true);
  $('#check-updates').onclick=()=>Locale.update();
  $('.release-row').hidden=!!Locale.preview;
  $('#archive-manage').onclick=()=>Archives.manage();
  if(!window.__TAURI__?.core?.invoke)$('#archive-manage').parentElement.hidden=true;
  $('#options-agent-open').onclick=()=>$('#agent-manage').click();
  async function setImage(clear){
    if(saving||config.invalid){if(config.invalid)notify('请先检查 setting.json',true);return;}
    const selected=clear?null:await N.file(fileTypes);
    if((!clear&&!selected)||!UI.live(root)||code||saving)return;
    saving=upload.disabled=remove.disabled=reset.disabled=file.disabled=save.disabled=true;
    upload.setAttribute('aria-busy','true');
    try{
      const image=selected?await prepareBackground(selected,config.mobile):null;
      if(!active||!UI.live(root)||code)return;
      await config.setBackground(image);
      if(active){notify();update();}
    }catch(e){
      if(active)notify(e?.message||'无法保存背景图片',true);
    }finally{
      saving=upload.disabled=remove.disabled=reset.disabled=file.disabled=save.disabled=false;
      upload.removeAttribute('aria-busy');
    }
  }
  upload.onclick=()=>setImage(false);
  remove.onclick=()=>setImage(true);
  file.onclick=()=>{if(code)guard();else jsonView()};
  save.onclick=commit;
  folder.onclick=()=>config.folder().catch(()=>notify('目录不可用',true));
  reload.onclick=async()=>{
    if(!discard())return;
    await config.refresh(true);
    if(!active)return;
    leaveJSON();jsonView();
  };
  reset.onclick=()=>{
    const keys=all('[data-group-name="'+tab+'"] [data-option]').map(n=>n.dataset.option);
    for(const k of keys)config.set(k,structuredClone(config.initial[k]));
    config.apply();App.changed('prefs');update();fillFonts();estimate();
  };
  exporter.onclick=async()=>{
    if(exporter.disabled||saving)return;
    exporter.disabled=true;notify('正在导出');
    try{
      // A user may be exporting to another drive precisely because local
      // persistence failed. Do not clear the writer's pending/error state.
      let unsaved=false;
      try{await App.flush();}catch{unsaved=true;}
      if(!UI.live(exporter))return;
      const name=(App.state.title||'未命名').replace(/[<>:"/\\|?*]/g,'_');
      const prepared=!unsaved&&inspector?.prepared(App.state,App.revision,values());
      inspector?.dispose();inspector=null;
      const result=await saveBook(App.state,name,values(),events.signal,prepared);
      if(UI.live(exporter)){
        notify('');
        if(result){
          App.closeModal();
          if(unsaved)App.toast('已导出当前内容，本机保存仍未完成');
        }else estimate();
      }
    }catch(e){notify(e?.message||'导出失败',true);estimate();}
    finally{exporter.disabled=false;}
  };
  current={guard,refresh:estimate};
  $('.image-cache').hidden=true;
  fillFonts();Agent.settings();UserSettings.bind();Shelf.cacheSettings();
  show(tab);
  if(Preferences.mobile)dialog.querySelector('.modal-head button[data-action="modal-close"]').focus({preventScroll:true});
  else query.focus({preventScroll:true});
  config.refresh();
}
export const Settings={open,loaded,restoreVersion:(book,c,v)=>restoreVersion(book,c,v,values(),N.uid),snapshot:(book,c,force,beforeEdit)=>snapshot(book,c,values(),force,beforeEdit,N.uid),readBackup,omitted,guard:()=>current?.guard(),changed:()=>current?.refresh()};
