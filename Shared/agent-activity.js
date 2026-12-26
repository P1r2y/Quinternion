// A compact public record of the work. Only explicit commentary, observable
// calls and validated edits enter this view. It is never sent as chat history.
const make=(tag,cls,text)=>{
  const el=document.createElement(tag);el.className=cls;
  if(text)el.textContent=text;
  return el;
};
export const countLabel=(n,cn,en)=>n+' '+(Locale.en?en+(n===1?'':'s'):cn);
function elapsed(ms){
  if(ms<1000)return Math.max(1,Math.round(ms))+' ms';
  const seconds=Math.floor(ms/1000),mins=Math.floor(seconds/60);
  if(Locale.en)return (mins?mins+'m ':'')+seconds%60+'s';
  return (mins?mins+' 分钟 ':'')+(seconds%60)+' 秒';
}
export function disclosure(button,body,expanded){
  button.type='button';
  body.id='agent-fold-'+N.uid();
  button.setAttribute('aria-controls',body.id);
  function set(value){
    button.setAttribute('aria-expanded',String(value));
    body.classList.toggle('folded',!value);body.inert=!value;
    body.setAttribute('aria-hidden',String(!value));
  }
  set(expanded);
  button.onclick=()=>set(button.getAttribute('aria-expanded')!=='true');
  return set;
}
export function activity(host,past){
  const button=make('button','agent-activity-head'),label=make('span','','处理中');
  button.append(label);button.insertAdjacentHTML('beforeend',N.icon('chevron'));
  const fold=make('div','agent-fold'),list=make('div','agent-trace');
  fold.append(list);host.append(button,fold);
  const expand=disclosure(button,fold,true);
  const rows=new Map(),entries=new Map(),start=performance.now();
  let finished=false;
  const ticker=setInterval(()=>{
    if(host.isConnected&&!host.closest('[hidden]'))label.textContent='处理中'+' · '+elapsed(performance.now()-start);
  },1000);
  function write(key,icon,text,live=false){
    if(!text||finished&&key!=='actions')return;
    let row=rows.get(key);
    if(!row){
      // Keep the newest work visible even when a long task fills the log.
      if(rows.size>=32){
        const oldest=rows.keys().next().value;
        rows.get(oldest).remove();rows.delete(oldest);entries.delete(oldest);
      }
      row=make('div',icon?'agent-operation':'agent-commentary');
      if(icon)row.innerHTML=N.icon(icon);
      row.append(make('span',''));rows.set(key,row);list.append(row);
    }
    entries.set(key,{keyName:key,icon,text});
    const value=row.lastElementChild;
    if(value.textContent!==text)value.textContent=text;
    row.classList.toggle('active',live);
  }
  function end(){
    if(finished)return;
    finished=true;
    clearInterval(ticker);
    for(const row of rows.values()){
      if(row.classList.contains('active')&&row.classList.contains('agent-operation')){
        row.remove();for(const [id,v] of rows)if(v===row)entries.delete(id);
      }
      row.classList.remove('active');
    }
    label.textContent='用时 '+elapsed(performance.now()-start);
    expand(false);
  }
  if(past){
    for(const line of past.rows||[])write(line.keyName,line.icon,line.text);
    end();label.textContent=past.label;
  }
  return {write,end,snapshot:()=>({rows:[...entries.values()],label:label.textContent})};
}
export function scopeSummary(scope,context){
  const words=N.count(context.selected)+N.count(context.left)+N.count(context.right);
  if(scope==='none')return '未附加作品正文';
  const labels={selection:'已选取选区',near:'已选取附近正文',book:'已读取作品目录'};
  return labels[scope]+(words?' · '+words+' 字':'');
}
export function changeCounts(steps){
  let added=0,removed=0;
  for(const s of steps){
    if(s.visual)continue;
    const delta=N.delta(s.old,s.manuscript??s.text);
    added+=delta.added;removed+=delta.removed;
  }
  return {added,removed};
}
export function counter(steps){
  const {added,removed}=changeCounts(steps);
  const host=make('span','agent-count');
  if(added)host.append(make('span','agent-added','+'+added));
  if(removed)host.append(make('span','agent-removed','−'+removed));
  return host;
}
export function diffRow(step,label,undo){
  const row=make('section',''),title=make('div','agent-step-title');
  title.append(make('strong','',label));
  if(undo)title.append(undo);
  row.append(title);
  if(step.old)row.append(make('del','',step.old));
  row.append(make('ins','',step.text));
  return row;
}
// A collapsed change only keeps its compact summary in the DOM. Rebuild
// the original diff on demand, and release it when the drawer closes.
export function changeCapsule(container,entry,undo){
  const {plan,names}=entry,indices=plan.remaining();
  const steps=indices.map(i=>plan.steps[i]);
  const line=make('div','agent-change-bar');
  const toggle=make('button','agent-change-toggle');
  toggle.innerHTML=N.icon('pen');toggle.append(make('span','',countLabel(steps.length,'项改动','change')),counter(steps));
  toggle.insertAdjacentHTML('beforeend',N.icon('chevron'));
  const all=make('button','agent-undo','撤回');all.type='button';
  all.setAttribute('aria-label',steps.length===1?'撤回改动':'撤回整批');all.title=all.getAttribute('aria-label');
  all.onclick=()=>undo();
  line.append(toggle,all);
  const fold=make('div','agent-fold'),body=make('div','agent-change-body');
  fold.append(body);
  const set=disclosure(toggle,fold,false);
  let release;
  toggle.onclick=()=>{
    const open=toggle.getAttribute('aria-expanded')!=='true';
    clearTimeout(release);
    if(open&&!body.childElementCount){
      const diff=make('div','agent-diff');
      for(const i of indices){
        const one=make('button','agent-undo-one','撤回此项');one.type='button';
        one.onclick=()=>undo(i);one.setAttribute('aria-label','撤回此项'+' · '+names[i]);
        diff.append(diffRow(plan.steps[i],names[i],one));
      }
      body.append(diff);
    }
    set(open);
    if(!open)release=setTimeout(()=>body.replaceChildren(),200);
  };
  container.replaceChildren(line,fold);
}
