'use strict';
window.StoryCalendar=(()=>{
  const {esc,name,button,textButton}=N;
  let selected=N.dayKey(),month=selected.slice(0,7);
  const host=()=>document.querySelector('[data-pane="calendar"] .story-calendar');
  function parse(value){
    const parts=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value||'');if(!parts||+parts[1]<1)return null;
    const d=new Date(0);d.setHours(12,0,0,0);d.setFullYear(+parts[1],+parts[2]-1,+parts[3]);
    return d.getFullYear()===+parts[1]&&d.getMonth()===+parts[2]-1&&d.getDate()===+parts[3]?d:null;
  }
  const key=d=>String(d.getFullYear()).padStart(4,'0')+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  const inRange=d=>d.getFullYear()>=1&&d.getFullYear()<=9999;
  function select(value){if(!parse(value))return false;selected=value;month=value.slice(0,7);return true;}
  function controls(){return '<div class="month-control">'+button('上月','story-prev','left',month==='0001-01'?'disabled':'')+'<input id="story-month" type="month" aria-label="月份" min="0001-01" max="9999-12" value="'+month+'">'+button('下月','story-next','chevron',month==='9999-12'?'disabled':'')+'</div>';}
  function changeMonth(value){
    const first=parse(value+'-01');if(!first)return;
    const end=new Date(first);end.setMonth(end.getMonth()+1,0);
    first.setDate(Math.min(parse(selected).getDate(),end.getDate()));
    select(key(first));App.remember();App.renderPane('calendar');
  }
  function stepMonth(amount){const d=parse(month+'-01');d.setMonth(d.getMonth()+amount);if(inRange(d))changeMonth(key(d).slice(0,7));}
  function focusDate(){host()?.querySelector('[data-story-date="'+selected+'"]')?.focus({preventScroll:true});}
  function choose(value,focus=false){
    const previous=month;if(!select(value))return;App.remember();
    if(previous!==month)App.renderPane('calendar');
    else{
      host()?.querySelectorAll('[data-story-date]').forEach(el=>{const active=el.dataset.storyDate===selected;el.classList.toggle('selected',active);el.setAttribute('aria-selected',String(active));el.tabIndex=active?0:-1;});
      const detail=host()?.querySelector('.calendar-day-detail');if(detail)detail.innerHTML=dayDetail();
    }
    if(focus)focusDate();
  }
  function rows(items,undated=false){return items.map(item=>'<div class="calendar-label-row"><button class="calendar-label-open" data-story-tag="'+item.id+'"><span>'+esc(name(item))+'</span>'+(undated&&item.date?'<small>'+esc(item.date)+'</small>':'')+'</button>'+button('删除','delete-story','trash','data-id="'+item.id+'"')+'</div>').join('');}
  function dayDetail(){return '<header class="calendar-day-head"><strong>'+selected.replaceAll('-',' · ')+'</strong>'+textButton('今天','story-today')+'</header><div class="calendar-label-list">'+rows(App.state.story.filter(item=>item.date===selected))+'</div>';}
  function dayHTML(d,index){
    if(!inRange(d))return '<div class="month-day unavailable" role="gridcell" aria-disabled="true"></div>';
    const date=key(d),items=index.get(date)||[],active=date===selected,today=date===N.dayKey();
    const more=items.length>1?'<button class="month-more" data-total="'+items.length+'" aria-label="全部" data-story-more="'+date+'">'+[1,2,3].map(n=>'<span class="month-count-'+n+'">'+(items.length>n?'+'+(items.length-n):'')+'</span>').join('')+'</button>':'';
    return '<div class="month-day'+(date.slice(0,7)!==month?' outside':'')+(active?' selected':'')+(today?' today':'')+'" role="gridcell" aria-label="'+date+'" aria-selected="'+active+'"'+(today?' aria-current="date"':'')+' tabindex="'+(active?'0':'-1')+'" data-story-date="'+date+'"><div class="month-day-head"><span class="month-date">'+d.getDate()+'</span>'+more+'</div><div class="month-tags">'+items.slice(0,3).map(item=>'<button class="calendar-tag" data-story-tag="'+item.id+'" data-tip="'+esc(name(item))+'">'+esc(name(item))+'</button>').join('')+'</div></div>';
  }
  function render(){
    const first=parse(month+'-01'),start=new Date(first);start.setDate(1-first.getDay());
    const index=new Map(),undated=[];
    for(const item of App.state.story){if(!parse(item.date)){undated.push(item);continue;}if(!index.has(item.date))index.set(item.date,[]);index.get(item.date).push(item);}
    let weeks='';for(let week=0;week<6;week++){
      let days='';for(let day=0;day<7;day++){const d=new Date(start);d.setDate(start.getDate()+week*7+day);days+=dayHTML(d,index);}
      weeks+='<div class="month-week" role="row">'+days+'</div>';
    }
    App.view().innerHTML='<div class="story-calendar"><div class="month-board" role="grid" aria-label="'+month+'"><div class="month-weekdays" role="row">'+['日','一','二','三','四','五','六'].map(day=>'<span role="columnheader">'+day+'</span>').join('')+'</div><div class="month-weeks" role="rowgroup">'+weeks+'</div></div><section class="calendar-day-detail">'+dayDetail()+'</section>'+(undated.length?'<details class="calendar-unplaced"><summary>未定 <span>'+undated.length+'</span></summary><div class="calendar-label-list">'+rows(undated,true)+'</div></details>':'')+'</div>';
    const root=host();
    root.addEventListener('click',e=>{
      const tag=e.target.closest('[data-story-tag]');if(tag){App.jump('story',tag.dataset.storyTag);return;}
      const cell=e.target.closest('[data-story-date]');if(cell){choose(cell.dataset.storyDate);if(e.target.closest('[data-story-more]'))root.querySelector('.calendar-day-detail').scrollIntoView({block:'nearest',behavior:'smooth'});}
    });
    root.addEventListener('dblclick',e=>{if(e.target.closest('button'))return;const cell=e.target.closest('[data-story-date]');if(cell){choose(cell.dataset.storyDate);App.actions['story-add']();}});
    root.addEventListener('keydown',e=>{
      const cell=e.target.closest('[data-story-date]');if(!cell||e.target!==cell||e.ctrlKey||e.altKey||e.metaKey)return;
      const offsets={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
      if(e.key in offsets){e.preventDefault();const d=parse(cell.dataset.storyDate);d.setDate(d.getDate()+offsets[e.key]);if(inRange(d))choose(key(d),true);}
      else if(e.key==='PageUp'||e.key==='PageDown'){e.preventDefault();stepMonth(e.key==='PageUp'?-1:1);focusDate();}
      else if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(cell.dataset.storyDate);App.actions['story-add']();}
    });
    root.addEventListener('contextmenu',e=>{
      const tag=e.target.closest('[data-story-tag]');if(tag){const id=tag.dataset.storyTag;UI.context(e,[{label:'打开',icon:'pen',run:()=>App.jump('story',id)},null,{label:'删除',icon:'trash',danger:true,run:()=>App.remove('story',id)}]);return;}
      const cell=e.target.closest('[data-story-date]');if(cell){const date=cell.dataset.storyDate;choose(date);UI.context(e,[{label:'添加',icon:'plus',run:()=>{choose(date);App.actions['story-add']();}},{label:'今天',icon:'calendar',run:()=>choose(N.dayKey(),true)}]);}
    });
    document.getElementById('story-month').onchange=e=>{if(e.target.validity.valid&&parse(e.target.value+'-01'))changeMonth(e.target.value);else e.target.value=month;};
  }
  window.addEventListener('DOMContentLoaded',()=>Object.assign(App.actions,{'story-prev':()=>stepMonth(-1),'story-next':()=>stepMonth(1),'story-today':()=>choose(N.dayKey(),true)}));
  return {render,controls,select,valid:value=>!!parse(value),get date(){return selected;}};
})();
