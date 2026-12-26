import {modelsFor,modelLabel,displayDefaults,seconds,speed} from './agent-options.js';
import {record,completion} from './agent-stats.js';
import {floatingWindow,floatingLauncher} from './floating-window.js';
import {fileDesk} from './agent-files.js';
import {library,conversations,randomId,fileRecord} from './agent-storage.js';
import {fileUrl} from './agent-file-format.js';
import {recentMessages,searchMessages,steeringPolicy} from './agent-history.js';
import {choiceKey} from './user-settings.js';
import {activity,disclosure,countLabel,scopeSummary,changeCapsule,changeCounts,counter,diffRow} from './agent-activity.js';
import {permissions,permits,allowedOps,checkAccess,editRights} from './agent-permissions.js';
import {replyView} from './agent-reply.js';
import {request,quotaWindows,openSource,watchRun} from './agent-transport.js';
import {views} from './agent-tools.js';
import {includeNamed} from './agent-targets.js';
import {captureContext,lookup,readBook,bookId,plan,showDraft} from './agent-actions.js';

const limit=8,maxRunning=4;
const $=s=>document.querySelector(s);
function el(tag,cls,text){
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(text!=null)node.textContent=text;
  return node;
}
function b(label,icon,run,cls='icon-button'){
  const btn=el('button',cls);btn.type='button';
  btn.title=label;btn.setAttribute('aria-label',label);
  if(icon)btn.innerHTML=N.icon(icon);
  if(!icon||cls.split(/\s+/).includes('button'))btn.append(document.createTextNode(label));
  btn.onclick=run;
  return btn;
}
const options=(id,title,values)=>'<select id="agent-'+id+'" aria-label="'+title+'">'+
  values.map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select>';
const effort=[['','默认'],['none','None'],['minimal','Minimal'],['low','Low'],['medium','Medium'],['high','High'],['xhigh','XHigh']];
const labels={queueOrder:'队列排序',personFields:'人物资料',layout:'整理关系图',moveNode:'移动节点',movePin:'移动标记',schedule:'调整日程',bookTitle:'作品名',appearance:'外观设置',prepend:'补充开篇',timeline:'时间线',board:'关系图',node:'节点',edge:'连线',rename:'重命名',complete:'任务状态',append:'续写',insert:'插入',selection:'选段',replace:'替换',title:'标题',summary:'摘要',chapter:'章节',person:'人物',task:'队列',event:'事件',link:'关联',pin:'标记',update:'修改'};
const locationName=nav=>views[nav.view]+(nav.label?' · '+nav.label:'');
const presets=[['续写','沿用当前文风和视角，续写当前章。'],['润色','保留原意和叙事视角，润色所选文字。'],['检查设定','检查上下文中的设定矛盾，给出具体修改建议。']];
function roll(node){node.scrollTop=node.scrollHeight;}
export function createPanel(cfg,person,{describe,settings,profile}){
  const events=new AbortController(),signal=events.signal;
  const launch=b('Agent',null,open,'agent-launch');
  launch.replaceChildren(Presence.avatar(person));
  launch.id='agent-launch';launch.setAttribute('aria-haspopup','dialog');
  const root=el('section','agent-panel');root.id='agent-panel';root.hidden=true;
  root.setAttribute('role','dialog');root.setAttribute('aria-label','Agent');
  const head=el('header'),log=el('div','agent-log'),tools=el('div','agent-tools'),input=el('textarea'),composer=el('div','agent-compose');
  const title=el('div','agent-heading');
  title.append(el('strong',null,cfg.name),el('span',null,'@'+cfg.handle));
  const more=b('对话列表','history',sessions),plus=b('新对话','plus',()=>add(true)),minimize=b('收起','minus',hide);
  more.id='agent-sessions';plus.id='agent-new';minimize.id='agent-hide';
  const badge=b('Agent 资料',null,profile,'agent-badge');
  badge.setAttribute('aria-haspopup','dialog');badge.replaceChildren(Presence.avatar(person));
  head.append(badge,title,more,plus,b('设置','settings',settings),minimize);
  head.title='拖动移动，双击复位';
  let savedModels=modelsFor(cfg),display={...displayDefaults,...cfg.display};
  const quota=b('额度',null,quotaDialog,'agent-quota');quota.id='agent-quota';
  const selector=el('select');selector.id='agent-model-choice';selector.setAttribute('aria-label','模型');
  const fast=b('快速模式','bolt',()=>{thread.fast=!thread.fast;saveChoices(thread);header();});
  fast.id='agent-fast';
  const controls=el('div','agent-controls');
  controls.append(selector);controls.insertAdjacentHTML('beforeend',options('effort','推理等级',effort));
  controls.append(fast,quota);
  log.setAttribute('role','log');log.setAttribute('aria-live','polite');
  input.id='agent-input';input.rows=2;input.placeholder='和我一起写…';input.maxLength=10000;
  input.setAttribute('aria-label','消息');
  tools.innerHTML=options('mode','权限',[['ask','对话'],['review',Locale.en?'Review':'协作'],['auto','自动'],['rights','管理权限…']])+
    options('scope','上下文',[['near','附近'],['selection','选区'],['book','全书'],['none','无']]);
  const rights=b('本次对话权限','shield',rightsDialog);rights.id='agent-permissions';
  const web=b('联网搜索','globe',()=>{thread.web=!thread.web;header();});
  const send=b('发送','send',()=>submit(),'agent-send');
  const stop=b('停止','stop',()=>cancel(thread),'agent-stop');stop.hidden=true;
  web.id='agent-web';send.id='agent-send';stop.id='agent-stop';
  const actions=el('div','agent-send-actions');
  actions.append(stop,send);tools.append(rights,web,actions);
  const notice=el('button','agent-background');
  notice.type='button';notice.hidden=true;
  composer.append(input,tools);root.append(head,controls,notice,log,composer);
  document.body.append(launch,root);
  Controls.mount(root);
  const model=selector.nextElementSibling;
  model.id='agent-model';model.classList.add('agent-model');
  const fields=Object.fromEntries(['effort','mode','scope'].map(k=>[k,$('#agent-'+k)]));
  let threads=[],thread,opened=false,saving=false,identity=bookId();
  const journal=[];
  const floating=floatingWindow(root,head,signal);
  const bubble=floatingLauncher(launch,signal);
  let stats=null,statsAt=0,poll,metaJob,afterTurn;
  const windows=()=>stats?quotaWindows(stats,thread.model):[];
  function scheduleQuota(){
    if(!isMagpie()||signal.aborted||!display.quota)return;
    clearTimeout(afterTurn);
    afterTurn=setTimeout(()=>updateQuota(true),Math.max(1200,statsAt+12000-Date.now()));
  }
  const active=()=>threads.filter(t=>t.job).length;
  const selected=()=>Writer.view?.state.selection.main;
  const previewOff=()=>{if(!Writer.composing)Writer.previewAgent(null);};
  for(const [key,field] of Object.entries(fields))field.onchange=()=>{
    if(key==='mode'&&field.value==='rights'){
      field.value=thread.mode;Controls.sync(field);rightsDialog();return;
    }
    if(key==='mode'&&field.value==='auto'&&thread.mode!=='auto'){
      const t=thread;
      field.value=t.mode;Controls.sync(field);
      App.modal('自动执行','<p>本次对话可直接改动作品。联网后仍需确认。</p>',
        N.textButton('取消','modal-close')+'<button class="button primary" id="agent-auto-yes">启用</button>');
      $('#agent-auto-yes').onclick=()=>{t.mode='auto';App.closeModal();header();};
      return;
    }
    const t=thread;
    t[key]=field.value;
    saveChoices(t);
    if(key==='scope'||key==='mode'){
      if(t.job&&(key==='scope'||t.mode==='ask'))cancel(t);
      if(t.proposal&&!allows(t,t.proposal.actions,t.proposal.manual))discard(t,t.proposal);
    }
    header();
  };
  function saveChoices(t){
    // Never grant automatic execution or a network search on relaunch.
    const data={model:t.model,effort:t.effort,fast:t.fast,mode:t.mode==='ask'?'ask':'review',
      scope:t.scope==='none'?'none':'near',rights:t.rights};
    try{
      localStorage.setItem(choiceKey,JSON.stringify(data));
      window.UserSettings?.changed();
    }catch{App.toast('保存失败');}
  }
  function blank(){
    const fresh={id:randomId(),title:'新对话',model:thread?.model||cfg.model,effort:thread?.effort??cfg.effort??'xhigh',
      mode:'review',scope:selected()&&!selected().empty?'selection':'near',fast:thread?.fast||false,web:false,
      draft:'',records:[],files:[],turns:[],rights:permissions(),job:null};
    if(!thread){
      try{
        const last=JSON.parse(localStorage.getItem(choiceKey));
        if(last){
          if(savedModels.some(row=>row.id===last.model))fresh.model=last.model;
          if(effort.some(([value])=>value===last.effort))fresh.effort=last.effort;
          fresh.fast=display.fast&&last.fast===true;
          if(last.mode==='ask')fresh.mode='ask';
          if(last.scope==='none')fresh.scope='none';
          for(const key of Object.keys(fresh.rights))if(last.rights?.[key]===false)fresh.rights[key]=false;
        }
      }catch{}
    }else fresh.rights={...thread.rights,bookFiles:false,bookHistory:false};
    return fresh;
  }
  function add(focus){
    if(!room())return;
    const fresh=blank();
    threads.push(fresh);switchTo(fresh,focus);
    if(!manualSide&&innerWidth>=650&&threads.length>1)toggleSide(true,false);
    else if(!root.classList.contains('agent-wide-tabs'))toggleSide(false,false);
    if(sideOpen)tabList.scrollTop=0;
  }
  function resetUnread(t){
    t.unread=false;t.edits=0;
  }
  function switchTo(t,focus=true){
    if(thread)thread.draft=input.value;
    previewOff();thread=t;resetUnread(t);input.value=t.draft;
    archive.select(t);draw();header();resizeInput();
    if(focus)input.focus({preventScroll:true});
  }
  let drive=library(identity),archive=conversations(drive,warn),restoreId=0;
  let sideOpen=false,manualSide=false;
  const side=el('aside','agent-side'),sideHead=el('div','agent-side-head'),tabList=el('div','agent-side-list');
  const closeSide=b('收起侧栏','left',()=>toggleSide(false));
  tabList.id='agent-session-list';tabList.setAttribute('role','tablist');tabList.setAttribute('aria-orientation','vertical');
  sideHead.append(el('strong','','对话'),b('新对话','plus',()=>add(true)),closeSide);
  const changeLog=b('改动记录','pen',receipts,'button');changeLog.id='agent-changes';changeLog.hidden=true;
  side.append(sideHead,tabList,changeLog);side.inert=true;
  side.id='agent-side';more.setAttribute('aria-controls',side.id);
  const shade=el('button','agent-side-shade');shade.type='button';shade.tabIndex=-1;shade.setAttribute('aria-label','收起侧栏');
  shade.onclick=()=>toggleSide(false);root.append(shade,side);
  const desk=fileDesk({root,composer,input,signal,describe,thread:()=>thread,store:()=>drive,
    refresh(t){persist(t);if(t===thread)header();}});
  function warn(e){if(!signal.aborted)App.toast(describe(e));}
  function persist(t,now=false){
    if(!t||t.deleted||!threads.includes(t))return;
    archive.save(t,t===thread,now);
  }
  function flush(){
    if(thread)thread.draft=input.value;
    return archive.flush();
  }
  function checkBook(){
    if(identity===bookId())return false;
    for(const t of threads){
      cancel(t,true);
      for(const item of t.files)item.cancel?.abort();
    }
    flush();identity=bookId();journal.length=0;threads=[];thread=null;
    drive=library(identity);archive=conversations(drive,warn);startChats();
    return true;
  }
  function layoutSide(){
    const wide=innerWidth>=650&&(!root.classList.contains('agent-sized')||root.offsetWidth>=540);
    // Keep the sidebar in its desktop layout throughout the close transition.
    root.classList.toggle('agent-wide-tabs',wide);
    root.classList.toggle('agent-side-open',sideOpen);
    if(!sideOpen&&side.contains(document.activeElement))more.focus({preventScroll:true});
    side.inert=!sideOpen;
    side.setAttribute('aria-hidden',String(!sideOpen));
    more.setAttribute('aria-expanded',String(sideOpen));
    if(!root.hidden)floating.render();
  }
  function toggleSide(show,manual=true){
    sideOpen=show;
    if(manual)manualSide=true;
    layoutSide();
    if(show)renderTabs();
  }
  function sessions(){toggleSide(!sideOpen);}
  function renderTabs(){
    changeLog.hidden=journal.length===0;
    if(!sideOpen)return;
    const rows=new Map(archive.catalogue);
    for(const t of threads)rows.set(t.id,{id:t.id,title:t.records.length?t.title:t.draft.trim().slice(0,32)||t.files[0]?.row?.name||t.title});
    const y=tabList.scrollTop;
    tabList.replaceChildren();
    for(const item of rows.values()){
      const t=threads.find(x=>x.id===item.id);
      const row=el('div','agent-session');
      const pick=b(item.title||'新对话',null,()=>goToChat(item.id),'agent-session-pick');
      pick.setAttribute('role','tab');pick.setAttribute('aria-selected',String(t===thread));
      pick.classList.toggle('active',t===thread);
      if(t?.job||t?.unread){
        const state=t.job?'回复中':t.edits?countLabel(t.edits,'项改动','change'):'新消息';
        pick.append(el('span','agent-tab-state',state));
      }
      pick.onkeydown=e=>{
        if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
        e.preventDefault();
        const tabs=[...tabList.querySelectorAll('[role=tab]')];
        const focus=e.key==='Home'?0:e.key==='End'?tabs.length-1:(tabs.indexOf(pick)+(e.key==='ArrowDown'?1:-1)+tabs.length)%tabs.length;
        tabs[focus]?.focus();
      };
      const remove=b('删除对话','close',()=>{
        if(t?.applying||saving)return App.toast('保存中');
        App.modal('删除对话','<p>'+N.esc(item.title)+'</p>'+ '<p>保留会话文件</p>',N.textButton('取消','modal-close')+
          '<button class="button primary" id="agent-drop">删除</button>');
        $('#agent-drop').onclick=async e=>{
          if(checkBook()||saving||t?.applying)return;
          e.target.disabled=true;const current=archive;
          try{
            if(t){cancel(t,true);for(const f of t.files)f.cancel?.abort();t.deleted=true;}
            await current.drop(item.id);
            if(current!==archive)return;
            if(t)threads.splice(threads.indexOf(t),1);
            App.closeModal();
            if(t===thread){thread=null;if(threads.length)switchTo(threads.at(-1));else add(false);}
            renderTabs();
          }catch(err){if(t)t.deleted=false;e.target.disabled=false;warn(err);}
        };
      });
      row.append(pick,remove);tabList.prepend(row);
    }
    tabList.scrollTop=y;
  }
  async function goToChat(id,restore=false){
    const version=++restoreId,original=thread;
    let target=threads.find(t=>t.id===id);
    if(!target){
      try{
        const data=await archive.get(id);
        if(version!==restoreId||signal.aborted||checkBook()||restore&&(original!==thread||thread?.draft||thread?.records.length||thread?.files.length))return;
        if(restore&&threads.length===1){threads=[];thread=null;}
        if(!room())return;
        target=blank();
        target.id=id;target.title=data.title||'新对话';target.draft=data.draft||'';
        target.records=data.records;target.files=(data.files||[]).map(fileRecord).filter(Boolean).map(row=>({row}));
        if(savedModels.some(v=>v.id===data.model))target.model=data.model;
        if(effort.some(v=>v[0]===data.effort))target.effort=data.effort;
        target.fast=display.fast&&data.fast===true;target.mode=data.mode==='ask'?'ask':'review';
        target.scope=data.scope==='none'?'none':'near';
        for(const k of Object.keys(target.rights))if(data.rights?.[k]===false)target.rights[k]=false;
        threads.push(target);
        for(const record of target.records.slice(-18))renderPast(target,record);
      }catch(e){warn(e);if(!thread)add(false);return;}
    }
    switchTo(target,!restore);
    if(!root.classList.contains('agent-wide-tabs'))toggleSide(false,false);
  }
  function room(){
    if(threads.length<limit)return true;
    const old=threads.find(t=>t!==thread&&!t.job&&!t.proposal&&!t.applying&&!t.files.some(f=>!f.row)&&archive.catalogue.has(t.id));
    if(!old){App.toast('对话已满，请先关闭一个');return false;}
    persist(old,true);threads.splice(threads.indexOf(old),1);
    return true;
  }
  function startChats(){
    ++restoreId;const db=archive;
    add(false);
    db.load().then(async()=>{
      if(db!==archive||signal.aborted)return;
      const id=db.catalogue.has(db.last)?db.last:[...db.catalogue.keys()].at(-1);
      if(id)await goToChat(id,true);
      if(!manualSide&&innerWidth>=650&&db.catalogue.size>1)toggleSide(true,false);
      renderTabs();
    }).catch(warn);
  }
  window.addEventListener('pagehide',flush,{signal});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();},{signal});
  function copyReply(turn){
    if(!turn.record.reply||turn.copy)return;
    const copy=turn.copy=b('复制回复','copy',async()=>{
      const text=turn.record.reply;
      if(!text)return;
      try{
        if(typeof window.QuinternionAndroid?.invoke==='function')await __TAURI__.core.invoke('agent_copy',{text});
        else await navigator.clipboard.writeText(text);
      }catch{
        const focus=document.activeElement,field=el('textarea');
        field.value=text;field.readOnly=true;field.style.cssText='position:fixed;top:0;left:0;opacity:0;pointer-events:none';
        document.body.append(field);
        let ok=false;
        try{field.select();ok=document.execCommand('copy');}catch{}
        finally{field.remove();focus?.focus({preventScroll:true});}
        if(!ok){App.toast('复制失败');return;}
      }
      copy.innerHTML=N.icon('check');clearTimeout(turn.copyTimer);
      turn.copyTimer=setTimeout(()=>{copy.innerHTML=N.icon('copy');},1200);
    },'icon-button agent-copy');
    turn.result.append(copy);
  }
  function insertion(t,turn,reply){
    const insert=b('插入正文','pen',()=>{
      if(checkBook()||t.proposal||t.job||t!==thread)return;
      try{
        const {snap:here}=captureContext('near');
        offer(t,turn,here,[{op:'insert',text:reply}],false,true);insert.remove();
      }catch(e){turn.status.textContent=describe(e);}
    },'button agent-insert');
    turn.result.append(insert);
  }
  function sourcesFor(turn,sources){
    if(!sources.length)return;
    const refs=el('div','agent-sources');
    sources.forEach((s,i)=>{
      const a=b((i+1)+' · '+s.title,null,()=>openSource(s.url).catch(()=>App.toast('无法打开链接')),'agent-source');
      a.title=s.url;refs.append(a);
    });
    turn.result.append(refs);
  }
  function references(turn,rows){
    const files=(rows||[]).map(fileRecord).filter(Boolean);
    turn.fileRefs=new Map(files.map(entry=>[fileUrl(entry),entry]));
    const other=files.filter(row=>!turn.record.reply?.includes(']('+fileUrl(row)+')'));
    if(other.length){
      const box=el('div','agent-file-pills');desk.pills(box,other);turn.result.append(box);
    }
    return files.map(entry=>({url:fileUrl(entry),entry}));
  }
  function renderPast(t,record){
    const turn=begin(t,record.message,null,record);
    const sources=(record.sources||[]).filter(s=>/^https:\/\//i.test(s.url)).slice(0,12);
    const citations=references(turn,record.refs);
    turn.reply(record.reply||'',[...sources,...citations]);
    if(record.state!=='done')turn.status.textContent=({steered:'已变向',failed:'请求中断',running:'请求中断'})[record.state]||'已停止';
    if(record.info)turn.status.textContent=record.info;
    if(record.changes?.length){
      const more=b(countLabel(record.changes.length,'项改动','change'),'pen',null,'button');
      const fold=el('div','agent-fold'),body=el('div','agent-change-body'),diff=el('div','agent-diff');
      for(const step of record.changes)diff.append(diffRow(step,step.label));
      body.append(diff);fold.append(body);
      disclosure(more,fold,false);turn.result.append(more,fold);
    }
    if(record.data){turn.data=record.data;metrics(turn);}
    sourcesFor(turn,sources);
    if(record.insertable&&record.reply)insertion(t,turn,record.reply);
    if(record.reply)turn.result.append(desk.download(t,turn,record.reply,persist));
    copyReply(turn);
    if(record.files?.length)desk.pills(turn.question,record.files.filter(fileRecord));
    if(record===t.records.at(-1)&&['running','failed'].includes(record.state)&&record.provider===cfg.api.url){
      const saved=record.retryFiles||record.files||[];
      if(Array.isArray(saved)&&saved.every(fileRecord))retryButton(t,turn,saved);
    }
    return turn;
  }
  function choices(){
    selector.replaceChildren();
    for(const row of savedModels)selector.add(new Option(modelLabel(row.id,cfg),row.id));
    selector.add(new Option('管理模型…',''));
    Controls.sync(selector);
  }
  selector.onchange=()=>{
    if(!selector.value){
      selector.value=thread.model;Controls.sync(selector);settings('models');return;
    }
    thread.model=selector.value;saveChoices(thread);header();updateQuota();
  };
  choices();
  function metrics(turn){
    const d=turn.data;
    if(!d)return;
    const parts=[],u=d.usage||{};
    const limit=savedModels.find(row=>row.id===d.model)?.limit;
    if(display.replyModel)parts.push(modelLabel(d.model,cfg));
    if(display.speed)parts.push(d.rate.ms?(d.rate.streaming?'':'平均 ')+speed(d.rate.tokens,d.rate.ms):'TPS —');
    if(display.context&&d.context==null)parts.push('上下文 —');
    if(display.context&&d.context!=null){
      const total=d.context.toLocaleString();
      const pct=limit?Math.round(d.context*1000/limit)/10:null;
      parts.push('上下文 '+total+(limit?' / '+limit.toLocaleString()+' · '+(pct===0&&d.context>0?'<0.1':pct)+'%':''));
    }
    for(const [flag,key,label] of [['input','input','输入'],['output','output','输出'],['cache','cache','缓存'],['reasoning','reasoning','推理'],['tokens','total','总计']]){
      if(display[flag])parts.push(label+' '+(u[key]!=null?u[key].toLocaleString():'—'));
    }
    if(display.first)parts.push('首字 '+seconds(d.first));
    if(display.time)parts.push('耗时 '+seconds(d.duration));
    turn.meta.replaceChildren(...parts.map(s=>el('span','',s)));
    turn.meta.hidden=!parts.length;
  }
  function updateSend(){
    const ready=!thread.files.some(x=>!x.row)&&(input.value.trim()||thread.files.length);
    const disabled=!!thread.applying||!ready;
    if(send.disabled!==disabled)send.disabled=disabled;
    const steering=!!thread.job;
    if(send.classList.contains('working')!==steering){
      stop.hidden=!steering;
      actions.classList.toggle('steering',steering);
      send.classList.toggle('working',steering);
      send.innerHTML=N.icon(steering?'turn':'send');
      send.title=steering?'即时变向':'发送';
      send.setAttribute('aria-label',send.title);
      input.placeholder=steering?'补充要求或调整方向…':'和我一起写…';
    }
  }
  function header(){
    if(!thread||signal.aborted)return;
    for(const key in fields){
      const field=fields[key];field.value=thread[key];Controls.sync(field);
    }
    selector.value=thread.model;Controls.sync(selector);model.title=thread.model;
    fields.effort.nextElementSibling.hidden=!display.effort;
    fast.hidden=!display.fast;quota.hidden=!display.quota;
    root.classList.toggle('agent-no-avatars',!display.avatar);
    rights.classList.toggle('restricted',Object.values(thread.rights).includes(false));
    web.disabled=!thread.rights.web;
    for(const insert of log.querySelectorAll('.agent-insert'))insert.hidden=!thread.rights.text;
    fast.setAttribute('aria-pressed',String(thread.fast));web.setAttribute('aria-pressed',String(thread.web));
    updateSend();
    renderTabs();
    const count=active();
    launch.classList.toggle('busy',!!count);
    more.classList.toggle('notice',threads.some(t=>t.unread));
    const updated=threads.find(t=>t!==thread&&t.edits);
    notice.hidden=!updated;
    if(updated){
      notice.replaceChildren(el('span',null,updated.title),el('strong',null,'已应用 '+countLabel(updated.edits,'项改动','change')),el('span',null,'查看'));
      notice.onclick=()=>switchTo(updated);
    }else notice.onclick=null;
    more.title=thread.title+' · '+threads.length;
    if(count>1)more.dataset.jobs=count;else delete more.dataset.jobs;
    const topic=thread.turns.length&&display.topic?thread.title:display.handle?'@'+cfg.handle:'';
    title.lastElementChild.textContent=topic;title.lastElementChild.hidden=!topic;
    title.classList.toggle('short-name',Array.from(cfg.name).length<=5);
    title.title=cfg.name+(display.handle?' · @'+cfg.handle:'')+(display.topic?' · '+thread.title:'');
    const hint=windows()[0];
    quota.textContent=hint?Number(hint.remaining.toFixed(1))+'%':'额度';
    quota.title=hint?hint.name+' · '+quota.textContent:'额度';
    quota.setAttribute('aria-label',quota.title);
  }
  function isMagpie(){return /^http:\/\/(127\.0\.0\.1|localhost):3425\//.test(cfg.api.url)||cfg.quota;}
  function updateQuota(force=false){
    if(!display.quota||!isMagpie()||metaJob||!opened||(!force&&Date.now()-statsAt<60000))return;
    statsAt=Date.now();
    metaJob=request(cfg.api,{},signal,null,'magpie/quotas').then(raw=>{
      const rows=JSON.parse(raw).data;
      stats={data:Array.isArray(rows)?rows.slice(0,128).map(row=>({provider:row?.provider,windows:Array.isArray(row?.windows)?row.windows.slice(0,12).filter(Boolean):[]})):[]};
    }).catch(()=>{stats=null;}).finally(()=>{
      metaJob=null;header();
      if($('#agent-quota-list'))quotaRows();
    });
  }
  function quotaRows(){
    const list=$('#agent-quota-list');if(!list)return;
    list.replaceChildren();
    const available=windows();
    if(!available.length)list.append(el('p',null,metaJob?'加载中':'接口未提供额度'));
    for(const item of available){
      const row=el('div','agent-meter'),label=el('div');
      label.append(el('span',null,item.name),el('strong',null,'剩余 '+Number(item.remaining.toFixed(1))+'%'));
      const progress=el('progress');progress.max=100;progress.value=item.remaining;
      row.append(label,progress);
      if(Number.isFinite(item.reset))row.append(el('div',null,'重置 '+new Date(item.reset).toLocaleString()));
      list.append(row);
    }
  }
  function quotaDialog(){
    App.modal('额度','<div id="agent-quota-list"></div>','<button class="button" id="agent-show-stats">统计</button>'+
      (isMagpie()?'<button class="button" id="agent-refresh">刷新</button>':''));
    $('#agent-show-stats').onclick=()=>settings('stats');
    quotaRows();
    if($('#agent-refresh'))$('#agent-refresh').onclick=()=>{updateQuota(true);quotaRows();};
  }
  const following=t=>opened&&thread===t&&t.follow!==false;
  log.addEventListener('scroll',()=>{
    if(thread&&opened)thread.follow=log.scrollHeight-log.clientHeight-log.scrollTop<28;
  },{signal});
  // Let the text field size itself when supported. On earlier WebViews,
  // coalesce all input events into one layout read per frame.
  const nativeSize=CSS.supports('field-sizing','content');
  let sizing=0;
  function inputHeight(height){
    const extra=Math.max(0,height-48)+'px';
    if(root.style.getPropertyValue('--agent-extra')!==extra)root.style.setProperty('--agent-extra',extra);
  }
  if(nativeSize){
    const observer=new ResizeObserver(([entry])=>{
      if(entry.contentRect.height>0)inputHeight(entry.borderBoxSize?.[0]?.blockSize??input.offsetHeight);
    });
    observer.observe(input);
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
  }else signal.addEventListener('abort',()=>cancelAnimationFrame(sizing),{once:true});
  function resizeInput(){
    if(nativeSize||sizing||root.hidden)return;
    sizing=requestAnimationFrame(()=>{
      sizing=0;
      input.style.height='auto';
      const lines=Math.max(44,Math.min(128,input.scrollHeight));
      input.style.height=lines+'px';
      inputHeight(lines);
    });
  }
  input.oninput=()=>{
    thread.draft=input.value;resizeInput();
    persist(thread);
    updateSend();
  };
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(!e.repeat)submit();}
    if(e.key!=='Escape')e.stopPropagation();
  };
  function draw(){
    if(!thread)return;
    desk.draw();
    root.classList.toggle('agent-empty',!thread.turns.length);
    log.replaceChildren();
    if(!thread.turns.length){
      const quick=el('div','agent-quick');
      for(const [label,message] of presets){
        const btn=b(label,null,()=>{
          input.value=message;
          if(label==='润色')thread.scope='selection';
          input.oninput();input.focus();
        },'button');
        quick.append(btn);
      }
      log.append(quick);
    }
    earlier();
    for(const turn of thread.turns)log.append(turn.node);
    thread.follow=true;roll(log);
    if(opened&&thread.job?.pending)thread.job.turn.reply(thread.job.pending.reply||'');
    if(opened&&thread.job?.draft)showDraft(thread.job.snap,thread.job.draft,person);
    else if(opened&&thread.proposal)showPlan(thread.proposal);
  }
  function earlier(){
    $('#agent-earlier')?.remove();
    const t=thread;
    const n=t.turns.length?t.records.indexOf(t.turns[0].record):0;
    if(n<=0)return;
    const button=b('更早消息',null,()=>{
      if(t!==thread)return;
      const before=log.scrollHeight,offset=log.scrollTop;
      const old=t.turns.splice(0);
      for(const r of t.records.slice(Math.max(0,n-12),n))renderPast(t,r);
      const nodes=t.turns.map(v=>v.node);
      t.turns.push(...old);button.remove();log.prepend(...nodes);earlier();
      log.scrollTop=offset+log.scrollHeight-before;
    },'agent-earlier');
    button.id='agent-earlier';log.prepend(button);
  }
  function showPlan(proposal){
    const step=proposal.plan.steps.find(x=>x.body&&x.id===Writer.chapter?.id);
    if(step)showDraft(proposal.snap,{op:step.op,chapterId:step.id,text:step.text,before:step.old,at:step.body.from},person);
  }
  function visibleChange(t){
    if(t===thread&&opened){if(following(t))roll(log);}
    else t.unread=true;
    header();
  }
  function begin(t,message,context,past){
    const record=past||{message,reply:'',provider:cfg.api.url,state:'running',sentAt:Date.now()};
    if(!past)t.records.push(record);
    const node=el('article','agent-turn'),question=el('p','agent-question',message);
    const response=el('div','agent-answer'),text=el('div','agent-prose'),status=el('div','agent-state');
    const result=el('div','agent-result');
    const body=el('div','agent-body'),draft=el('div','agent-preview');
    const trace=el('div','agent-activity');
    body.append(trace,text,draft);
    response.append(Presence.avatar(person),body);
    const meta=el('div','agent-reply-metrics');meta.hidden=true;
    node.append(question,response,result,status,meta);
    const turn={node,question,record,draft,status,result,meta,model:t.model,activity:activity(trace,past?.activity)};
    if(!past)turn.activity.write('context','book',scopeSummary(t.scope,context));
    else if(!past.activity){turn.activity.end();trace.hidden=true;}
    turn.reply=replyView(text,{
      alive:()=>!signal.aborted&&threads.includes(t)&&t.turns.includes(turn),
      follow:()=>following(t)&&t.turns.at(-1)===turn,
      scroll:()=>roll(log),
      cite:url=>{
        if(turn.fileRefs?.has(url))return desk.show(turn.fileRefs.get(url));
        if(/^https:\/\//i.test(url))openSource(url).catch(()=>App.toast('无法打开链接'));
      }
    });
    t.turns.push(turn);
    if(past)return turn;
    while(t.turns.length>18)t.turns.shift().node.remove();
    if(t.records.length===1)t.title=message.replace(/\s+/g,' ').slice(0,30);
    if(thread===t){
      thread.follow=true;
      if(t.turns.length===1){root.classList.remove('agent-empty');log.replaceChildren();}
      log.append(node);earlier();roll(log);
    }
    return turn;
  }
  const busy=()=>saving||threads.some(x=>x.applying);
  function allows(t,actions,manual){
    if(manual)return t.rights.text;
    return actions.every(a=>permits(t,a));
  }
  function setPermissions(t,next){
    if(t!==thread||checkBook())return;
    const revoke=Object.keys(next).some(key=>t.rights[key]&&!next[key]);
    t.rights=next;
    saveChoices(t);
    if(!next.web)t.web=false;
    if(revoke&&t.job)cancel(t);
    if(t.proposal&&!allows(t,t.proposal.actions,t.proposal.manual))discard(t,t.proposal);
    header();
  }
  function rightsDialog(){
    const t=thread;
    editRights(t,next=>setPermissions(t,next));
  }
  function discard(t,proposal){
    if(t.proposal!==proposal||t.applying)return;
    t.proposal=null;proposal.card.remove();
    proposal.turn.status.textContent=proposal.turn.record.info='已放弃';
    persist(t);
    proposal.turn.activity.write('actions','close','已放弃');
    if(thread===t)previewOff();
  }
  function receipts(){
    App.modal('改动记录','<div id="agent-change-list"></div>',N.textButton('返回','agent-back','left'));
    const list=$('#agent-change-list');
    $('.modal [data-action="agent-back"]').onclick=()=>{App.closeModal();toggleSide(true);};
    for(const entry of [...journal].reverse()){
      const card=el('section','agent-receipt');
      const host=el('div','agent-change');
      card.append(el('strong','',entry.title),host);
      changeCapsule(host,entry,index=>{App.closeModal();undo(entry,index);});
      list.append(card);
    }
  }
  function rememberChange(t,proposal){
    const {turn,plan,names}=proposal;
    const entry={plan,names,model:turn.model,thread:t.id,title:turn.node.firstChild.textContent.slice(0,70)};
    journal.push(entry);
    turn.entry=entry;
    turn.capsule=el('div','agent-change');
    turn.result.append(turn.capsule);
    changeCapsule(turn.capsule,entry,i=>undo(entry,i));
    // The journal has its own lifetime, independent of the 18 mounted turns.
    // Drop the oldest detached records first, never a visible undo control.
    if(journal.length>256){
      const visible=new Set(threads.flatMap(x=>x.turns.map(v=>v.entry)));
      journal.splice(journal.findIndex(item=>!visible.has(item)),1);
    }
  }
  function saveFailure(turn){
    if(!turn){App.toast('本机保存失败');return;}
    turn.status.textContent='本机保存失败';
    const retry=b('重试保存','check',async()=>{
      retry.disabled=true;
      try{await App.flush();retry.remove();turn.status.textContent='已保存';}
      catch{retry.disabled=false;}
    },'button');
    turn.result.append(retry);
  }
  function clearConflicts(){
    for(const t of threads)for(const turn of t.turns)if(turn.conflict){
      turn.conflict=false;
      turn.status.textContent='';
    }
  }
  async function undo(entry,index){
    if(signal.aborted||checkBook()||!journal.includes(entry))return;
    if(busy()){App.toast('操作正在进行，请稍后重试');return;}
    const t=threads.find(x=>x.id===entry.thread);
    const turn=t?.turns.find(v=>v.entry===entry);
    const {plan}=entry;
    saving=true;
    try{
      const before=plan.remaining();
      const changes=index==null?before:[index];
      if(t===thread)previewOff();
      const saved=plan.apply(person,true,index);
      clearConflicts();
      if(t?.edits)t.edits=Math.max(0,t.edits-changes.length);
      const left=plan.remaining();
      if(!left.length)journal.splice(journal.indexOf(entry),1);
      if(turn){
        if(left.length)changeCapsule(turn.capsule,entry,i=>undo(entry,i));
        else turn.capsule.remove();
        turn.status.textContent='保存中';
      }
      if(turn)turn.record.outcome='[Undone] '+changes.map(i=>entry.names[i]).join(' / ');
      await saved;
      record(entry.model,{undo:changes.length});
      const message=left.length?'已撤回此项':'已撤回';
      if(turn){
        turn.status.textContent=turn.record.info=message;
        persist(t);turn.activity.write('actions','undo',message);
      }
      if(!turn||t!==thread||!turn.node.isConnected)App.toast(message);
    }catch(e){
      if(e.message==='agent.storage')saveFailure(turn);
      else{
        if(turn)turn.conflict=e.message==='agent.conflict';
        const message=e.message==='agent.conflict'?'内容已更改，无法安全撤回':describe(e);
        if(turn)turn.status.textContent=message;
        App.toast(message);
      }
    }finally{
      saving=false;
      if(t?.proposal&&t===thread&&opened)showPlan(t.proposal);
      header();
    }
  }
  async function apply(t,proposal){
    if(t.applying||t.proposal!==proposal||checkBook())return;
    if(busy()){App.toast('操作正在进行，请稍后重试');return;}
    const {plan,turn}=proposal;
    if(!allows(t,proposal.actions,proposal.manual)){discard(t,proposal);return;}
    t.applying=true;
    try{
      if(thread===t)previewOff();
      const saved=plan.apply(person);
      clearConflicts();
      proposal.snap=null;
      t.proposal=null;
      proposal.card.remove();
      turn.status.textContent='保存中';
      if(plan.steps.length){
        rememberChange(t,proposal);
        if(t!==thread||!opened)t.edits=(t.edits||0)+plan.steps.length;
      }
      if(plan.steps.length)turn.record.outcome='[Applied] '+plan.steps.map(s=>s.op+' '+s.text.slice(0,400)).join(' / ');
      await saved;
      if(plan.steps.length){
        const body=plan.steps.filter(s=>s.body||s.op==='chapter');
        record(turn.model,{changes:plan.steps.length,...changeCounts(body)});
      }
      turn.status.textContent=plan.steps.length?'':'已打开';
      turn.record.info=plan.steps.length?'已应用':'已打开';
      if(plan.steps.length)turn.activity.write('actions','check','已应用 '+countLabel(plan.steps.length,'项改动','change'));
      if(plan.navigation)turn.activity.write('navigation','check','已打开'+' · '+locationName(plan.navigation));
    }catch(e){
      if(e.message==='agent.storage')saveFailure(turn);
      else{
        turn.status.textContent=describe(e);
        if(t.proposal===proposal&&e.message!=='agent.busy')proposal.accept.disabled=true;
      }
    }finally{
      t.applying=false;
      turn.activity.end();
      turn.record.activity=turn.activity.snapshot();persist(t,true);
      visibleChange(t);
    }
  }
  function offer(t,turn,snap,actions,auto,manual=false,prepared){
    if(!allows(t,actions,manual))throw Error('agent.permission');
    const proposed=prepared||plan(snap,actions);
    if(App.ui.chapter!==snap.chapter?.id||busy()||App.busy||$('.modal'))auto=false;
    if(proposed.steps.some(s=>s.kind==='chapters'&&s.id!==snap.chapter?.id&&s.body&&!snap.exposed.has('chapters/'+s.id)))auto=false;
    const names=proposed.steps.map(step=>{
      const target=step.label||(step.kind==='chapters'&&step.id===snap.chapter?.id?snap.title||'未命名':'');
      return labels[step.op]+(target&&labels[step.op]!==target?' · '+target:'');
    });
    turn.record.changes=proposed.steps.map((step,i)=>({label:names[i],text:step.text,old:step.old}));
    turn.record.info='未应用改动';
    const card=el('div','agent-diff');
    for(const [i,step] of proposed.steps.entries())card.append(diffRow(step,names[i]));
    if(proposed.navigation)card.append(el('strong',null,locationName(proposed.navigation)));
    const foot=el('footer'),proposal=t.proposal={plan:proposed,actions,manual,card,snap,turn,names};
    proposal.accept=b('应用','check',()=>apply(t,proposal),'button primary');
    if(proposed.steps.length)foot.append(counter(proposed.steps));
    foot.append(b('放弃',null,()=>discard(t,proposal),'button'),proposal.accept);
    card.append(foot);turn.result.append(card);
    turn.status.textContent='';
    if(names.length)turn.activity.write('actions','pen','已生成 '+countLabel(names.length,'项改动','change')+' · '+[...new Set(proposed.steps.map(step=>labels[step.op]))].join('、'));
    if(proposed.navigation)turn.activity.write('navigation','cursor','切换页面'+' · '+locationName(proposed.navigation));
    if(auto)apply(t,proposal);
    else if(t===thread&&opened){
      showPlan(proposal);
      if(following(t))roll(log);
    }
  }
  function settle(t,job,state='done'){
    if(!job||t.job!==job)return;
    // Invalidate the job before invoking cancellation callbacks. Neither a
    // pending worker message nor a late native completion can now apply edits.
    t.job=null;
    job.controller.abort();
    job.worker.onmessage=job.worker.onerror=null;job.worker.terminate();
    cancelAnimationFrame(job.paint);
    if(state!=='done'&&job.pending?.reply)job.turn.reply(job.pending.reply,[]);
    if(state!=='done'){
      const redirected=state==='steered';
      job.turn.draft.textContent='';
      if(redirected)job.turn.status.textContent='已变向';
      job.turn.activity.write('model',redirected?'turn':'stop',redirected?'已变向':state==='cancelled'?'已停止':'请求中断');
      if(job.draft)job.turn.activity.write('actions','close','未应用改动');
    }
    if(!t.applying)job.turn.activity.end();
    const data=completion(job,state);
    const item=job.turn.record;
    item.state=state;
    if(state!=='failed')delete item.retryFiles;
    if(state!=='done'&&job.pending?.reply)item.reply=job.pending.reply;
    if(state==='done')item.data=data;
    copyReply(job.turn);
    item.activity=job.turn.activity.snapshot();
    job.pending=job.draft=job.snap=job.context=job.prepared=null;
    // A replacement turn is appended synchronously and saved with this one.
    if(state!=='steered')persist(t,true);
    if(state==='done'){job.turn.data=data;metrics(job.turn);}
    if(thread===t)previewOff();
    if(state!=='steered')visibleChange(t);
  }
  function cancel(t,silent=false){
    const job=t.job;if(!job)return;
    settle(t,job,'cancelled');
    if(!silent)job.turn.status.textContent='已停止';
  }
  function failed(t,job,reason){
    if(t.job!==job)return;
    const {turn}=job;
    turn.status.textContent=job.attachments.length&&/^agent\.http\.(400|413|415|422)$/.test(reason?.message||reason)?
      '接口未接受附件，请检查模型和文件大小':describe(reason);
    turn.record.info=turn.status.textContent;
    settle(t,job,'failed');
    retryButton(t,turn,job.attachments);
  }
  function retryButton(t,turn,files){
    const again=b('重试',null,()=>{
      if(t===thread&&!t.job&&!t.applying&&!t.proposal&&turn.record.provider===cfg.api.url){
        if(submit(turn.record.message,files))again.remove();
      }
    },'button');
    turn.result.append(again);
  }
  function progress(t,job,data){
    job.pending=data;
    if(job.paint)return;
    job.paint=requestAnimationFrame(()=>{
      job.paint=0;
      if(t.job!==job||checkBook())return;
      const {reply,draft}=job.pending;
      const follow=following(t);
      if(t===thread&&opened)job.turn.reply(reply||'');
      job.turn.draft.textContent=draft&&(!reply||innerWidth<760)?draft.text:'';
      if(reply&&!job.writing){
        job.writing=true;
        job.turn.activity.write('answer','pen','正在生成回复',true);
      }
      if(draft)job.turn.activity.write('actions','pen','正在编辑'+' · '+labels[draft.op],true);
      if(draft){
        job.draft=draft;
        if(t===thread&&opened)showDraft(job.snap,draft,person);
      }
      if(follow)roll(log);
    });
  }
  async function execute(t,job,msg){
    if(t.job!==job||checkBook())return;
    const {worker,controller,turn,snap}=job;
    try{
      job.touch();
      if(msg.type==='recovery'){
        // Reissued requests may return a different proposal. Always review
        // recovered changes, even in automatic mode.
        if(msg.reason!=='finish')job.requireReview=true;
        job.called=false;
        cancelAnimationFrame(job.paint);job.paint=0;
        job.draft=null;
        if(job.pending)job.pending.draft=null;
        turn.draft.textContent='';
        if(t===thread)previewOff();
        const label=msg.reason==='repair'?'正在校正操作格式':msg.reason==='finish'?'正在整理检索结果':
          msg.reason==='stream'?'回复中断，正在重试':'连接中断，正在重试';
        turn.activity.write('model'+job.calls,'clock',label);
        if(following(t))roll(log);
        return;
      }
      if(msg.type==='usage'){job.usage=msg.usage;job.lastUsage=msg.last;return;}
      if((msg.type==='progress'||msg.type==='activity'||msg.type==='result')&&job.called){
        turn.activity.write('model'+job.calls,'clock','已请求模型');
        job.called=false;
      }
      if(msg.type==='activity'){
        const key=msg.kind+'/'+msg.id;
        if(msg.kind==='commentary')turn.activity.write(key,null,msg.text,!msg.done);
        if(msg.kind==='search')turn.activity.write(key,'globe',msg.done?'已检索网络':'联网检索中',!msg.done);
        if(following(t))roll(log);
        return;
      }
      if(msg.type==='progress'){
        if(msg.append)msg.reply=(job.pending?.reply||'')+msg.reply;
        if(msg.draftAppend&&msg.draft)msg.draft.text=(job.pending?.draft?.text||'')+msg.draft.text;
        if(msg.draft&&!permits(t,msg.draft))msg.draft=null;
        if(msg.reply||msg.draft?.text){
          const now=performance.now();job.first??=now;job.lastFirst??=now;
        }
        progress(t,job,msg);return;
      }
      if(msg.type==='error')throw Error(msg.code,msg.detail?{cause:msg.detail}:undefined);
      if(msg.type==='request'){
        const {kind,body}=msg;
        let value;
        if(kind==='validate'){
          checkAccess(job.policy,body);
          checkAccess(t,body);
          job.prepared=plan(snap,body);
          value=true;
        }else if(kind==='history'){
          turn.activity.write('history'+job.calls,'history','正在查找历史消息',true);
          value=await recall(t,job,body);
          if(t.job!==job||checkBook())return;
          job.requireReview=true;
          turn.activity.write('history'+job.calls,'history','历史消息'+' · '+countLabel(value.length,'条结果','result'));
          if(following(t))roll(log);
        }else if(kind==='files'){
          if(!t.rights.files||!job.policy.rights.files)throw Error('agent.permission');
          turn.activity.write('files'+job.calls,'folder','正在查找会话文件',true);
          const cross=t.rights.bookFiles&&job.policy.rights.bookFiles;
          const rows=await job.drive.find(cross?'':t.id,body.query,controller.signal);
          if(t.job!==job||!t.rights.files||checkBook())return;
          for(const row of rows){job.refs.set(row.id,fileRecord(row));job.found.add(row.id);}
          turn.activity.write('files'+job.calls,'folder','会话文件'+' · '+countLabel(rows.length,'条结果','result'));
          value=rows.map(row=>({name:row.name,ref:fileUrl(row),size:row.size,excerpt:row.excerpt}));
        }else if(kind==='read'){
          if(!t.rights.find||!job.policy.rights.find||!['book','near'].includes(job.policy.scope))throw Error('agent.permission');
          value=readBook(snap,body);
          turn.activity.write('read'+job.calls,'book','已查看'+' · '+value.map(x=>x.title||'未命名').join('、'));
        }else if(kind==='lookup'){
          if(!permits(t,{op:'find'}))throw Error('agent.permission');
          value=lookup(snap,body.query);
          turn.activity.write('lookup'+job.calls,'search','检索作品'+' · '+countLabel(value.length,'条结果','result'));
        }else{
          const service=kind==='search'?cfg.search:cfg.api;
          if(kind!=='search'){job.calls++;job.lastStarted=performance.now();job.lastFirst=null;job.lastUsage=null;}
          if(!service||service.kind!==kind||kind==='search'&&!job.web)throw Error('agent.config');
          if(kind==='search')turn.activity.write('external','globe','联网检索中',true);
          else {
            job.called=true;job.writing=false;
            turn.activity.write('model'+job.calls,'clock','正在请求模型',true);
          }
          if(following(t))roll(log);
          value=await request(service,body,controller.signal,kind==='search'?null:chunk=>{
            if(t.job===job){job.touch();worker.postMessage({type:'delta',value:chunk});}
          });
        }
        if(t.job===job){
          if(kind==='search')turn.activity.write('external','globe','已检索网络');
          worker.postMessage({type:'complete',value});
        }
        return;
      }
      if(msg.type!=='result')throw Error('agent.invalid');
      const {reply,sources,actions}=msg;
      checkAccess(job.policy,actions);
      checkAccess(t,actions);
      turn.activity.write('answer','check',reply?'已收到回复':'已收到操作');
      if(sources.length)turn.activity.write('sources','link',countLabel(sources.length,'个来源','source'));
      const follow=following(t);
      turn.draft.textContent='';
      const refs=[...job.refs.values()].filter(row=>row&&(job.found.has(row.id)||reply.includes(fileUrl(row))));
      Object.assign(turn.record,{reply,sources,refs});
      const citations=references(turn,refs);
      turn.reply(reply,[...sources,...citations]);
      turn.status.textContent='';
      sourcesFor(turn,sources);
      if(actions.length&&job.mode!=='ask'){
        offer(t,turn,snap,actions,t.mode==='auto'&&job.mode==='auto'&&!job.web&&!job.refs.size&&!job.requireReview,false,job.prepared);
      }else if(reply&&!msg.refused){
        turn.record.insertable=true;
        insertion(t,turn,reply);
      }
      if(reply)turn.result.append(desk.download(t,turn,reply,persist));
      settle(t,job);
      if(t===thread&&opened&&t.proposal)showPlan(t.proposal);
      if(follow)roll(log);
      scheduleQuota();
    }catch(e){
      if(t.job!==job)return;
      const code=String(e?.message||e);
      // Only requests that have not applied any change can be reissued.
      if(msg.type==='request'&&['chat','responses','search','read','validate'].includes(msg.kind)&&
         /^agent\.(?:[a-z]+|http\.\d{3})$/.test(code)){
        worker.postMessage({type:'failed',code,detail:typeof e.cause==='string'?e.cause:undefined});
      }else failed(t,job,e);
    }
  }
  async function recall(t,job,query){
    const provider=job.provider;
    if(!query.across)return searchMessages(t.records,provider,query,job.before);
    if(!t.rights.bookHistory||!job.policy.rights.bookHistory)throw Error('agent.permission');
    // Prefer active records, including an in-flight send that has not yet
    // reached disk. The saved index can contain draft titles, never return it.
    const current=archive,rows=[];
    const tabs=new Set([...threads.map(x=>x.id),...[...current.catalogue.keys()].reverse()]);
    for(const id of tabs){
      if(t.job!==job||current!==archive||job.controller.signal.aborted)throw Error('agent.cancelled');
      if(id===t.id)continue;
      const open=threads.find(x=>x.id===id);
      if(open?.deleted)continue;
      const data=open||await current.get(id);
      if(t.job!==job||current!==archive||!t.rights.bookHistory)throw Error('agent.cancelled');
      if(data.deleted||(!open&&!current.catalogue.has(id)))continue;
      rows.push(...searchMessages(data.records,provider,query,data.records.length,6-rows.length));
      if(rows.length>=6)break;
    }
    return rows;
  }
  function submit(retry,retryFiles){
    if(checkBook()||thread.applying||thread.deleted)return;
    const t=thread,prior=t.job;
    if(retry&&prior)return;
    if(!retry&&t.files.some(x=>!x.row)){App.toast('正在保存附件');return;}
    const added=retryFiles||t.files.map(x=>x.row);
    const message=retry||input.value.trim()||(added.length?'请分析附件':'');
    if(!message)return;
    if(t.records.length&&new Blob([JSON.stringify(t.records)]).size>3000000){App.toast('对话已满，请先新建对话');return;}
    if(t.proposal){App.toast('请先处理待确认改动');roll(log);return;}
    if(!prior&&active()>=maxRunning){App.toast('最多同时运行四个对话');return;}
    const attachments=prior?[...new Map([...prior.attachments,...added].map(row=>[row.id,row])).values()]:added;
    if(attachments.length>6){App.toast('每条消息最多六个文件');return;}
    const before=t.records.length,origin=prior?.origin??before;
    const policy=steeringPolicy(t,prior,!!retry);
    let context,snap,worker;
    try{
      // Keep the exact chapter, cursor and selection from the active task.
      // The planner still checks for edits against that original snapshot.
      ({snap,context}=prior||captureContext(policy.scope,message));
      if(prior)includeNamed(snap,context,message);
      worker=new Worker('assets/agent-worker.js');
    }catch(e){App.toast(describe(e));return;}
    if(prior)settle(t,prior,'steered');
    const turn=begin(t,message,context);
    turn.record.files=added;
    if(prior&&attachments.length!==added.length)turn.record.retryFiles=attachments;
    if(added.length)desk.pills(turn.question,added);
    if(prior){
      turn.activity.write('steer','turn','已接收补充要求');
    }
    if(!retry){t.files=[];desk.draw();t.draft=input.value='';resizeInput();}
    const job=t.job={policy,thread:t,drive,attachments,found:new Set(),refs:new Map(attachments.map(row=>[row.id,row])),
      controller:new AbortController(),turn,worker,message,snap,context,mode:policy.mode,web:t.web&&policy.rights.web,
      before,origin,provider:cfg.api.url,requireReview:!!(prior&&(prior.web||prior.refs.size||prior.requireReview)),
      started:performance.now(),calls:0,model:t.model,effort:t.effort,fast:t.fast};
    job.touch=watchRun(job.controller.signal,e=>failed(t,job,e));
    worker.onmessage=({data})=>execute(t,job,data);
    worker.onerror=e=>{e.preventDefault();failed(t,job,Error('agent.invalid'));};
    // The just-displayed message is already a local record, even if preparing
    // attachments or opening the network connection later fails.
    persist(t,true);
    const payload={message,context,preflight:true,allowedOps:allowedOps(policy),scope:policy.scope,mode:policy.mode,
      history:recentMessages(t.records,job.provider,before,prior?origin:-1),
      historyCount:before,crossHistory:!!policy.rights.bookHistory,steering:!!prior,name:cfg.name,
      readBook:!!policy.rights.find&&['near','book'].includes(policy.scope),
      web:job.web,external:!!cfg.search,effort:t.effort,model:t.model,fast:t.fast,fileAccess:policy.rights.files,
      protocol:cfg.api.kind,persona:cfg.persona,style:cfg.style,stream:cfg.stream,locale:Locale.en?'en':'zh-CN'};
    (async()=>{
      if(attachments.length)payload.attachments=await desk.prepare(job);
      if(t.job!==job||checkBook())return;
      worker.postMessage({type:'start',input:payload});
    })().catch(e=>failed(t,job,e));
    header();return true;
  }
  root.addEventListener('transitionend',e=>{
    if(e.target===root&&['height','width','padding-left'].includes(e.propertyName)&&following(thread))roll(log);
  },{signal});
  window.addEventListener('resize',()=>{
    layoutSide();if(following(thread))roll(log);
  },{signal});
  function open(){
    checkBook();opened=true;
    root.hidden=false;launch.hidden=true;launch.setAttribute('aria-expanded','true');
    draw();resizeInput();layoutSide();UI.openSurface(root);resetUnread(thread);header();
    clearInterval(poll);poll=setInterval(()=>{if(!document.hidden)updateQuota();},90000);
    updateQuota();
    if(!window.QuinternionAndroid)input.focus({preventScroll:true});
  }
  function hide(){
    if(!opened)return;
    flush();opened=false;Controls.close();previewOff();clearInterval(poll);launch.hidden=false;bubble.render();
    launch.setAttribute('aria-expanded','false');launch.focus({preventScroll:true});
    floating.end();
    UI.closeSurface(root,()=>{if(!opened)root.hidden=true;});
  }
  function back(){
    if(!opened||$('.modal')||Controls.open)return false;
    if(sideOpen&&!root.classList.contains('agent-wide-tabs'))toggleSide(false);else hide();return true;
  }
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&opened&&!e.isComposing&&!Controls.open&&!UI.menuOpen&&!$('.modal')&&
       (root.contains(document.activeElement)||document.activeElement===document.body)){
      e.preventDefault();e.stopImmediatePropagation();back();
    }
  },{capture:true,signal});
  const fitSide=new ResizeObserver(()=>{
    if(!root.hidden&&sideOpen&&root.classList.contains('agent-sized'))layoutSide();
  });
  fitSide.observe(root,{box:'border-box'});
  signal.addEventListener('abort',()=>fitSide.disconnect(),{once:true});
  startChats();
  return {open,back,checkBook,flush,get visible(){return opened;},get busy(){return active()>0||busy();},
    get hasWork(){return threads.some(t=>t.job||t.turns.length||t.draft.trim());},
    update(next,actor){
      if(cfg.model!==next.model)thread.model=next.model;
      display={...displayDefaults,...next.display};
      savedModels=modelsFor(next);
      for(const t of threads){
        if(!savedModels.some(row=>row.id===t.model))t.model=next.model;
        if(!display.fast)t.fast=false;
      }
      cfg=next;person=actor;saveChoices(thread);Presence.updateAgent(actor);
      choices();
      for(const t of threads)for(const turn of t.turns)metrics(turn);
      updateQuota();
      title.firstElementChild.textContent=cfg.name;
      launch.replaceChildren(Presence.avatar(person));
      badge.replaceChildren(Presence.avatar(person));
      for(const t of threads)for(const {node} of t.turns)node.querySelector('.agent-answer>.face')?.replaceWith(Presence.avatar(person));
      header();draw();
    },
    destroy(){
    events.abort();UI.stopSurface(root);for(const t of threads){
      cancel(t,true);for(const item of t.files)item.cancel?.abort();
    }
    flush();
    previewOff();clearInterval(poll);clearTimeout(afterTurn);
    root.remove();launch.remove();
  }};
}
