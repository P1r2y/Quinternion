'use strict';
window.StoryCalendar=(()=>{
  const {esc,name,button,textButton,icon}=N;
  const {StoryIndex,validDate,isHoliday,isCalendar,time,displayDate,recurring,occurs,singleOccurrence,excludeOccurrence}=StoryModel;
  const host=()=>document.querySelector('[data-pane="calendar"] .story-calendar');
  const headings=['日','一','二','三','四','五','六'];
  const modes={month:'月历',axis:'时间轴',detail:'详细'};
  const pageSize=36;
  let selected=N.dayKey(),month=selected.slice(0,7),cache,period='',query='',filter='',page=0;
  let dayPage=0,undatedPage=0,searchTimer;
  const line=()=>App.ui.storyLine||'';
  const mode=()=>Object.hasOwn(modes,App.ui.storyView)?App.ui.storyView:'month';
  const dateKey=d=>String(d.getUTCFullYear()).padStart(4,'0')+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0');
  function parse(value){
    if(!validDate(value))return null;
    const d=new Date(0);
    d.setUTCFullYear(+value.slice(0,4),+value.slice(5,7)-1,+value.slice(8));
    return d;
  }
  function select(value){
    if(!validDate(value))return false;
    if(selected!==value)dayPage=0;
    selected=value;
    month=value.slice(0,7);
    return true;
  }
  function resetList(){
    page=dayPage=undatedPage=0;
    filter=query=period='';
    clearTimeout(searchTimer);
  }
  function index(){
    const rows=App.state.story;
    if(!cache||cache.source!==rows||cache.size!==rows.length){
      clearViews();
      cache=new StoryIndex(rows);
    }
    if(!cache.calendars.has(line())){App.ui.storyLine='';resetList();}
    return cache;
  }
  const monthCache=new Map();
  let lastList;
  function invalidate(){cache=null;clearViews();}
  function clearViews(){monthCache.clear();lastList=null;}
  const active=()=>index().get(line());
  function titleOf(id){
    const idx=index();
    return id?name(idx.get(id).definition):idx.primary?.title||'主线';
  }
  function lineOptions(current){
    const ids=index().calendars;
    return Array.from(ids.size>60?[current]:ids.keys(),id=>'<option value="'+esc(id)+'"'+(id===current?' selected':'')+'>'+esc(titleOf(id))+'</option>').join('');
  }
  function bindNames(field){
    if(index().calendars.size>60)Controls.choices(field,()=>Array.from(index().calendars.keys(),id=>[id,titleOf(id)]));
  }
  function redraw(){
    App.remember();
    App.renderPane('calendar');
  }
  function switchLine(value){
    App.ui.storyLine=value;
    resetList();
    redraw();
  }
  function lineDialog(create){
    const current=line(),definition=create?null:(current?index().byId.get(current):index().primary);
    const heading=create?'新建时间线':'管理时间线';
    const input='<input id="story-line-name" class="modal-title-input" aria-label="时间线名称" placeholder="时间线名称" maxlength="64" autocomplete="off" value="'+(create?'':esc(titleOf(current)))+'">';
    App.modal(heading,'<form id="story-line-editor">'+input+'<output role="status"></output></form>',
      (!create&&current?'<button class="button" id="story-drop-line">删除时间线</button>':'')+
      textButton('取消','modal-close')+'<button class="button primary" form="story-line-editor" type="submit">'+(create?'创建':'保存')+'</button>');
    const form=document.getElementById('story-line-editor'),field=form.querySelector('input');
    form.onsubmit=e=>{
      e.preventDefault();
      const title=field.value.trim();
      const fail=reason=>{form.querySelector('output').textContent=reason;field.focus();};
      if(!title)return fail('请输入时间线名称');
      if([...index().calendars.keys()].some(id=>(create||id!==current)&&titleOf(id).trim().toLowerCase()===title.toLowerCase()))return fail('名称已使用');
      let next=current;
      if(definition){
        if(!App.state.story.includes(definition))return fail('条目已移除');
        definition.title=title;
      }else{
        const id=N.uid();
        App.state.story.push({id,type:'timeline',title,...(create?{}:{primary:true})});
        if(create)next=id;
      }
      App.changed('story');
      App.closeModal();
      switchLine(next);
    };
    field.select();
    const remove=document.getElementById('story-drop-line');
    if(remove)remove.onclick=()=>{
      const data=index().get(current);
      const count=data.entries.length+data.undated.length;
      App.modal('删除时间线','<div class="story-scope"><strong>'+esc(titleOf(current))+'</strong>'+
        (count?'<span>'+(count===1?'1 条记录':count+' 条记录')+' → '+esc(titleOf(''))+'</span>':'')+'</div>',
        textButton('取消','modal-close')+'<button class="button primary" id="confirm-story-drop">确认删除</button>');
      document.getElementById('confirm-story-drop').onclick=()=>{
        App.state.story=App.state.story.filter(r=>r.id!==current);
        for(const row of App.state.story)if(row.timeline===current)delete row.timeline;
        App.changed('story');App.closeModal();switchLine('');
      };
    };
  }

  function controls(tabs){
    index();
    const views=Object.entries(modes).map(([key,label])=>'<button data-story-view="'+key+'" aria-pressed="'+(mode()===key)+'" class="'+(mode()===key?'active':'')+'">'+label+'</button>').join('');
    return '<div class="story-bar">'+tabs+'<div class="story-period">'+periodControls()+'</div>'+
      '<div class="story-line-tools"><select id="story-line" aria-label="时间线">'+lineOptions(line())+'</select>'+
      button('新建时间线','story-line-add','plus')+button('管理时间线','story-line-edit','more')+'</div>'+
      '<div class="segmented story-views" role="group" aria-label="日历">'+views+'</div>'+
      '<div class="story-create">'+textButton('事件','story-add','plus','aria-label="添加事件"')+
      textButton('节日','story-holiday','plus','aria-label="添加节日"')+'</div></div>';
  }
  function periodControls(){
    if(mode()==='month')return '<div class="month-control">'+button('上月','story-prev','left',month==='0001-01'?'disabled':'')+'<input id="story-month" type="month" aria-label="月份" min="0001-01" max="9999-12" value="'+month+'">'+button('下月','story-next','chevron',month==='9999-12'?'disabled':'')+'</div>';
    if(active().years.size>60)return '<select id="story-period" aria-label="年份"><option value="'+period+'">'+periodLabel(period)+'</option></select>';
    const years=new Set(active().years);
    years.add(selected.slice(0,4));
    if(period&&period!=='undated')years.add(period);
    if(active().annual.size){
      const year=+selected.slice(0,4);
      for(const delta of [-1,1])if(year+delta>0&&year+delta<=9999)years.add(String(year+delta).padStart(4,'0'));
    }
    const options=years.size>60?[period||'']:['',...[...years].sort(),'undated','choose'];
    return '<select id="story-period" aria-label="年份">'+options.map(y=>'<option value="'+y+'"'+(period===y?' selected':'')+'>'+periodLabel(y)+'</option>').join('')+'</select>';
  }
  function periodLabel(y){
    return !y?'全部年份':y==='undated'?'未定':y==='choose'?'指定年份':y;
  }
  function changePeriod(value){
    if(value==='choose'){
      const picker=document.getElementById('story-period');
      picker.value=period;Controls.sync(picker);
      App.modal('指定年份','<form id="story-year-form"><input class="modal-title-input" type="number" inputmode="numeric" min="1" max="9999" required aria-label="年份" value="'+(period&&period!=='undated'?+period:+selected.slice(0,4))+'"></form>',
        textButton('取消','modal-close')+'<button form="story-year-form" class="button primary">确定</button>');
      const form=document.getElementById('story-year-form');
      form.onsubmit=e=>{
        e.preventDefault();
        const y=+form.querySelector('input').value;
        if(!Number.isInteger(y)||y<1||y>9999)return;
        App.closeModal();
        period=String(y).padStart(4,'0');page=0;redraw();
      };
      form.querySelector('input').select();
      return;
    }
    period=value;page=0;paintList();
  }
  function changeMonth(value){
    const first=parse(value+'-01');if(!first)return;
    const end=new Date(first);end.setUTCMonth(end.getUTCMonth()+1,0);
    first.setUTCDate(Math.min(+selected.slice(8),end.getUTCDate()));
    select(dateKey(first));App.remember();paintMonth();
  }
  function stepMonth(amount){
    const d=parse(month+'-01');d.setUTCMonth(d.getUTCMonth()+amount);
    if(d.getUTCFullYear()>=1&&d.getUTCFullYear()<=9999)changeMonth(dateKey(d).slice(0,7));
  }
  function focusDate(){
    host()?.querySelector('[data-story-date="'+selected+'"]')?.focus({preventScroll:true});
  }
  function choose(value,focus=false){
    const previous=month,old=selected;
    if(!select(value))return;
    App.remember();
    if(mode()!=='month'){App.ui.storyView='month';redraw();}
    else if(previous!==month)paintMonth();
    else if(old!==selected){
      for(const date of [old,selected]){
        const cell=host()?.querySelector('[data-story-date="'+date+'"]');
        if(!cell)continue;
        const on=date===selected;
        cell.classList.toggle('selected',on);
        cell.setAttribute('aria-selected',String(on));
        cell.tabIndex=on?0:-1;
      }
      paintDay();
    }
    if(focus)focusDate();
  }
  function pager(key,n,at){
    const pages=Math.ceil(n/pageSize);
    if(pages<=1)return '';
    return '<nav class="story-pages" data-pager="'+key+'">'+
      '<button aria-label="上一页" data-page="-1"'+(!at?' disabled':'')+'>'+icon('left')+'</button>'+
      '<span>'+(at+1)+' / '+pages+'</span>'+
      '<button aria-label="下一页" data-page="1"'+(at+1>=pages?' disabled':'')+'>'+icon('chevron')+'</button></nav>';
  }
  const clamped=(n,at)=>Math.max(0,Math.min(at,Math.ceil(n/pageSize)-1));
  const slice=(rows,at)=>rows.slice(at*pageSize,(at+1)*pageSize);
  const badge=row=>isHoliday(row)?'<span class="story-festival">'+icon('sun')+(row.yearly?'每年':'节日')+'</span>':'';
  function dayRows(items,at,undated=false){
    return slice(items,at).map(item=>'<div class="calendar-label-row">'+
      '<button class="calendar-label-open" data-story-tag="'+esc(item.id)+'"><span class="story-item-name">'+esc(name(item))+'</span>'+
      badge(item)+(time(item)?'<time>'+time(item)+'</time>':'')+
      (undated&&item.date?'<small>'+esc(item.date)+'</small>':'')+'</button>'+
      button('删除','delete-story','trash','data-id="'+esc(item.id)+'" data-occurrence="'+selected+'"')+'</div>').join('');
  }
  function paintDay(){
    const detail=host()?.querySelector('.calendar-day-detail');
    if(!detail)return;
    const items=index().day(line(),selected),undated=active().undated;
    dayPage=clamped(items.length,dayPage);
    undatedPage=clamped(undated.length,undatedPage);
    const keep=detail.querySelector('details')?.open;
    detail.innerHTML='<header class="calendar-day-head"><strong>'+selected.replaceAll('-',' · ')+'</strong>'+textButton('今天','story-today')+'</header>'+
      '<div class="calendar-label-list">'+(items.length?dayRows(items,dayPage):
      '<div class="story-empty" role="status" aria-label="当天暂无安排">'+icon('calendar')+'</div>')+'</div>'+pager('day',items.length,dayPage)+

      (undated.length?'<details class="calendar-unplaced"'+(keep?' open':'')+'><summary>未定 <span>'+undated.length+'</span></summary><div class="calendar-label-list">'+dayRows(undated,undatedPage,true)+'</div>'+pager('undated',undated.length,undatedPage)+'</details>':'');
  }
  function dayHTML(d,today){
    if(d.getUTCFullYear()<1||d.getUTCFullYear()>9999)return '<div class="month-day unavailable" role="gridcell" aria-disabled="true"></div>';
    const date=dateKey(d),items=index().day(line(),date),chosen=date===selected;
    const more=items.length>1?'<button class="month-more" data-total="'+items.length+'" aria-label="全部" data-story-more="'+date+'">'+[1,2,3].map(n=>'<span class="month-count-'+n+'">'+(items.length>n?'+'+(items.length-n):'')+'</span>').join('')+'</button>':'';
    return '<div class="month-day'+(date.slice(0,7)!==month?' outside':'')+(chosen?' selected':'')+(date===today?' today':'')+(items.some(isHoliday)?' festival-day':'')+'" role="gridcell" aria-label="'+date+'" aria-selected="'+chosen+'"'+(date===today?' aria-current="date"':'')+' tabindex="'+(chosen?'0':'-1')+'" data-story-date="'+date+'"><div class="month-day-head"><span class="month-date">'+d.getUTCDate()+'</span>'+more+'</div><div class="month-tags">'+items.slice(0,3).map(item=>'<button class="calendar-tag'+(isHoliday(item)?' is-holiday':'')+'" data-story-tag="'+esc(item.id)+'" data-tip="'+esc(name(item))+'">'+(isHoliday(item)?icon('sun'):'')+esc(name(item))+'</button>').join('')+'</div></div>';
  }
  function paintMonth(){
    const root=host(),grid=root?.querySelector('.month-weeks');if(!grid)return;
    const today=N.dayKey(),key=line()+'/'+month+'/'+today;
    let pageGrid=monthCache.get(key);
    if(!pageGrid){
      const start=parse(month+'-01');
      start.setUTCDate(1-start.getUTCDay());
      let weeks='';
      for(let week=0;week<6;week++){
        let days='';
        for(let day=0;day<7;day++){
          days+=dayHTML(start,today);
          start.setUTCDate(start.getUTCDate()+1);
        }
        weeks+='<div class="month-week" role="row">'+days+'</div>';
      }
      pageGrid=grid.cloneNode(false);
      pageGrid.innerHTML=weeks;
    }else{
      monthCache.delete(key);
      const prior=pageGrid.querySelector('[aria-selected=true]');
      if(prior?.dataset.storyDate!==selected){
        for(const el of [prior,pageGrid.querySelector('[data-story-date="'+selected+'"]')]){
          if(!el)continue;
          const chosen=el.dataset.storyDate===selected;
          el.tabIndex=chosen?0:-1;
          el.classList.toggle('selected',chosen);
          el.setAttribute('aria-selected',String(chosen));
        }
      }
    }
    // Only retain the current grid and two recently visited months. Delegated
    // events live on the active pane and no document snapshots are retained.
    monthCache.set(key,pageGrid);
    if(monthCache.size>3)monthCache.delete(monthCache.keys().next().value);
    if(pageGrid!==grid)grid.replaceWith(pageGrid);
    pageGrid.parentElement.setAttribute('aria-label',month);
    const picker=document.getElementById('story-month');
    if(picker){
      picker.value=month;Controls.sync(picker);
      const bar=picker.parentElement;
      bar.querySelector('[data-action="story-prev"]').disabled=month==='0001-01';
      bar.querySelector('[data-action="story-next"]').disabled=month==='9999-12';
    }
    paintDay();
  }

  function listRow(item,date,details){
    const text=item.body||'',holiday=isHoliday(item);
    let extras='';
    if(details){
      const fields=item.fields?.slice(0,6)||[];
      if(fields.length)extras+='<dl>'+fields.map(f=>'<div><dt>'+esc(f.key)+'</dt><dd>'+esc(f.value)+'</dd></div>').join('')+'</dl>';
      if(item.links?.length)extras+='<div class="story-links">'+App.chips(item)+'</div>';
    }
    return '<article class="story-entry'+(holiday?' festival-entry':'')+(date===selected?' on-date':'')+'">'+
      (date?'<button class="story-stamp" data-story-go="'+date+'" title="月历">'+date+'</button>':'<span class="story-stamp">'+esc(item.date||'未定')+'</span>')+
      '<div class="story-description"><button class="story-open" data-story-tag="'+esc(item.id)+'" data-occurrence="'+date+'">'+
      '<span class="story-row-header">'+(time(item)?'<time>'+time(item)+'</time>':'')+badge(item)+'<strong>'+esc(name(item))+'</strong></span>'+
      (text?'<span class="story-note">'+esc(text.slice(0,details?1500:140))+(text.length>(details?1500:140)?'…':'')+'</span>':'')+
      '</button>'+extras+'</div></article>';
  }
  function paintList(){
    const target=host()?.querySelector('.story-results');
    if(!target)return;
    const detail=mode()==='detail',lineData=active();
    const term=query.toLowerCase().trim();
    let items;
    if(lastList?.line===lineData&&lastList.period===period&&lastList.term===term&&lastList.filter===filter)items=lastList.items;
    else{
      items=period==='undated'?lineData.undated:index().ordered(line(),period);
      if(!period&&lineData.undated.length)items=items.concat(lineData.undated);
      const exact=term.toUpperCase()===term;
      const hit=text=>typeof text==='string'&&(text.includes(term)||(!exact&&text.toLowerCase().includes(term)));
      if(term||filter)items=items.filter(row=>{
        if(filter&&isHoliday(row)!==(filter==='holiday'))return false;
        if(!term||hit(row.title)||hit(row.body)||hit(row.time))return true;
        const date=period&&period!=='undated'&&row.yearly?period+row.date.slice(4):
          row.excluded?.length?displayDate(row):row.date;
        return hit(date)||row.fields?.some(f=>hit(f.key)||hit(f.value));
      });
      lastList={line:lineData,period,term,filter,items};
    }
    page=clamped(items.length,page);
    let prev='';
    const html=slice(items,page).map(item=>{
      const date=displayDate(item,period);
      const group=date.slice(0,7)||'未定';
      const header=prev===group?'':'<h3 class="story-group">'+group+'</h3>';
      prev=group;
      return header+listRow(item,date,detail);
    }).join('');
    target.innerHTML=html||'<div class="story-empty">'+icon('calendar')+'<span>'+(term||filter?'无结果':'暂无安排')+'</span></div>';
    target.scrollTop=0;
    const footer=host().querySelector('.story-results-footer');
    footer.innerHTML='<span>'+(items.length===1?'1 条记录':items.length+' 条记录')+'</span>'+pager('list',items.length,page);
  }
  function paint(){if(mode()==='month')paintMonth();else paintList();}
  function render(){
    clearTimeout(searchTimer);
    index();
    const monthly=mode()==='month';
    const content=monthly?
      '<div class="story-month-body"><div class="month-board" role="grid"><div class="month-weekdays" role="row">'+headings.map(day=>'<span role="columnheader">'+day+'</span>').join('')+'</div><div class="month-weeks" role="rowgroup"></div></div><section class="calendar-day-detail"></section></div>':
      '<div class="story-filters"><label>'+icon('search')+'<input id="story-query" type="search" aria-label="搜索事件和节日" placeholder="搜索" value="'+esc(query)+'" autocomplete="off"></label>'+
      '<select id="story-kind" aria-label="类型">'+['全部','事件','节日'].map((v,i)=>'<option value="'+['','event','holiday'][i]+'"'+(['','event','holiday'][i]===filter?' selected':'')+'>'+v+'</option>').join('')+'</select></div>'+
      '<section class="story-results"></section><footer class="story-results-footer"></footer>';
    App.view().innerHTML='<div class="story-calendar" data-mode="'+mode()+'">'+content+'</div>';
    const root=host();
    Controls.mount(root);
    const bar=Dock.tools.querySelector('.story-bar');
    const picker=bar.querySelector('#story-line');
    bar.querySelector('.story-views').onclick=click;
    bindNames(picker);
    picker.onchange=e=>switchLine(e.target.value);
    root.addEventListener('click',click);
    if(monthly){
      root.addEventListener('dblclick',e=>{
        if(e.target.closest('button'))return;
        const cell=e.target.closest('[data-story-date]');
        if(cell){choose(cell.dataset.storyDate);App.actions['story-add']();}
      });
      root.addEventListener('keydown',keydown);
      root.addEventListener('contextmenu',context);
      document.getElementById('story-month').onchange=e=>{
        if(e.target.validity.valid&&parse(e.target.value+'-01'))changeMonth(e.target.value);else e.target.value=month;
      };
    }else{
      const yearPicker=document.getElementById('story-period');
      if(yearPicker.options.length===1)Controls.choices(yearPicker,()=>{
        const years=new Set(active().years);
        years.add(selected.slice(0,4));
        if(period&&period!=='undated')years.add(period);
        return ['','undated','choose',...[...years].sort()].map(value=>[value,periodLabel(value)]);
      });
      yearPicker.onchange=e=>changePeriod(e.target.value);
      root.querySelector('#story-query').oninput=e=>{
        query=e.target.value;page=0;clearTimeout(searchTimer);
        searchTimer=setTimeout(()=>{if(root.isConnected)paintList();},35);
      };
      root.querySelector('#story-kind').onchange=e=>{filter=e.target.value;page=0;paintList();};
    }
    paint();
  }
  function click(e){
    const target=e.target.closest('button'),d=target?.dataset;
    if(d?.storyView){
      if(mode()!==d.storyView){
        App.ui.storyView=d.storyView;
        redraw();
        if(e.detail===0)document.querySelector('[data-story-view="'+mode()+'"]')?.focus({preventScroll:true});
      }
      return;
    }
    if(d?.page){
      const dest=target.closest('[data-pager]').dataset.pager;
      if(dest==='list'){page+=+d.page;paintList();}
      else{if(dest==='day')dayPage+=+d.page;else undatedPage+=+d.page;paintDay();}
      return;
    }
    if(d?.storyGo){choose(d.storyGo,true);return;}
    if(d?.storyTag){
      const date=d.occurrence||target.closest('[data-story-date]')?.dataset.storyDate;
      App.jump('story',d.storyTag,date||selected);
      return;
    }
    const cell=e.target.closest('[data-story-date]');
    if(cell){
      choose(cell.dataset.storyDate);
      if(d?.storyMore)host()?.querySelector('.calendar-day-detail')?.scrollIntoView({block:'nearest'});
    }
  }
  function keydown(e){
    const cell=e.target.closest('[data-story-date]');
    if(!cell||e.target!==cell||e.ctrlKey||e.altKey||e.metaKey)return;
    const offsets={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
    if(Object.hasOwn(offsets,e.key)){
      e.preventDefault();const d=parse(cell.dataset.storyDate);d.setUTCDate(d.getUTCDate()+offsets[e.key]);choose(dateKey(d),true);
    }else if(e.key==='PageUp'||e.key==='PageDown'){
      e.preventDefault();stepMonth(e.key==='PageUp'?-1:1);focusDate();
    }else if(e.key==='Enter'||e.key===' '){
      e.preventDefault();choose(cell.dataset.storyDate);App.actions['story-add']();
    }
  }
  function context(e){
    const tag=e.target.closest('[data-story-tag]');
    if(tag){
      const id=tag.dataset.storyTag;
      UI.context(e,[{label:'打开',icon:'pen',run:()=>App.jump('story',id,tag.closest('[data-story-date]')?.dataset.storyDate||selected)},null,{label:'删除',icon:'trash',danger:true,run:()=>removeRecord(id,tag.closest('[data-story-date]')?.dataset.storyDate||selected)}]);
      return;
    }
    const cell=e.target.closest('[data-story-date]');
    if(cell){
      const date=cell.dataset.storyDate;
      choose(date);
      UI.context(e,[{label:'添加事件',icon:'plus',run:()=>App.actions['story-add']()},{label:'添加节日',icon:'sun',run:()=>App.actions['story-holiday']()},{label:'今天',icon:'calendar',run:()=>choose(N.dayKey(),true)}]);
    }
  }

  function occurrenceDate(row,date){
    if(!recurring(row))return row.date;
    if(occurs(row,date))return date;
    const target=displayDate(row,mode()==='month'?month.slice(0,4):period==='undated'?'':period);
    return occurs(row,target)?target:row.date;
  }
  function scopeDialog(row,date,remove,accept){
    const daily=occurrenceDate(row,date);
    const many=recurring(row);
    const current=validDate(daily)?daily:'未定';
    const only=!!(many&&occurs(row,daily));
    App.modal(remove?(many?'删除重复节日':'确认删除'):'修改重复节日',
      '<div class="story-scope"><strong>'+esc(name(row))+'</strong><span>'+current+'</span></div>',
      textButton('取消','modal-close')+
      (only?'<button class="button primary" id="story-one">仅本年</button>':'')+
      '<button class="button" id="story-every">'+(many?'所有年份':'确认删除')+'</button>');
    const chooseTarget=one=>{
      App.closeModal();
      const live=index().byId.get(row.id);
      if(live!==row||recurring(live)!==many||(one&&!occurs(live,daily))){App.toast('记录已更新');return;}
      accept(one,daily);
    };
    if(only)document.getElementById('story-one').onclick=()=>chooseTarget(true);
    document.getElementById('story-every').onclick=()=>chooseTarget(false);
  }
  function editScope(row,occurrence,open){
    if(!recurring(row)){open(row);return;}
    scopeDialog(row,occurrence,false,(one,date)=>{
      if(one)open(singleOccurrence(row,date,N.uid()),{id:row.id,date});
      else open(row);
    });
  }
  function removeRecord(id,date){
    const row=index().byId.get(id);
    if(!row||isCalendar(row))return;
    scopeDialog(row,date,true,(one,daily)=>{
      if(!one){App.remove('story',id);return;}
      const saved=singleOccurrence(row,daily,N.uid());
      excludeOccurrence(row,daily);
      App.state.trash.push({id:N.uid(),kind:'story',at:Date.now(),items:[saved]});
      App.changed('story');App.changed('trash');
      redraw();App.toast('已移除');
    });
  }
  function saveNew(row,occurrence,source){
    if(!row.title.trim()&&!row.body?.trim()){App.toast('请输入标题或正文');document.getElementById('item-title').focus();return;}
    if(isHoliday(row)&&!validDate(row.date)){App.toast('请选择节日日期');return;}
    if(source){
      const rule=index().byId.get(source.id);
      if(!rule||!excludeOccurrence(rule,source.date)){App.toast('记录已更新');return;}
    }
    if(!row.body)delete row.body;
    if(!row.fields?.length)delete row.fields;
    if(!row.links?.length)delete row.links;
    App.state.story.push(row);
    if(source||!cache?.appendEntry(row))App.changed('story');
    else App.changed('story/'+row.id);
    App.closeModal();
    finish(row,occurrence,true);
  }
  function locate(row,occurrence){
    if(!row||isCalendar(row))return false;
    const next=index().lineId(row);
    if(line()!==next){App.ui.storyLine=next;resetList();}
    select(occurrenceDate(row,occurrence));
    return true;
  }
  function draft(holiday){
    let date=selected;
    if(mode()!=='month'&&period){
      if(period==='undated'){if(!holiday)date='';}
      else {
        date=period+selected.slice(4);
        if(!validDate(date))date=period+'-02-28';
      }
    }
    return {id:N.uid(),title:'',date,...(line()?{timeline:line()}:{}),...(holiday?{type:'holiday',yearly:true}:{})};
  }
  function editorFields(row,single=false){
    const valid=validDate(row.date),holiday=isHoliday(row);
    const dateTitle=holiday&&row.yearly?'开始日期':'日期';
    return '<div class="story-edit">'+
      '<div class="story-field"><span>时间线</span><select id="item-line" aria-label="时间线">'+lineOptions(index().lineId(row))+'</select></div>'+
      '<div class="story-field"><span>类型</span><select id="item-kind" aria-label="类型" data-ui="segments"><option value="event">事件</option><option value="holiday"'+(holiday?' selected':'')+'>节日</option></select></div>'+
      '<div class="story-field"><span id="story-date-label">'+dateTitle+'</span><input id="item-date" type="date" min="0001-01-01" max="9999-12-31" aria-label="'+dateTitle+'" value="'+(valid?row.date:'')+'">'+(row.date&&!valid?'<small class="legacy-date">'+esc(row.date)+'</small>':'')+'</div>'+
      '<label class="story-field"><span>时间</span><span class="story-time"><input type="time" id="item-time" aria-label="时间" value="'+time(row)+'">'+icon('clock')+'</span></label>'+
      '<label class="story-repeat"'+(!holiday||single?' hidden':'')+'><input id="item-yearly" type="checkbox"'+(holiday&&row.yearly?' checked':'')+'>每年重复</label></div>';
  }
  function bindEditor(row,dirty,single=false,isDraft=false){
    const byId=id=>document.getElementById(id);
    bindNames(byId('item-line'));
    const update=()=>{
      if(!isDraft)invalidate();
      dirty();
      dateLabel(row);
    };
    byId('item-date').onchange=e=>{
      const date=e.target.value;
      if(date&&!validDate(date))return;
      if(!date&&isHoliday(row)){e.target.value=row.date||'';Controls.sync(e.target);App.toast('请选择节日日期');return;}
      row.date=date;
      document.querySelector('.legacy-date')?.remove();
      update();
    };
    byId('item-time').onchange=e=>{
      if(e.target.value)row.time=e.target.value;else delete row.time;
      update();
    };
    byId('item-line').onchange=e=>{
      if(e.target.value)row.timeline=e.target.value;else delete row.timeline;
      update();
    };
    byId('item-kind').onchange=e=>{
      if(e.target.value==='holiday'){row.type='holiday';if(!single)row.yearly=true;if(!validDate(row.date))row.date=selected;}
      else{delete row.type;delete row.yearly;delete row.excluded;}
      UI.resizeHeight(e.target.closest('.modal-body'),()=>refreshEditor(row,single));
      update();
    };
    byId('item-yearly').onchange=e=>{
      if(e.target.checked)row.yearly=true;else{delete row.yearly;delete row.excluded;}
      update();
    };
  }
  function dateLabel(row){
    const label=isHoliday(row)&&row.yearly?'开始日期':'日期';
    document.getElementById('story-date-label').textContent=label;
    const field=document.getElementById('item-date');
    field.setAttribute('aria-label',label);
    Controls.sync(field);
  }
  function refreshEditor(row,single=false){
    const dialog=document.getElementById('item-kind').closest('.modal');
    const label=isHoliday(row)?'节日':'事件';
    dialog.querySelector('.modal-head span').textContent=label;
    dialog.setAttribute('aria-label',label);
    dateLabel(row);
    const byId=id=>document.getElementById(id);
    for(const [id,value] of [['item-line',index().lineId(row)],['item-kind',isHoliday(row)?'holiday':'event'],['item-date',validDate(row.date)?row.date:''],['item-time',time(row)]]){
      const field=byId(id);
      if(!field)continue;
      field.value=value;Controls.sync(field);
    }
    const repeat=byId('item-yearly');
    if(repeat){repeat.checked=!!row.yearly;repeat.parentElement.hidden=single||!isHoliday(row);}
  }
  function finish(row,occurrence,created=false){
    if(index().byId.get(row.id)!==row||!locate(row,occurrence))return;
    if(created){
      filter=query='';
      if(mode()!=='month'&&!validDate(row.date))period='undated';
    }
    if(period==='undated'&&validDate(row.date))period='';
    if(period && period!=='undated'&&period!==selected.slice(0,4))period='';
    App.remember();
    if(!host())return;
    const day=index().day(line(),selected);
    if(mode()==='month'){
      dayPage=Math.max(0,Math.floor(day.indexOf(row)/pageSize));
      if(!validDate(row.date))undatedPage=Math.max(0,Math.floor(active().undated.indexOf(row)/pageSize));
    }else if(!filter&&!query){
      const entries=period==='undated'?active().undated:index().ordered(line(),period);
      const offset=entries.indexOf(row);
      if(offset>=0)page=Math.floor(offset/pageSize);
    }
    const scroll=host().scrollTop;
    const inner=host().querySelector('.story-results')?.scrollTop;
    if(mode()==='month'&&document.getElementById('story-line')?.value===line())paintMonth();
    else App.renderPane('calendar');
    const root=host();
    root.scrollTop=scroll;
    if(!validDate(row.date)&&root.querySelector('.calendar-unplaced'))root.querySelector('.calendar-unplaced').open=true;
    const list=root.querySelector('.story-results');
    if(list&&inner)list.scrollTop=inner;
    if(created)root.querySelector('[data-story-tag="'+CSS.escape(row.id)+'"]')?.scrollIntoView({block:'nearest'});
  }
  window.addEventListener('DOMContentLoaded',()=>Object.assign(App.actions,{
    'story-prev':()=>stepMonth(-1),'story-next':()=>stepMonth(1),'story-today':()=>choose(N.dayKey(),true),
    'story-line-add':()=>lineDialog(true),'story-line-edit':()=>lineDialog(false)
  }));
  return {render,controls,select,valid:validDate,invalidate,locate,draft,editorFields,bindEditor,refreshEditor,finish,
    find:id=>index().byId.get(id),isCalendar,editScope,removeRecord,saveNew,clearViews,get date(){return selected;}};
})();
