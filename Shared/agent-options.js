import {report,resetStats} from './agent-stats.js';
import {request} from './agent-transport.js';

export const terra='codex/gpt-6.1-terra';
const maximum=48;
export const displayDefaults={avatar:true,handle:true,topic:true,quota:true,effort:true,fast:true,
  modelName:true,replyModel:false,tokens:false,time:false,speed:true,first:false,input:false,output:false,cache:false,reasoning:false,context:true};
const displays=[
  ['avatar','回复头像'],['handle','助手 ID'],['topic','对话标题'],['modelName','模型别名'],
  ['quota','剩余额度'],['effort','推理等级'],['fast','快速模式'],
  ['replyModel','回复模型'],['context','上下文用量'],['speed','输出速度 TPS'],['time','回复耗时'],['first','首字耗时'],
  ['input','输入 Token'],['output','输出 Token'],['cache','缓存命中'],['reasoning','推理 Token'],['tokens','总 Token']
];
const text=(tag,cls,value)=>{
  const el=document.createElement(tag);
  el.className=cls;if(value!=null)el.textContent=value;return el;
};
const button=(label,icon,fn)=>{
  const b=text('button',icon?'icon-button':'button');
  b.type='button';b.title=label;b.setAttribute('aria-label',label);
  if(icon)b.innerHTML=N.icon(icon);else b.textContent=label;
  b.onclick=fn;return b;
};
const fmt=value=>Number.isFinite(value)?value.toLocaleString():'—';
export const seconds=ms=>ms>0?(ms<1000?Math.round(ms)+' ms':(ms/1000).toFixed(1)+' s'):'—';
export const speed=(tokens,ms)=>ms>0&&tokens>0?(tokens*1000/ms).toFixed(1)+' TPS':'—';

export function contextLimit(row){
  const n=Number(row?.limit??row?.context_window??row?.context_length??row?.max_context_length);
  return Number.isSafeInteger(n)&&n>0&&n<=1000000000?n:0;
}
export function modelsFor(cfg){
  const active=cfg.model||terra;
  const source=Array.isArray(cfg.models)?cfg.models:
    (active.startsWith('codex/')?[{id:active},{id:terra},{id:'codex/gpt-6.2-astra'},{id:'codex/gpt-6.2-sol'}]:[{id:active}]);
  const seen=new Set(),items=[];
  for(const row of source){
    const id=typeof row?.id==='string'?row.id.trim():'';
    if(!id||id.length>150||seen.has(id))continue;
    items.push({id,alias:typeof row.alias==='string'?row.alias.trim().slice(0,40):'',limit:contextLimit(row)});
    seen.add(id);if(items.length===maximum)break;
  }
  if(!seen.has(active))items.unshift({id:active,alias:''});
  return items.slice(0,maximum);
}
export function modelLabel(id,cfg){
  const alias=cfg.models?.find(x=>x.id===id)?.alias;
  return cfg.display?.modelName===false?id:alias||id.replace(/^codex\//,'');
}
export function displaySettings(form,initial){
  const flags={...displayDefaults,...initial};
  const host=form.querySelector('#agent-display');
  for(const [key,label] of displays){
    const row=text('label','agent-flag'),input=document.createElement('input');
    input.type='checkbox';input.checked=flags[key];input.dataset.show=key;
    input.onchange=()=>{flags[key]=input.checked;};
    row.append(text('span','',label),input);host.append(row);
  }
  return flags;
}

// The editor keeps a private list until the outer settings form is saved.
// A row object retains its identity across renames and moves.
export function modelSettings(form,cfg,provider,describe){
  const find=s=>form.querySelector(s);
  const host=find('#agent-models'),choice=find('[name=model]'),list=find('#agent-model-list');
  const rows=modelsFor(cfg);
  let chosen=rows.find(r=>r.id===cfg.model)||rows[0],editing=null;
  const edit=find('#agent-model-edit'),id=find('#agent-edit-id'),alias=find('#agent-edit-alias'),capacity=find('#agent-edit-limit');
  const message=find('#agent-model-message');
  const notice=value=>{message.textContent=value;};
  function showEdit(row){
    editing=row;notice('');
    id.value=row.id;alias.value=row.alias;capacity.value=row.limit||'';
    UI.resizeHeight(form,()=>{edit.hidden=false;find('#agent-model-browser').hidden=true;});
    id.focus({preventScroll:true});
  }
  function endEdit(){
    editing=null;notice('');edit.hidden=true;find('#agent-model-browser').hidden=false;
  }
  function commit(){
    if(!editing)return true;
    const value=id.value.trim();
    if(!value||/\s/.test(value)||value.length>150){notice('请填写有效的模型 ID');id.focus();return false;}
    if(rows.some(x=>x!==editing&&x.id===value)){notice('模型已存在');id.focus();return false;}
    const limit=contextLimit({limit:capacity.value});
    if(capacity.validity.badInput||(capacity.value&&!limit)){notice('上下文上限无效');capacity.focus();return false;}
    if(!rows.includes(editing))rows.push(editing);
    editing.limit=limit;
    editing.id=value;editing.alias=alias.value.trim().slice(0,40);
    if(find('#agent-default-model').checked)chosen=editing;
    endEdit();draw();return true;
  }
  function draw(){
    list.replaceChildren();choice.replaceChildren();
    for(const [i,r] of rows.entries()){
      choice.add(new Option(r.alias||r.id,r.id,false,r===chosen));
      const row=text('div','agent-model-row');
      const pick=button('设为默认','check',()=>{chosen=r;draw();});
      pick.dataset.default=r.id;pick.setAttribute('aria-pressed',String(chosen===r));
      const name=button(r.alias||r.id,null,()=>openEditor(r));
      name.className='agent-model-label';name.title=r.id;
      if(r.alias)name.append(text('span','agent-model-id',r.id));
      const actions=text('div','agent-model-actions');
      const move=step=>{
        const next=i+step;
        if(next<0||next>=rows.length)return;
        rows.splice(i,1);rows.splice(next,0,r);draw();
        list.children[next]?.querySelector('.agent-model-label')?.focus();
      };
      const up=button('上移','down',()=>move(-1)),down=button('下移','down',()=>move(1));
      up.classList.add('agent-up');up.disabled=!i;down.disabled=i===rows.length-1;
      const pen=button('编辑','pen',()=>openEditor(r));
      const del=button('移除','trash',()=>{
        if(rows.length<2)return;
        rows.splice(i,1);if(chosen===r)chosen=rows[0];draw();
      });
      del.disabled=rows.length===1;
      actions.append(up,down,pen,del);row.append(pick,name,actions);list.append(row);
    }
    choice.value=chosen.id;Controls.sync(choice);
    find('#agent-model-add').disabled=rows.length>=maximum;
  }
  function openEditor(row){
    find('#agent-default-model').checked=chosen===row;
    find('#agent-default-model').disabled=chosen===row;
    showEdit(row);
  }
  choice.onchange=()=>{chosen=rows.find(r=>r.id===choice.value)||rows[0];draw();};
  find('#agent-model-add').onclick=()=>openEditor({id:'',alias:''});
  find('#agent-model-keep').onclick=()=>UI.resizeHeight(form,endEdit);
  find('#agent-model-commit').onclick=()=>UI.resizeHeight(form,commit);
  edit.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){e.preventDefault();commit();}
  };
  const sync=find('#agent-model-fetch');
  const controller=new AbortController();
  sync.onclick=async()=>{
    if(sync.disabled)return;
    sync.disabled=true;notice('加载中');
    try{
      const service=await provider();
      if(!UI.live(host))return;
      const result=JSON.parse(await request(service,{},controller.signal,null,'models'));
      if(!UI.live(host)||!Array.isArray(result.data))throw Error('agent.invalid');
      const before=rows.length;
      let filled=0;
      for(const item of result.data){
        const key=typeof item?.id==='string'?item.id.trim():'';
        if(!key||key.length>150||/\s/.test(key))continue;
        const prior=rows.find(r=>r.id===key),limit=contextLimit({context_window:item.context_window,context_length:item.context_length,max_context_length:item.max_context_length});
        if(!prior&&rows.length<maximum)rows.push({id:key,alias:'',limit});
        else if(prior&&!prior.limit&&limit){prior.limit=limit;filled++;}
      }
      draw();notice(before===rows.length?(filled?'已更新上下文上限':'没有新模型'):'已添加 '+(rows.length-before));
    }catch(e){if(UI.live(host))notice(describe(e));}
    finally{sync.disabled=false;}
  };
  const watcher=new MutationObserver(()=>{
    if(!form.isConnected){watcher.disconnect();controller.abort();}
  });
  watcher.observe(document.getElementById('modal-root'),{childList:true,subtree:true});
  draw();
  return {commit,rows,preset(){
    if(!rows.some(r=>r.id===terra)){
      if(rows.length>=maximum){notice('模型列表已满');return false;}
      rows.unshift({id:terra,alias:''});
    }
    chosen=rows.find(r=>r.id===terra);draw();return true;
  }};
}

export function statsSettings(form,cfg){
  const host=form.querySelector('#agent-stats');
  const model=host.querySelector('#agent-stats-model'),period=host.querySelector('#agent-stats-period');
  const rows=host.querySelector('.agent-stat-grid'),reset=host.querySelector('#agent-stats-clear');
  let confirming=false;
  function refresh(){
    if(host.hidden)return;
    const selected=model.value;
    const {models}=report(period.value);
    const ids=models.slice().sort();
    if(model.length!==ids.length+1||ids.some((id,i)=>model.options[i+1].value!==id)){
      model.replaceChildren(new Option('全部模型',''));
      for(const id of ids)model.add(new Option(modelLabel(id,cfg),id));
      model.value=ids.includes(selected)?selected:'';Controls.sync(model);
    }
    const {row}=report(period.value,model.value),usage=row.usage||{};
    rows.replaceChildren();
    const metric=(label,value)=>{
      const item=text('div','agent-stat');
      item.append(text('dt','',label),text('dd','',value));rows.append(item);
    };
    metric('发送消息',fmt(row.sent||0));metric('模型请求',fmt(row.calls||0));
    metric('完成',fmt(row.done||0));metric('联网',fmt(row.web||0));
    metric('失败',fmt(row.failed||0));metric('已停止',fmt(row.cancelled||0));metric('即时变向',fmt(row.steered||0));
    const limit=cfg.models.find(m=>m.id===row.lastModel)?.limit;
    metric('最近上下文',fmt(row.context));
    metric('上下文上限',limit?fmt(limit):'—');
    metric('总 Token',fmt(usage.total));metric('推理 Token',fmt(usage.reasoning));
    metric('输入 Token',fmt(usage.input));metric('输出 Token',fmt(usage.output));
    metric('缓存命中',fmt(usage.cache));metric('输出速度',speed(row.rateTokens,row.rateMs));
    metric('平均首字',seconds(row.first/row.samples));metric('平均耗时',seconds(row.duration/row.done));
    metric('应用改动',fmt(row.changes||0));metric('撤回改动',fmt(row.undo||0));
    metric('正文新增',fmt(row.added||0));metric('正文移除',fmt(row.removed||0));
  }
  period.onchange=model.onchange=refresh;
  reset.onclick=()=>{
    if(!confirming){reset.textContent='确认清空全部统计';confirming=true;return;}
    resetStats();reset.textContent='清空统计';confirming=false;refresh();
  };
  host.addEventListener('agent-update',refresh);
  return ()=>{confirming=false;reset.textContent='清空统计';refresh();};
}
