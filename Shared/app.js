'use strict';
window.App = (()=>{
  const {esc,icon,uid,count,dayKey,name,button,textButton,time,tree,descendants}=N;
  const sections=[['write','正文','pen'],['outline','大纲','list'],['people','人物','person'],['queue','队列','queue'],['calendar','日历','calendar'],['maps','地图','map'],['graph','关系','graph'],['images','图床','image']];
  const kindIcon={chapters:'file',people:'person',queue:'queue',story:'calendar',boards:'graph',maps:'map'};
  let dirtyScopes=new Set(),maxSaveTimer=0;
  let state,dirty=0,saved=0,saving=null,saveTimer,toastTimer,refreshTimer,writingAt=0,lastTick=Date.now(),modalCleanup=null;
  const ui={view:'write',chapter:null,person:null,board:null,map:null,filter:'pending',calendar:'record',metric:'words',year:new Date().getFullYear(),date:dayKey(),find:false,context:false,collapsed:new Set(),drag:null};
  const $=s=>document.querySelector(s);
  const view=()=>Dock.ready?Dock.content:$('#view');
  const activeChapter=()=>state.chapters.find(x=>x.id===ui.chapter);
  const refreshKinds={chapters:['outline','calendar'],stats:['calendar'],people:['people'],queue:['queue'],story:['calendar']};
  const refreshViews=new Set();
  function refreshCompanions(){
    for(const id of refreshViews){
      if(id!==ui.view&&Dock.visible(id))refreshPane(id);
    }
    refreshViews.clear();
  }
  function changed(scope='all'){
    if(scope==='all'||scope==='cloud')window.Agent?.onBook();
    if(scope==='all'||scope==='story')StoryCalendar.invalidate();
    else if(scope.startsWith('story/'))StoryCalendar.clearViews();
    if(scope==='prefs')Preferences.capture(state);
    Archives.changed(scope);
    dirtyScopes.add(scope);
    Collaboration.edited(scope);
    dirty++;
    if(scope!=='prefs')Settings.changed();
    if(scope!=='cloud'){
      state.updatedAt=Date.now();
      const dot=$('#save-dot');
      if(!dot.classList.contains('pending')){
        dot.className='save-dot pending';
        dot.title='保存';
      }
    }
    clearTimeout(saveTimer);
    const live=Collaboration.active;
    const textOnly=scope.startsWith('text/');
    saveTimer=setTimeout(()=>flush().catch(()=>{}),live?(textOnly?26:90):400);
    if(!maxSaveTimer)maxSaveTimer=setTimeout(()=>{maxSaveTimer=0;flush().catch(()=>{});},live?180:1500);
    if(!Dock.ready)return;
    const affected=scope==='all'?['outline','people','queue','calendar']:refreshKinds[textOnly?'chapters':scope.startsWith('story/')?'story':scope];
    if(!affected)return;
    for(const id of affected)if(id!==ui.view&&Dock.visible(id)&&!(id==='calendar'&&ui.calendar==='story'&&(textOnly||scope==='chapters'||scope==='stats')))refreshViews.add(id);
    if(refreshViews.size){clearTimeout(refreshTimer);refreshTimer=setTimeout(refreshCompanions,500);}
  }
  async function flush(){
    if(saving){await saving;if(saved<dirty)return flush();return}
    if(saved>=dirty)return;clearTimeout(saveTimer);clearTimeout(maxSaveTimer);maxSaveTimer=0;
    saving=(async()=>{while(saved<dirty){const target=dirty;const scopes=dirtyScopes;dirtyScopes=new Set();try{await Store.save(state,scopes);saved=target;Collaboration.saved(scopes)}catch(e){for(const scope of scopes)dirtyScopes.add(scope);throw e}}$('#save-dot').className='save-dot';$('#save-dot').title='已保存';try{localStorage.removeItem('novel-draft')}catch{} })();
    try{await saving}catch(e){$('#save-dot').className='save-dot error';$('#save-dot').title=e.message;toast('保存失败');throw e}finally{saving=null}
  }
  function toast(message){const t=$('#toast');t.textContent=message;t.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('visible'),2300)}
  let availableFonts;
  const defaultFont='黑体';
  function applyPrefs(){
    const settings=state.prefs||{},root=document.documentElement;
    Preferences.paint(settings.theme||'light');
    root.style.setProperty('--font',(settings.fontSize||17)+'px');
    root.style.setProperty('--measure',N.clamp(Number(settings.measure)||854,590,2400)+'px');
    root.style.setProperty('--leading',settings.lineHeight||1.85);
    const family=value=>{
      const face=typeof value==='string'?value.trim():'';
      if(!face||face.length>80||/["\\;{}\n\r]/.test(face))return '';
      return ['serif','sans-serif','monospace'].includes(face)?face:'"'+face+'"';
    };
    const content=family(settings.fontFamily)||family(defaultFont);
    root.style.setProperty('--content-font',content+',"SimHei","Microsoft YaHei",sans-serif');
    const face=family(settings.uiFont);
    if(face){
      root.style.setProperty('--round',face+',QuinternionRound,"Microsoft YaHei UI",sans-serif');
      root.style.setProperty('--hand',face+',QuinternionHand,"Microsoft YaHei UI",sans-serif');
    }else{
      root.style.removeProperty('--round');root.style.removeProperty('--hand');
    }
    Graph.redraw();
  }
  async function fillFonts(){
    const body=$('#font-family'),chrome=$('#ui-font');
    const mobile=!!window.QuinternionAndroid;
    const common=mobile?{黑体:'黑体',serif:'宋体',monospace:'等宽'}:
      {黑体:'黑体',微软雅黑:'微软雅黑',宋体:'宋体',楷体:'楷体',仿宋:'仿宋'};
    function prepare(select,key,base,first,names){
      const chosen=state.prefs[key]||base;
      const choices=new Map(Object.entries(first));
      if(!mobile&&!choices.has(chosen))choices.set(chosen,chosen);
      for(const name of names)if(!choices.has(name))choices.set(name,name);
      select.replaceChildren(...Array.from(choices,([value,text])=>new Option(text,value,false,chosen===value)));
      select.onchange=()=>{
        state.prefs[key]=select.value;
        applyPrefs();resizeWriting();changed('prefs');
      };
    }
    function options(names){
      if(!UI.live(body))return;
      prepare(body,'fontFamily',defaultFont,common,names);
      prepare(chrome,'uiFont','',{'':'默认',QuinternionRound:'圆体',QuinternionHand:'手写',...common},names);
    }
    options([]);
    if(mobile)return;
    try{
      availableFonts??=window.__TAURI__.core.invoke('system_fonts')
        .then(names=>names.sort((a,b)=>a.localeCompare(b,'zh-CN')));
      options(await availableFonts);
    }catch{availableFonts=null;}
  }
  function setFontSize(value){const size=N.clamp(Math.round(value),10,28);if(size===state.prefs.fontSize)return;state.prefs.fontSize=size;applyPrefs();resizeWriting();if($('#font-size')){$('#font-size').value=size;Controls.sync($('#font-size'));}if($('#font-output'))$('#font-output').textContent=size;changed('prefs')}
  function snapshot(c=activeChapter(),force=false,beforeEdit=false){
    if(!c||(!c.text&&!c.title))return;
    if(Settings.snapshot(state,c,force,beforeEdit))changed('versions');
  }
  function tick(){const now=Date.now();const sec=Math.min(10,(now-lastTick)/1000);lastTick=now;if(ui.view==='write'&&document.visibilityState==='visible'&&document.hasFocus()&&document.activeElement?.id==='editor'&&now-writingAt<60000&&writingAt){const k=dayKey();const s=state.stats[k]||={added:0,removed:0,seconds:0};s.seconds+=sec;changed('stats');status()}}
  function status(){
    const n=ui.view==='write'?Writer.count(activeChapter()):state.chapters.reduce((sum,c)=>sum+Writer.count(c),0);
    const left=$('#status-left'),label=n.toLocaleString()+' 字';
    if(left.textContent!==label)left.textContent=label;
    if(ui.view==='write')rowCount(activeRow,activeChapter());
    const display=$('#focus-count');
    if(display.textContent!==label)display.textContent=label;
    const clock=$('#writing-time'),duration=time(state.stats[dayKey()]?.seconds);
    if(clock.textContent!==duration)clock.innerHTML=icon('clock')+duration;
    const local=$('#local-status');
    if(!local.firstChild)local.innerHTML=icon('folder')+'本地';
    local.hidden=!!state.cloud;
  }
  function navigation(){
    const nav=$('#navigation');if(nav.dataset.active===ui.view&&nav.children.length)return;nav.dataset.active=ui.view;if(!nav.children.length)nav.innerHTML=sections.map(([id,label,ico])=>'<button class="nav-item" data-view="'+id+'">'+icon(ico)+'<span>'+label+'</span></button>').join('');
    nav.querySelectorAll('[data-view]').forEach(b=>{const active=b.dataset.view===ui.view;b.classList.toggle('active',active);b.setAttribute('aria-current',active?'page':'false');});}
  let treeRows=[],treeRowsById=new Map(),visibleChapters=[],activeRow=null,treeWindow,outlineWindow;
  const chapterElement=id=>treeWindow?.reveal(id)||treeRowsById.get(id)?.el;
  function rowCount(row,chapter){
    if(!row||!chapter)return;
    const label=Writer.count(chapter).toLocaleString();
    const count=row.querySelector('.row-count');
    if(count&&count.textContent!==label)count.textContent=label;
  }
  function chapterTree(){
    const host=$('#chapter-tree'),chapters=state.chapters;
    // A view activation typically changes just the selection. Keep nodes and scroll position.
    const same=treeRows.length===chapters.length&&treeRows.every((item,i)=>{
      const c=chapters[i];
      return item.id===c.id&&item.parentId===c.parentId&&item.group===!!c.group&&item.collapsed===ui.collapsed.has(c.id);
    });
    if(same){
      for(let i=0;i<chapters.length;i++){
        const item=treeRows[i],chapter=chapters[i];
        if(chapter.title===item.title)continue;
        item.title=chapter.title;
        if(item.el){
          item.el.querySelector('.tree-name').textContent=name(chapter);
          item.el.title='第 '+item.level+' 层 · '+name(chapter);
        }
      }
      if(activeRow?.dataset.chapter!==ui.chapter){
        activeRow?.classList.remove('active');
        activeRow=treeRowsById.get(ui.chapter)?.el;
        activeRow?.classList.add('active');rowCount(activeRow,activeChapter());
      }
      return;
    }
    treeRows=chapters.map(c=>({id:c.id,parentId:c.parentId,title:c.title,group:!!c.group,collapsed:ui.collapsed.has(c.id)}));
    const byId=new Map(treeRows.map(item=>[item.id,item]));treeRowsById=byId;
    const hidden=new Set();
    const firstBuild=!visibleChapters.length;
    const entries=visibleChapters=[];
    let ordinal=0;
    for(const {item:c,depth,hasChildren} of tree(chapters)){
      ordinal++;
      byId.get(c.id).level=depth+1;
      byId.get(c.id).ordinal=ordinal;
      if(c.parentId&&hidden.has(c.parentId)){hidden.add(c.id);continue;}
      if(ui.collapsed.has(c.id))hidden.add(c.id);
      byId.get(c.id).visibleIndex=entries.length;
      entries.push({item:c,depth,hasChildren,ordinal});
    }
    treeWindow?.destroy();
    treeWindow=chapterList(host,host,entries,({item:c,depth,hasChildren,ordinal})=>{
      const toggle=hasChildren?button('展开','tree-toggle',ui.collapsed.has(c.id)?'chevron':'down',`data-id="${c.id}" aria-expanded="${!ui.collapsed.has(c.id)}"`):'<small class="row-number">'+String(ordinal).padStart(2,'0')+'</small>';
      return `<div class="tree-item ${ui.chapter===c.id?'active':''}" draggable="true" data-chapter="${c.id}" title="第 ${depth+1} 层 · ${esc(name(c))}" style="padding-left:${8+Math.min(6,depth)*9}px" tabindex="0">${toggle}${c.group?icon("folder","branch-icon"):""}<span class="tree-name">${esc(name(c))}</span><small class="row-count" aria-label="字数"></small><button class="icon-button branch-more" data-branch="${c.id}" aria-label="层级">${icon("more")}</button></div>`;
    },(el,entry)=>{
      const row=byId.get(entry.item.id);
      row.el=el;
      if(row.id===ui.chapter){activeRow=el;rowCount(el,entry.item);}
    },(el,entry)=>{
      byId.get(entry.item.id).el=null;
      if(activeRow===el)activeRow=null;
    });
    activeRow=firstBuild?chapterElement(ui.chapter):byId.get(ui.chapter)?.el;rowCount(activeRow,activeChapter());
    if(firstBuild)activeRow?.scrollIntoView({block:'nearest'});
  }
  function tools(html,context=''){const host=Dock.ready?Dock.tools:$('#view-tools');host.innerHTML='<div class="pane-toolbar"><div class="toolbar-start">'+context+'</div><div class="toolbar-end">'+html+'</div></div>';if(host.firstChild.querySelector('select,[type=month]'))Controls.mount(host)}
  function renderPane(id=ui.view){
    if(id==='maps'&&!Dock.visible(id))return;
    const previous=ui.view;ui.view=id;const draw=()=>{
    if(id==='maps')Maps.destroy();if(id==='graph')Graph.destroy();const title=$('#view-title'),heading=sections.find(x=>x[0]===ui.view)?.[1]||'正文';
    if(title.textContent!==heading)title.textContent=heading;
    if($('#view-count').firstChild)$('#view-count').textContent='';
    if(ui.view==='write')renderWrite();if(ui.view==='outline')renderOutline();if(ui.view==='people')renderPeople();if(ui.view==='queue')renderQueue();if(ui.view==='calendar')renderCalendar();if(ui.view==='graph')Graph.render();if(ui.view==='images')Shelf.mount();if(ui.view==='maps')Maps.render();
    };try{Dock.withView(id,draw)}finally{ui.view=previous}
  }
  function render(){if(!Dock.ready)return;renderPane(ui.view);navigation();chapterTree();status()}
  function activateView(id){if(ui.view!==id){Shelf.leaveLocation();tick();writingAt=0;if(ui.view==='write')snapshot()}ui.view=id;navigation();chapterTree();status();Writer.selectionStatus();remember()}
  function unmount(id){if(id==='outline'){outlineWindow?.destroy();outlineWindow=null;}if(id==='calendar')StoryCalendar.clearViews();if(id==='images')Shelf.stop();if(id==='maps')Maps.destroy();if(id==='graph')Graph.destroy();if(id==='write'){UI.finishTurn();snapshot();Writer.destroy()}}
  function beforeViewChange(id){if(id==='write'){UI.finishTurn();snapshot();Writer.destroy()}}
  function resizeWriting(){Writer.resize()}
  // Intentional navigation gets a dissolve. Internal jumps that must resolve
  // immediately (for example opening a specific pin) still use go directly.
  function browse(v,id){
    UI.finishTurn();
    const here=Dock.content;
    const target=Dock.mounted.includes(v);
    if(!here||target)return go(v,id);
    UI.dissolve(here.closest('[data-group]'),()=>go(v,id));
  }
  function go(v,id){
    UI.finishTurn();
    if(v==='write'&&id&&Writer.chapter&&Writer.chapter.id!==id&&Dock.visible('write')){
      const from=treeRowsById.get(Writer.chapter.id)?.ordinal,to=treeRowsById.get(id)?.ordinal;
      const paper=document.querySelector('[data-pane=write] .paper');
      return UI.dissolve(paper,()=>navigate(v,id),to<from?-1:1);
    }
    return navigate(v,id);
  }
  function navigate(v,id){
    if(v==='write'&&id&&Writer.chapter&&Writer.chapter.id!==id)Writer.beforeSwitch();
    dismissOpening();tick();writingAt=0;if(ui.view==='write')snapshot();if(v==='write'&&id)ui.chapter=id;const mounted=Dock.mounted.includes(v);const refresh=(v==='write'&&id&&Writer.chapter!==activeChapter())||(v==='graph'&&$('#board-select')?.value!==ui.board)||(v==='maps'&&$('#map-select')?.value!==ui.map);Dock.open(v);if(mounted&&refresh)renderPane(v);
    if(v==='write'&&id){
      if(treeRowsById.get(id)?.visibleIndex==null&&ui.collapsed.size){
        let parent=treeRowsById.get(id)?.parentId;
        while(parent){ui.collapsed.delete(parent);parent=treeRowsById.get(parent)?.parentId;}
        chapterTree();
      }
      activeRow=chapterElement(id);
      activeRow?.scrollIntoView({block:'nearest'});
      if(!Preview.shown)Writer.focus();
    }
    remember()
  }
  function remember(){try{localStorage.setItem('novel-ui',JSON.stringify({view:ui.view,chapter:ui.chapter,board:ui.board,map:ui.map,calendar:ui.calendar,storyDate:StoryCalendar.date,storyLine:ui.storyLine,storyView:ui.storyView}))}catch{}}
  function addChapter(parentId=null){snapshot();const c={id:uid(),title:'',text:'',summary:'',parentId,links:[]};state.chapters.push(c);if(parentId)ui.collapsed.delete(parentId);ui.chapter=c.id;changed('chapters');go('write',c.id);setTimeout(()=>$('#chapter-title')?.focus(),20)}
  let findTimer;
  function writerChange(diff){
    tick();
    const day=dayKey();
    const stat=state.stats[day]||={added:0,removed:0,seconds:0};
    stat.added+=diff.added;
    stat.removed+=diff.removed;
    writingAt=Date.now();
    changed('text/'+Writer.chapter.id+'/'+day);
    status();
    if(ui.find)refreshMatches(false);
  }
  function findTools(){
    return `<div class="findbar" id="find-box" hidden>
      <div class="find-group">
        ${icon('search')}
        <input id="find-text" aria-label="查找" placeholder="查找" autocomplete="off">
        <small id="find-count" aria-live="polite"></small>
        ${button('上一个','find-prev','chevron','class="find-prev"')}
        ${button('下一个','find-next','chevron')}
      </div>
      <div class="find-group">
        <input id="replace-text" aria-label="替换" placeholder="替换" autocomplete="off">
        ${textButton('替换','replace-one')}${textButton('全部','replace-all')}
      </div>
      ${button('关闭','find','close')}
    </div>`;
  }
  function refreshMatches(move){
    clearTimeout(findTimer);
    if(!ui.find)return;
    const input=$('#find-text');
    if(!input)return;
    if(!input.value){Writer.clearFind();$('#find-count').textContent='';return;}
    findTimer=setTimeout(()=>{
      if(ui.find&&input.isConnected&&!Writer.view?.composing){
        if(move)Writer.find(input.value,false,false,true);
        else Writer.refreshFind(input.value);
      }
    },100);
  }
  function showFind(open){
    const box=$('#find-box');
    if(!box||!Writer.view)return;
    if(Preview.shown)Preview.set(false);
    box.hidden=!open;ui.find=open;
    const toggle=$('[data-pane="write"] [data-action="find"]');
    toggle?.setAttribute('aria-pressed',String(open));
    if(open){
      const input=$('#find-text'),selection=Writer.view.state.selection.main;
      if(!selection.empty&&selection.to-selection.from<100){
        const query=Writer.view.state.sliceDoc(selection.from,selection.to);
        if(!query.includes('\n'))input.value=query;
      }
      input.focus();input.select();refreshMatches(false);
    }else{
      clearTimeout(findTimer);Writer.clearFind();Writer.focus();
    }
    Writer.resize();
  }
  function renderWrite(){
    const c=activeChapter(),pane=view();
    if(!c){
      Writer.destroy();tools('');
      pane.innerHTML=`<div class="empty">${icon('pen')}${textButton('添加','chapter-add','plus')}</div>`;
      return;
    }
    const formats='<div class="format-tabs" role="group" aria-label="格式"><button data-format="source" class="active" aria-pressed="true">原文</button><button data-format="render" aria-pressed="false">渲染</button></div>';
    const fresh=!pane.querySelector('#writer');
    const switching=Writer.chapter!==c;
    if(fresh){
      tools(Composer.controls()+button('查找','find','search')+button('关联','context','link')+button('历史','history','history')+button('导出','export','download')+button('专注','focus','writing-focus'),formats);
      pane.innerHTML=`${findTools()}<div class="paper-wrap"><article class="paper">
        <input id="chapter-title" class="chapter-title" placeholder="标题" aria-label="标题">
        <div class="draft-surface"><i class="chapter-cue" aria-hidden="true"></i><div id="writer" class="writer-host"></div><div id="rendered" aria-label="渲染" tabindex="0" hidden></div></div>
      </article></div>`;
      $('#find-text').oninput=e=>{if(!e.isComposing)refreshMatches(true);};
      $('#find-box').addEventListener('keydown',e=>{
        if(e.isComposing||e.key!=='Enter'||!e.target.matches('input'))return;
        e.preventDefault();
        if(e.target.id==='replace-text')replaceText(false);
        else findNext(e.shiftKey);
      });
      $('#chapter-title').oninput=e=>{
        const chapter=Writer.chapter;
        Presence.note('chapters',chapter.id,'title');
        chapter.title=e.target.value;changed('chapters');chapterTree();
      };
      $('#chapter-title').onkeydown=e=>{
        if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(Preview.shown)Preview.set(false);Writer.focus();}
      };
    }
    const title=$('#chapter-title');
    if(title.value!==c.title)title.value=c.title||'';
    if($('#find-box').hidden===!!ui.find)$('#find-box').hidden=!ui.find;
    const context=pane.querySelector('.context-panel');
    if(ui.context){
      if(context){UI.stopSurface(context);context.outerHTML=contextHTML(c,true);}
      else pane.insertAdjacentHTML('beforeend',contextHTML(c));
      if(!context||context.inert)UI.openSurface(pane.querySelector('.context-panel'));
    }else if(context)UI.closeSurface(context);
    for(const action of ['context','find']){
      pane.closest('.dock-pane').querySelector('[data-action="'+action+'"]')?.setAttribute('aria-pressed',String(ui[action]));
    }
    Writer.mount($('#writer'),c,{change:writerChange,blur:()=>{tick();writingAt=0;}});
    if(fresh||switching){
      Composer.mount();
      Preview.mount();
      if(ui.find)refreshMatches(false);
    }
    Writer.resize();
  }
  function changeChapter(step){
    const at=treeRowsById.get(ui.chapter)?.visibleIndex;
    const next=visibleChapters[at+step];
    if(!next)return;
    browse('write',next.item.id);
  }
  function contextHTML(c,refresh=false){const refs=references(c);return `<aside class="context-panel${refresh?' panel-updated':''}"><div class="context-panel-head"><span>关联</span>${button('添加','link-chapter','plus')}</div>${refs.map(r=>`<button class="list-option" data-ref-kind="${r.kind}" data-ref-id="${r.item.id}">${icon(kindIcon[r.kind])}<span>${esc(name(r.item))}</span></button>`).join('')}${c.summary?`<div class="outline-note">${esc(c.summary)}</div>`:''}</aside>`}
  function outlineInput(id,field){
    outlineWindow?.reveal(id);
    return document.querySelector('[data-'+(field==='summary'?'summary':'title')+'-id="'+CSS.escape(id)+'"]');
  }
  function renderOutline(){tools(button('分组','chapter-group','folder')+button('缩进','chapter-indent','indent')+button('提升','chapter-outdent','outdent')+button('子章','chapter-child','plus')+textButton('添加','chapter-add','plus'));$('#view-count').textContent=state.chapters.length;
    outlineWindow?.destroy();outlineWindow=null;
    const pane=view();
    pane.innerHTML='<div class="content"><div class="outline-list"></div></div>';
    const list=pane.querySelector('.outline-list');
    if(!state.chapters.length){list.innerHTML='<div class="empty">'+icon('list')+'</div>';return;}
    outlineWindow=chapterList(list,pane,tree(state.chapters),({item:c,depth})=>`<div class="outline-row ${c.id===ui.chapter?'active':''}" draggable="true" data-outline="${c.id}" data-level="${depth+1}" style="--depth:${Math.min(12,depth)}"><button type="button" class="grip" data-branch="${c.id}" title="第 ${depth+1} 层" aria-label="层级">${icon(c.group?"folder":"grip")}</button><div class="outline-info"><input class="outline-title" data-title-id="${c.id}" placeholder="标题" aria-label="标题" value="${esc(c.title)}"><textarea class="outline-summary" data-summary-id="${c.id}" rows="1" placeholder="梗概" aria-label="梗概">${esc(c.summary)}</textarea></div><span class="outline-count">${Writer.count(c)} 字</span>${button('正文','open-chapter','pen',`data-id="${c.id}"`)}${button('删除','delete-chapter','trash',`data-id="${c.id}"`)}</div>`);
  }
  function renderPeople(query=''){tools(textButton('添加','person-add','plus'),'<label class="search-field toolbar-search">'+icon('search')+'<input id="person-search" placeholder="搜索" aria-label="搜索" value="'+esc(query)+'"></label>');$('#view-count').textContent=state.people.length;view().innerHTML='<div class="content"><div class="cards" id="person-cards">'+peopleCards(query)+'</div></div>';$('#person-search').oninput=e=>$('#person-cards').innerHTML=peopleCards(e.target.value)}
  function peopleCards(query){const people=state.people.filter(p=>(name(p)+' '+p.body+' '+(p.fields||[]).map(f=>f.key+f.value).join(' ')).toLowerCase().includes(query.toLowerCase()));return people.map(p=>'<article class="person-card" data-person="'+p.id+'" tabindex="0"><div class="avatar">'+(p.image?'<img src="'+esc(p.image)+'" alt="">':icon('person'))+'</div><h3>'+esc(name(p))+'</h3><p>'+esc(p.body||p.fields?.[0]?.value||'')+'</p></article>').join('')||'<div class="empty">'+icon(query?'search':'person')+'</div>'}
  const filterScroll=new Map();
  function filterQueue(next) {
    const pane=view();
    const atBottom=pane.scrollTop>0&&pane.scrollHeight-pane.clientHeight-pane.scrollTop<2;
    filterScroll.set(ui.filter,atBottom?Infinity:pane.scrollTop);
    ui.filter=next;
    renderQueue();
    const top=filterScroll.get(next)||0;
    pane.scrollTop=top===Infinity?pane.scrollHeight:top;
    const selected=pane.closest('.dock-pane').querySelector('.queue-filters .active');
    selected?.focus({preventScroll:true});
  }
  // Reserve only provably single-line rows. Variable titles/links need their
  // natural height or restoring a filter will move the reading position.
  function rowSize(q) {
    const short=text=>text.length<=12&&!/[\r\n\t]/.test(text);
    return !(q.links?.length)&&short(name(q))&&short(q.body||'') ? (q.body?'two':'one') : 'auto';
  }
  const queueRow=q=>`<div class="queue-row ${q.done?'done':''}" draggable="true" data-queue-row="${q.id}" data-row-size="${rowSize(q)}"><span class="grip">${icon('grip')}</span><button class="queue-check" aria-pressed="${q.done}" data-check="${q.id}" aria-label="${q.done?'重开':'完成'}">${q.done?icon('check'):''}</button><div class="queue-body" tabindex="0" role="button" data-queue-edit="${q.id}"><div class="queue-title">${esc(name(q))}</div>${q.body?`<p>${esc(q.body)}</p>`:''}${chips(q)}</div>${button('删除','delete-queue','trash',`data-id="${q.id}"`)}</div>`;
  function updateQueueRecord(q,append=false) {
    const pane=$('[data-pane="queue"]');
    const rows=pane?.querySelector('.queue-list');
    if(!rows||!state.queue.includes(q))return false;
    if(ui.filter!=='all' && q.done!==(ui.filter==='done'))return false;
    if(append){
      rows.insertAdjacentHTML('beforeend',queueRow(q));
      pane.querySelector('.queue-count').textContent=rows.childElementCount;
    }else{
      const body=rows.querySelector('[data-queue-edit="'+CSS.escape(q.id)+'"]');
      if(!body)return false;
      body.parentElement.dataset.rowSize=rowSize(q);
      body.innerHTML='<div class="queue-title">'+esc(name(q))+'</div>'+(q.body?'<p>'+esc(q.body)+'</p>':'')+chips(q);
    }
    return true;
  }
  function renderQueue(){const items=state.queue.filter(q=>ui.filter==='all'||q.done===(ui.filter==='done'));$('#view-count').textContent='';tools(textButton('添加','queue-add','plus'),'<div class="queue-filter-group"><div class="queue-filters" role="group" aria-label="状态">'+[['pending','待办'],['done','完成'],['all','全部']].map(([id,n])=>'<button class="'+(ui.filter===id?'active':'')+'" data-queue-filter="'+id+'" aria-pressed="'+(ui.filter===id)+'">'+n+'</button>').join('')+'</div><span class="queue-count" aria-label="数量">'+items.length+'</span></div>');view().innerHTML=`<div class="content queue-content">${items.length?`<div class="queue-list${items.length>150?' many-rows':''}">${items.map(queueRow).join('')}</div>`:`<div class="empty">${icon('queue')}</div>`}</div>`}
  function renderCalendar(){const modes='<div class="segmented"><button data-calendar="record" class="'+(ui.calendar==='record'?'active':'')+'">记录</button><button data-calendar="story" class="'+(ui.calendar==='story'?'active':'')+'">故事</button></div>';
    const yearControl='<div class="year-control">'+button('上年','year-prev','left')+'<span>'+ui.year+'</span>'+button('下年','year-next','chevron')+'</div>';
    const metrics='<div class="segmented"><button data-metric="words" class="'+(ui.metric==='words'?'active':'')+'">字数</button><button data-metric="time" class="'+(ui.metric==='time'?'active':'')+'">时长</button></div>';
    if(ui.calendar==='story'){
      tools('',StoryCalendar.controls(modes));
      StoryCalendar.render();
      return;
    }
    tools(metrics,modes+yearControl);
    const year=ui.year;const yearly=Object.entries(state.stats).filter(([d])=>d.startsWith(year+'-'));const words=yearly.reduce((n,[,s])=>n+s.added-s.removed,0),seconds=yearly.reduce((n,[,s])=>n+s.seconds,0);const selected=state.stats[ui.date]||{added:0,removed:0,seconds:0};
    view().innerHTML=`<div class="calendar-content"><div class="metrics"><div><div class="metric-label">字数</div><div class="metric-value">${words.toLocaleString()}<small>字</small></div></div><div><div class="metric-label">时长</div><div class="metric-value">${Math.floor(seconds/3600)}<small>小时</small> ${Math.floor(seconds/60)%60}<small>分钟</small></div></div></div><div class="heat-panel"><div class="heatmap">${heatmap(year)}</div><div class="heat-legend"><span>少</span>${['#f0f2f3','#dce9d9','#a8c9a6','#77aa81','#4a7c5d'].map(c=>`<i style="background:${c}"></i>`).join('')}<span>多</span></div></div><div class="day-detail"><strong>${ui.date.replaceAll('-',' · ')}</strong><span>${(selected.added-selected.removed).toLocaleString()} 字</span><span>${time(selected.seconds)}</span></div></div>`;
    view().querySelectorAll('[data-day]').forEach(el=>{el.onmouseenter=()=>heatTip(el);el.onfocus=()=>heatTip(el);el.onmouseleave=()=>$('#heat-tip').hidden=true;el.onblur=()=>$('#heat-tip').hidden=true});
  }
  function heatmap(year){const start=new Date(year,0,1),end=new Date(year,11,31);const base=new Date(year,0,1-start.getDay());let html='<span></span>'+['日','一','二','三','四','五','六'].map(x=>`<span class="heat-label">${x}</span>`).join('');const max=Math.max(1,...Object.entries(state.stats).filter(([d])=>d.startsWith(year+'-')).map(([,s])=>ui.metric==='time'?s.seconds:Math.max(0,s.added-s.removed)));const weeks=Math.ceil((Math.round((end-base)/86400000)+1)/7);let month=-1;
    for(let w=0;w<weeks;w++){let label='';for(let i=0;i<7;i++){const d=new Date(base);d.setDate(base.getDate()+w*7+i);if(d.getFullYear()===year&&d.getDate()===1&&d.getMonth()!==month){month=d.getMonth();label=month+1+'月'}}html+=`<span class="heat-label">${label}</span>`;for(let i=0;i<7;i++){const d=new Date(base);d.setDate(base.getDate()+w*7+i);if(d.getFullYear()!==year){html+='<span></span>';continue}const k=dayKey(d),s=state.stats[k]||{added:0,removed:0,seconds:0},v=ui.metric==='time'?s.seconds:Math.max(0,s.added-s.removed);const level=v?Math.min(4,Math.max(1,Math.ceil(v/max*4))):0;html+=`<button class="heat-cell ${k===ui.date?'selected':''} ${k>dayKey()?'future':''}" data-day="${k}" data-level="${level}" aria-label="${k} ${s.added-s.removed} 字 ${Math.floor(s.seconds/60)} 分钟"></button>`}}return html}
  function heatTip(el){const k=el.dataset.day,s=state.stats[k]||{added:0,removed:0,seconds:0},tip=$('#heat-tip'),r=el.getBoundingClientRect();tip.innerHTML=`${k}<br>${s.added-s.removed} 字　${time(s.seconds)}`;tip.hidden=false;tip.style.left=Math.min(window.innerWidth-205,r.left-40)+'px';tip.style.top=Math.max(40,r.top-70)+'px'}
  function references(obj){return (obj.links||[]).map(l=>({kind:l.kind,item:l.kind==='story'?StoryCalendar.find(l.id):state[l.kind]?.find(x=>x.id===l.id)})).filter(x=>x.item)}
  function chips(obj){return `<div class="links">${references(obj).map(r=>`<button class="link-chip" data-ref-kind="${r.kind}" data-ref-id="${r.item.id}">${icon(kindIcon[r.kind])}<span>${esc(name(r.item))}</span></button>`).join('')}</div>`}
  function jump(kind,id,occurrence){if(kind==='chapters')go('write',id);if(kind==='people'){go('people');editItem('people',id)}if(kind==='queue'){go('queue');editItem('queue',id)}if(kind==='story'){
      const row=StoryCalendar.find(id);
      if(!StoryCalendar.locate(row,occurrence))return;
      ui.calendar='story';
      if(ui.view!=='calendar'||!document.querySelector('[data-pane="calendar"] .story-calendar'))go('calendar');
      StoryCalendar.editScope(row,occurrence,(record,series)=>editItem('story',record.id,series?record:null,series));
    }if(kind==='boards'){ui.board=id;go('graph')}if(kind==='maps'){ui.map=id;go('maps')}}
  let returnTo,focusTask,draftGuard,releaseDialog,handoff,detail;
  function dialogHTML(title,body,footer,wide){
    return `<section class="modal ${wide?'wide':''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header class="modal-head"><span>${esc(title)}</span>${button('关闭','modal-close','close')}</header><div class="modal-body">${body}</div>${footer?`<footer class="modal-footer">${footer}</footer>`:''}</section>`;
  }
  function bindDialog(dialog,rect){
    Controls.mount(dialog);
    releaseDialog=UI.watchDialog(dialog,rect);
    focusTask=requestAnimationFrame(()=>{
      if(!UI.live(dialog)||dialog.contains(document.activeElement))return;
      const field=dialog.querySelector('#item-title,#branch-name,#profile-name,#global-search,#link-search,.modal-search')||
        dialog.querySelector('.modal-body input:not([type=hidden],[type=checkbox],[type=range],[hidden],[disabled]),.modal-body textarea')||
        dialog.querySelector('.modal-head button');
      field?.focus({preventScroll:true});
      if(field?.closest('.modal-body')&&innerHeight<520)field.scrollIntoView({block:'nearest'});
    });
  }
  function modal(title,body,footer='',wide=false){
    dismissOpening();
    UI.closeMenu();
    const opener=returnTo||handoff?.opener||document.activeElement;
    closeModal(false);
    returnTo=opener;
    const previous=handoff;
    handoff=null;
    const backdrop=previous?.backdrop||document.createElement('div');
    let from;
    if(!previous){
      backdrop.className='modal-backdrop';
      backdrop.addEventListener('mousedown',e=>{
        if(e.target===backdrop){e.preventDefault();closeModal();}
      });
      $('#modal-root').append(backdrop);
    }else{
      from=UI.stopSurface(previous.dialog,previous.closing);
      backdrop.inert=false;
    }
    // Transfer the live backdrop. A switch only changes the dimensions, and a
    // rapid reopen reverses the previous exit instead of fading from zero.
    backdrop.innerHTML=dialogHTML(title,body,footer,wide);
    const dialog=backdrop.firstElementChild;
    bindDialog(dialog,previous?.rect);
    if(!previous||from)UI.openSurface(dialog,{veil:backdrop,from});
  }
  // A nested editor can return to the exact same form, including unsaved
  // values, pending model changes and scroll position. Only one page is active.
  function detailModal(title,body,footer){
    const parent=$('#modal-root .modal');
    if(!parent||!releaseDialog||detail||draftGuard||modalCleanup)return modal(title,body,footer);
    UI.closeMenu();Controls.close();cancelAnimationFrame(focusTask);
    const backdrop=parent.parentElement,rect=releaseDialog();
    UI.stopSurface(parent);
    detail={parent,focus:document.activeElement,scroll:parent.querySelector('.modal-body').scrollTop};
    parent.inert=true;parent.hidden=true;
    parent.classList.replace('modal','parked-dialog');
    backdrop.insertAdjacentHTML('afterbegin',dialogHTML(title,body,footer,false));
    bindDialog(backdrop.firstElementChild,rect);
  }
  function closeModal(restore=true){
    const dialog=$('#modal-root .modal');
    if(!dialog||!releaseDialog)return true;
    if(restore&&dialog.querySelector('.settings-workspace')&&Settings.guard())return false;
    if(restore&&draftGuard?.())return false;
    draftGuard=null;
    Controls.close();cancelAnimationFrame(focusTask);
    if(restore&&detail){
      const {parent,focus,scroll}=detail;detail=null;
      const rect=releaseDialog();
      dialog.remove();
      parent.classList.replace('parked-dialog','modal');parent.inert=false;parent.hidden=false;
      parent.querySelector('.modal-body').scrollTop=scroll;
      releaseDialog=UI.watchDialog(parent,rect);
      if(focus?.isConnected)focus.focus({preventScroll:true});
      return true;
    }
    detail=null;
    const opener=returnTo;returnTo=null;
    const {recordId:id,recordKind:kind}=dialog.dataset;
    const pane=kind?view():null;
    const scroll=pane?.scrollTop;
    for(const page of dialog.parentElement.querySelectorAll('.settings-workspace'))page.dispatchEvent(new Event('dispose'));
    const previous={backdrop:dialog.parentElement,rect:releaseDialog(),opener,dialog,closing:false};
    releaseDialog=null;
    if(modalCleanup){const fn=modalCleanup;modalCleanup=null;fn();}
    if(pane?.isConnected)pane.scrollTop=scroll;
    previous.backdrop.inert=true;
    // Some actions close then reopen (including a draft's queued return).
    // Wait for the handoff before starting an exit or moving focus.
    handoff=previous;
    queueMicrotask(()=>{
      if(handoff!==previous)return;
      previous.closing=true;
      const rect=previous.rect;
      if(rect){
        dialog.style.width=rect.width+'px';dialog.style.height=rect.height+'px';
      }
      UI.closeSurface(dialog,()=>{
        if(handoff!==previous)return;
        handoff=null;
        previous.backdrop.remove();
      },{veil:previous.backdrop});
      if(!restore||document.activeElement!==document.body&&!dialog.contains(document.activeElement))return;
      let target=opener?.isConnected&&opener!==document.body?opener:null;
      if(!target&&kind){
        const [key,action]={queue:['queue-edit','queue-add'],people:['person','person-add'],story:['story-tag','story-add']}[kind];
        target=(id&&$('[data-'+key+'="'+CSS.escape(id)+'"]'))||$('[data-action="'+action+'"]');
      }
      target?.focus({preventScroll:true});
    });
    return true;
  }
  function protectStoryDraft(obj,series){
    const dialog=$('.modal');
    const initial=JSON.stringify(obj);
    draftGuard=()=>{
      if(!dialog.isConnected||(!obj.title&&!obj.body&&!obj.links?.length&&!obj.fields?.length&&JSON.stringify(obj)===initial))return false;
      if(series&&JSON.stringify(obj)===initial)return false;
      const footer=dialog.querySelector('.modal-footer');
      if(!footer.querySelector('#story-discard')){
        const bar=document.createElement('div');
        bar.className='story-unsaved';
        bar.innerHTML='<strong>尚未保存</strong><button class="button" id="story-discard">放弃更改</button><button class="button" id="story-continue">继续编辑</button>';
        UI.resizeHeight(footer,()=>footer.prepend(bar));
        bar.querySelector('#story-discard').onclick=()=>{draftGuard=null;closeModal();};
        bar.querySelector('#story-continue').onclick=()=>{UI.resizeHeight(footer,()=>bar.remove());$('#item-title').focus({preventScroll:true});};
        bar.querySelector('#story-continue').focus();
      }
      return true;
    };
  }
  function editItem(kind,id,draft,series){
    const story=kind==='story';
    const obj=draft||(story?StoryCalendar.find(id):state[kind].find(x=>x.id===id));
    if(!obj)return;
    const occurrence=StoryCalendar.date;
    const label=story?(obj.type==='holiday'?'节日':'事件'):{people:'人物',queue:'队列'}[kind];
    const dirty=()=>{if(!draft)changed(story?'story/'+id:kind);};
    modal(label,`${kind==='people'?`<button class="avatar modal-avatar" id="avatar-upload" aria-label="图片">${obj.image?`<img src="${esc(obj.image)}" alt="">`:icon('person')}</button>`:''}${story?StoryCalendar.editorFields(obj,!!series):''}<input id="item-title" class="modal-title-input" placeholder="${story?'标题':'名称'}" aria-label="${story?'标题':'名称'}" value="${esc(obj.title||obj.name)}"><textarea id="item-body" class="modal-text" placeholder="文字" aria-label="文字">${esc(obj.body)}</textarea><div id="custom-fields" class="custom-fields"></div><div class="modal-inline-actions">${textButton('字段','field-add','plus')}${textButton('关联','item-links','link')}</div><div id="item-links">${chips(obj)}</div>`,
      draft?textButton('取消','modal-close')+textButton('保存','story-save','check'):
        button('删除','item-delete','trash')+textButton('完成','modal-close','check'));
    if(!draft)$('.modal').dataset.recordId=id;
    $('.modal').dataset.recordKind=kind;
    if(!draft)$('.modal').addEventListener('input',e=>Presence.note(kind,id,e.target.id||'field'));
    if(story){
      StoryCalendar.bindEditor(obj,dirty,!!series,!!draft);
      if(draft)protectStoryDraft(obj,series);
    }
    const redrawFields=()=>syncFields(obj);redrawFields();
    $('#item-title').oninput=e=>{obj[kind==='people'?'name':'title']=e.target.value;dirty();};
    $('#item-body').oninput=e=>{obj.body=e.target.value;dirty();};
    if(kind==='people')$('#avatar-upload').onclick=async()=>{try{const f=await N.file('image/png,image/jpeg,image/webp,image/svg+xml');if(!f)return;obj.image=await N.imageData(f);changed(kind);$('#avatar-upload').innerHTML=`<img src="${esc(obj.image)}" alt="">`}catch(e){toast(e.message)}};
    $('.modal').addEventListener('input',e=>{
      const input=e.target;
      const index=input.dataset.fieldKey??input.dataset.fieldValue;
      if(index==null)return;
      const field=obj.fields?.[Number(index)];
      if(!field||field!==input.closest('.custom-field')?.field){redrawFields();return;}
      field[input.dataset.fieldKey!=null?'key':'value']=input.value;
      dirty();
    });
    $('.modal').addEventListener('click',e=>{const t=e.target.closest('button');if(!t)return;if(t.dataset.fieldRemove!==undefined){const index=+t.dataset.fieldRemove;obj.fields.splice(index,1);dirty();UI.resizeHeight($('.modal-body'),redrawFields);($('#custom-fields [data-field-key="'+Math.min(index,obj.fields.length-1)+'"]')||$('[data-action="field-add"]'))?.focus()}if(t.dataset.action==='field-add'){(obj.fields??=[]).push({id:uid(),key:'',value:''});dirty();UI.resizeHeight($('.modal-body'),redrawFields);$('#custom-fields .custom-field:last-child input').focus()}if(t.dataset.action==='item-delete'){
        modalCleanup=null;closeModal();
        if(story)StoryCalendar.removeRecord(id,occurrence);else remove(kind,id);
      }
      if(t.dataset.action==='item-links'){modalCleanup=null;linkPicker(obj,()=>editItem(kind,id,draft,series),draft);}
      if(t.dataset.action==='story-save'&&draft){
        const guard=draftGuard;
        draftGuard=null;
        StoryCalendar.saveNew(obj,occurrence,series);
        if(t.isConnected)draftGuard=guard;
      }
    });
    if(!draft)modalCleanup=()=>{
      if(story)StoryCalendar.finish(obj,occurrence);
      else if(kind!=='queue'||!updateQueueRecord(obj))render();
    };
  }
  function addItem(kind,holiday=false){
    if(kind==='story'){
      const event=StoryCalendar.draft(holiday);
      editItem(kind,event.id,event);
      return;
    }
    const obj={id:uid(),[kind==='people'?'name':'title']:'',body:'',fields:[],links:[]};const switchFilter=kind==='queue'&&ui.filter==='done';if(kind==='queue'){obj.done=false;if(switchFilter)ui.filter='pending';}state[kind].push(obj);changed(kind);if(kind!=='queue'||switchFilter||!updateQueueRecord(obj,true))render();editItem(kind,obj.id)}
  function linkPicker(obj,back,draft=false){
    modal('关联','<input class="modal-search" id="link-search" placeholder="搜索" aria-label="搜索"><div id="link-results"></div>',
      textButton('完成','links-done','check'));
    const input=$('#link-search'),results=$('#link-results');
    const sourceKinds=['chapters','people','queue','story','boards','maps'];
    const owner=draft?null:sourceKinds.find(k=>state[k].includes(obj));
    const catalogue=()=>sourceKinds.flatMap(kind=>
      state[kind].filter(item=>item.id!==obj.id&&!(kind==='story'&&StoryCalendar.isCalendar(item))).map(item=>({kind,item})));
    let page=0,all=catalogue(),filtered=all,previous;
    const draw=()=>{
      page=Math.max(0,Math.min(page,Math.ceil(filtered.length/60)-1));
      const from=page*60;
      const html=filtered.slice(from,from+60).map(({kind,item})=>{
        const selected=!!obj.links?.some(l=>l.id===item.id&&l.kind===kind);
        return '<button class="list-option" aria-pressed="'+selected+'" data-pick-kind="'+kind+'" data-pick-id="'+esc(item.id)+'">'+icon(kindIcon[kind])+
          '<span>'+esc(name(item))+'</span>'+(selected?icon('check','check-mark'):'')+'</button>';
      }).join('')+(filtered.length>60?'<div class="story-pages"><button data-part="-1" aria-label="上一页"'+(page?'':' disabled')+'>'+icon('left')+
        '</button><span>'+(page+1)+' / '+Math.ceil(filtered.length/60)+'</span><button data-part="1" aria-label="下一页"'+
        (from+60>=filtered.length?' disabled':'')+'>'+icon('chevron')+'</button></div>':'');
      if(html===previous)return;
      const focused=results.contains(document.activeElement)&&document.activeElement.dataset.pickId;
      results.innerHTML=previous=html;
      if(focused)results.querySelector('[data-pick-id="'+CSS.escape(focused)+'"]')?.focus({preventScroll:true});
    };
    function filter(){
      const term=input.value.toLowerCase();
      filtered=term?all.filter(({item})=>name(item).toLowerCase().includes(term)):all;
      draw();
    }
    input.oninput=()=>{page=0;filter();};
    results.refreshLinks=kinds=>{
      if(!sourceKinds.some(kind=>kinds.has(kind))&&!kinds.has('pins'))return;
      if(!draft){
        const current=owner?state[owner].find(r=>r.id===obj.id):state.maps.flatMap(m=>m.pins).find(r=>r.id===obj.id);
        if(!current){closeModal();toast('条目已移除');return;}
        obj=current;
      }
      all=catalogue();filter();
    };
    draw();
    if(draft)modalCleanup=()=>queueMicrotask(()=>{if(!releaseDialog)back?.();});
    $('.modal').addEventListener('click',e=>{
      const t=e.target.closest('button');if(!t)return;
      if(t.dataset.part){
        page+=Number(t.dataset.part);draw();$('.modal-body').scrollTop=0;
      }else if(t.dataset.pickId){
        obj.links||=[];
        const i=obj.links.findIndex(l=>l.id===t.dataset.pickId&&l.kind===t.dataset.pickKind);
        if(t.getAttribute('aria-pressed')==='true'){
          if(i>=0)obj.links.splice(i,1);
        }else if(i<0)obj.links.push({kind:t.dataset.pickKind,id:t.dataset.pickId});
        if(!draft)changed();
        draw();
      }else if(t.dataset.action==='links-done'){
        modalCleanup=null;closeModal();back?.();
      }
    });
  }
  function remove(kind,id){const branch=kind==='chapters'?descendants(state.chapters,id):null;const items=state[kind].filter(x=>branch?branch.has(x.id):x.id===id);if(!items.length)return;if(kind==='chapters')snapshot(state.chapters.find(c=>c.id===id),true);state.trash.push({id:uid(),kind,items:structuredClone(items),at:Date.now()});const ids=new Set(items.map(x=>x.id));state[kind]=state[kind].filter(x=>!ids.has(x.id));if(kind==='chapters'&&ids.has(ui.chapter))ui.chapter=state.chapters[0]?.id;changed();if(kind==='chapters'&&Dock.mounted.includes('write')&&ui.view!=='write')renderPane('write');render();toast('已移除')}
  function showTrash(){modal('回收',state.trash.slice().reverse().map(t=>`<div class="list-option"><span>${esc(name(t.items[0]))}${t.conflict?' · 冲突副本':''}</span><small>${new Date(t.at).toLocaleDateString()}</small>${button('恢复','trash-restore','restore',`data-id="${t.id}"`)}</div>`).join('')||`<div class="empty">${icon('trash')}</div>`);$('.modal').addEventListener('click',e=>{const b=e.target.closest('[data-action="trash-restore"]');if(!b)return;const i=state.trash.findIndex(x=>x.id===b.dataset.id),t=state.trash[i];if(!t)return;const copy=Collaboration.restoreItems(state,t,uid);state.trash.splice(i,1);changed();render();showTrash();toast(copy?'已恢复为副本':'已恢复')})}
  function showHistory(){snapshot(activeChapter(),true);const c=activeChapter();const rows=state.versions.filter(v=>v.chapterId===c?.id).reverse();modal('历史',rows.map(v=>`<button class="list-option" data-version="${v.id}">${icon('history')}<span>${new Date(v.at).toLocaleString()}</span><small>${count(v.text)} 字</small></button>`).join('')||`<div class="empty">${icon('history')}</div>`);$('.modal').addEventListener('click',e=>{const b=e.target.closest('[data-version]');if(!b)return;const v=state.versions.find(x=>x.id===b.dataset.version);if(!v){toast('记录已更新');showHistory();return;}modal('历史',`<div>${esc(v.title)}</div><div class="version-text">${esc(v.text)}</div>`,textButton('返回','history')+textButton('恢复','version-restore','restore'));modalCleanup=Shelf.historyPictures($('.version-text'),v.text);$('[data-action="version-restore"]').onclick=()=>{const c=state.chapters.find(x=>x.id===v.chapterId);if(!c)return;const saved=Settings.restoreVersion(state,c,v);
      if(saved===null){toast('当前稿超出历史容量，请先调高上限');return;}
      if(saved)changed('versions');changed('chapters');closeModal();go('write',c.id);renderPane('write');chapterTree();toast('已恢复')}})}
  async function exportFile(content,filename,type){if(window.desktop){const ok=await desktop.export({content,filename,type});if(ok)toast('已导出');return ok}N.download(content,filename,type==='json'?'application/json':'text/plain');return true}
  const filename=()=> (state.title||'未命名').replace(/[<>:"/\\|?*]/g,'_');
  function backup(){settings('backup');}
  function exportModal(){modal('导出',`<div class="export-options">${textButton('文本','export-txt','file')}${textButton('Markdown','export-md','file')}${textButton('备份','backup','backup')}</div>`);for(const type of ['txt','md'])$(`[data-action="export-${type}"]`).onclick=()=>{const content=tree(state.chapters).map(({item:c,depth})=>(type==='md'?'#'.repeat(Math.min(6,depth+1))+' ':'')+(c.title||'')+'\n\n'+c.text).join('\n\n');exportFile(content,filename()+'.'+type,type)}}
  async function importBackup(file){
    const f=file instanceof File?file:await N.file('.qbook,.json,.json.gz');
    if(!f)return;
    try{
      const {book,omitted}=await Settings.readBackup(f);
      const incoming=Store.validate(book);
      if(incoming.chapters.some(c=>typeof c.text!=='string'))throw Error('正文无效');
      const notice=omitted.length?'<p class="backup-omitted">'+'未包含'+' · '+esc(Settings.omitted(omitted,incoming))+'</p>':'';
      modal('导入','<div>'+esc(incoming.title||'未命名')+'</div><p class="outline-summary">'+incoming.chapters.length+' 章 · '+incoming.people.length+' 人物</p>'+notice+
        '<p class="backup-import-warning">导入将替换当前作品</p>',textButton('取消','modal-close')+textButton('导入','confirm-import','download'));
      $('[data-action="confirm-import"]').onclick=async e=>{
        const accept=e.currentTarget;
        if(accept.disabled)return;
        accept.disabled=true;
        try{
          await Collaboration.leave();await flush();await Store.recover(state);
          if(!UI.live(accept))return;
          Preferences.applyBook(incoming);
          const prior=state;
          state=incoming;Settings.loaded(state);
          try{changed();await flush();}
          catch(error){
            // Keep the visible book and the pending retry on the same state.
            state=prior;changed();throw error;
          }
          ui.chapter=state.chapters[0]?.id;ui.board=state.boards[0]?.id;ui.map=state.maps[0]?.id;
          $('#work-title').value=state.title;applyPrefs();closeModal();Dock.reset();go('write');toast('已导入');
        }catch(e){toast(e.message)}finally{accept.disabled=false;}
      };
    }catch(e){toast(e.message)}
  }
  async function importText(){const f=await N.file('.txt,.md');if(!f)return;const text=(await f.text()).replace(/\r\n?/g,'\n');state.chapters.push({id:uid(),title:f.name.replace(/\.(txt|md)$/i,''),text,summary:'',parentId:null,links:[]});ui.chapter=state.chapters.at(-1).id;changed('chapters');closeModal();go('write',ui.chapter)}
  function settings(section){
    Settings.open(typeof section==='string'?section:'general',fillFonts);
  }
  function search(){
    modal('搜索','<input id="global-search" class="modal-search" placeholder="搜索" aria-label="搜索" autocomplete="off"><div id="search-results"></div>','',true);
    const field=$('#global-search'),list=$('#search-results');
    let cursor=-1,task=0,delay=0;
    function openResult(button){
      if(!button)return;
      const {searchKind:kind,searchId:id,offset,length}=button.dataset;
      closeModal();
      jump(kind,id);
      if(kind==='chapters'&&offset!==undefined){
        if(Preview.shown)Preview.set(false);
        Writer.jumpTo(Number(offset),Number(offset)+Number(length));
      }
    }
    function highlight(index){
      if(!list.children.length)return;
      list.children[cursor]?.classList.remove('chosen');
      cursor=(index+list.children.length)%list.children.length;
      const button=list.children[cursor];
      button.classList.add('chosen');
      button.scrollIntoView({block:'nearest'});
    }
    function scan(query){
      const records=['chapters','people','queue','story','boards','maps'].flatMap(kind=>state[kind].map(item=>({kind,item})));
      // Use literal matching so punctuation in a manuscript stays literal.
      const lower=query.toLowerCase();
      const searchText=value=>{
        if(typeof value!=='string'||!value)return -1;
        const direct=value.indexOf(query);
        if(direct>=0||query.toUpperCase()===lower)return direct;
        return value.toLowerCase().indexOf(lower);
      };
      let index=0;
      function step(){
        if(!UI.live(field))return;
        const start=performance.now();
        const fragment=document.createDocumentFragment();
        while(index<records.length&&list.children.length+fragment.childElementCount<100){
          const {kind,item}=records[index++];
          if(kind==='story'&&StoryCalendar.isCalendar(item))continue;
          const raw=item.text||item.body||'';
          const text=kind==='chapters'&&raw.includes('\r')?raw.replace(/\r\n?/g,'\n'):raw;
          const offset=searchText(text);
          const hit=offset>=0||searchText(name(item))>=0||searchText(item.summary)>=0||
            item.fields?.some(f=>searchText(f.key)>=0||searchText(f.value)>=0)||
            item.nodes?.some(n=>searchText(n.text)>=0)||item.pins?.some(pin=>searchText(pin.name)>=0);
          if(hit){
            const button=document.createElement('button');
            button.className='list-option search-result';button.dataset.searchKind=kind;button.dataset.searchId=item.id;
            button.innerHTML=icon(kindIcon[kind])+'<span>'+esc(name(item))+'</span>';
            if(offset>=0){
              const preview=document.createElement('small');
              const from=Math.max(0,offset-16),to=offset+query.length;
              preview.innerHTML=(from?'…':'')+esc(text.slice(from,offset))+'<mark>'+esc(text.slice(offset,to))+'</mark>'+esc(text.slice(to,to+34));
              button.lastChild.append(preview);
              if(kind==='chapters'){button.dataset.offset=offset;button.dataset.length=query.length;}
            }
            fragment.append(button);
          }
          if(performance.now()-start>=5)break;
        }
        list.append(fragment);
        if(cursor<0&&list.children.length)highlight(0);
        if(index<records.length&&list.children.length<100)task=requestAnimationFrame(step);
        else if(!list.children.length)list.textContent='无结果';
      }
      step();
    }
    field.oninput=e=>{
      cancelAnimationFrame(task);clearTimeout(delay);list.replaceChildren();cursor=-1;
      const query=field.value.trim();
      if(query&&!e.isComposing)delay=setTimeout(()=>scan(query),80);
    };
    field.onkeydown=e=>{
      if(e.isComposing)return;
      if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();highlight(cursor+(e.key==='ArrowDown'?1:-1));}
      if(e.key==='Enter'){
        e.preventDefault();
        if(cursor<0&&field.value.trim()){
          clearTimeout(delay);cancelAnimationFrame(task);list.replaceChildren();
          scan(field.value.trim());
        }
        openResult(list.children[cursor]);
      }
    };
    list.onclick=e=>openResult(e.target.closest('[data-search-id]'));
    modalCleanup=()=>{clearTimeout(delay);cancelAnimationFrame(task);};
  }
  function findNext(back=false){
    clearTimeout(findTimer);
    const q=$('#find-text')?.value;
    if(q)Writer.find(q,back,false);
  }
  function replaceText(all){const q=$('#find-text')?.value;if(!q)return;if(Preview.shown)Preview.set(false);snapshot(activeChapter(),true,true);Writer.replace(q,$('#replace-text')?.value||'',all)}
  const actions={
    'chapter-add':()=>addChapter(),'chapter-child':()=>addChapter(ui.chapter||null),'chapter-group':()=>Structure.group(ui.chapter),
    'chapter-indent':()=>Structure.change(ui.chapter,'in'),'chapter-outdent':()=>Structure.change(ui.chapter,'out'),
    'tree-toggle':b=>{ui.collapsed.has(b.dataset.id)?ui.collapsed.delete(b.dataset.id):ui.collapsed.add(b.dataset.id);chapterTree()},'open-chapter':b=>browse('write',b.dataset.id),'delete-chapter':b=>remove('chapters',b.dataset.id),
    'person-add':()=>addItem('people'),'queue-add':()=>addItem('queue'),'story-add':()=>addItem('story'),'story-holiday':()=>addItem('story',true),'delete-queue':b=>remove('queue',b.dataset.id),'delete-story':b=>StoryCalendar.removeRecord(b.dataset.id,b.dataset.occurrence),
    'sidebar':()=>{$('#app').classList.toggle('collapsed');setTimeout(resizeWriting,320)},'focus':()=>{
      $('#app').classList.toggle('focus');
      Dock.maximize('write',$('#app').classList.contains('focus'));
      if(!Preview.shown)Writer.focus();
    },'context':()=>{ui.context=!ui.context;render();if(!Preview.shown)Writer.focus()},'find':()=>showFind(!ui.find),'find-next':()=>findNext(),'find-prev':()=>findNext(true),'replace-one':()=>replaceText(false),'replace-all':()=>replaceText(true),
    'year-prev':()=>{ui.year--;renderCalendar()},'year-next':()=>{ui.year++;renderCalendar()},'link-chapter':()=>linkPicker(activeChapter(),render),
    'backup':backup,'export':exportModal,'history':showHistory,'trash':showTrash,'settings':settings,'search':search,'modal-close':closeModal,'import-backup':importBackup,'import-text':importText,'folder':()=>window.desktop?.folder()
  };
  function bind(){
    function suppressSuggestions(e){
      const el=e.target;
      if(!el.matches?.('input,textarea,[contenteditable="true"]')||el.getAttribute('writingsuggestions')==='false')return;
      el.setAttribute('autocomplete','off');
      el.setAttribute('autocorrect','off');
      el.setAttribute('autocapitalize','off');
      el.setAttribute('writingsuggestions','false');
      el.spellcheck=false;
    }
    document.addEventListener('focusin',suppressSuggestions,true);
    document.addEventListener('pointerdown',suppressSuggestions,true);
    document.addEventListener('click',e=>{const target=e.target.closest('button,[data-view],[data-chapter],[data-person],[data-queue-edit],[data-story-edit],[data-ref-id]');if(!target)return;const d=target.dataset;
    if(d.window){desktop.window(d.window);return}if(d.action&&actions[d.action]){Promise.resolve(actions[d.action](target)).catch(er=>toast(er.message));return}
    if(d.view)browse(d.view);if(d.chapter&&!e.target.closest('[data-action]'))browse('write',d.chapter);if(d.person)editItem('people',d.person);if(d.queueEdit)editItem('queue',d.queueEdit);if(d.storyEdit)editItem('story',d.storyEdit);
    if(d.check){
      const q=state.queue.find(x=>x.id===d.check);
      if(!q)return;
      q.done=!q.done;changed('queue');
      const row=target.closest('.queue-row');
      if(ui.filter==='all'){
        row.classList.toggle('done',q.done);
        target.setAttribute('aria-pressed',String(q.done));
        target.setAttribute('aria-label',q.done?'重开':'完成');
        target.innerHTML=q.done?icon('check'):'';
      }else{
        const list=row.parentElement, next=row.nextElementSibling||row.previousElementSibling;
        const wasFocused=target===document.activeElement;
        row.remove();
        if(!next)renderQueue();
        else {
          const count=list.closest('.dock-pane').querySelector('.queue-count');
          if(count)count.textContent=list.childElementCount;
        }
        if(wasFocused)(next?.querySelector('.queue-check')||$('.queue-filters .active'))?.focus({preventScroll:true});
      }
    }
    if(d.queueFilter)filterQueue(d.queueFilter);if(d.calendar){ui.calendar=d.calendar;renderCalendar();remember()}if(d.metric){ui.metric=d.metric;renderCalendar()}if(d.day){ui.date=d.day;$('#heat-tip').hidden=true;renderCalendar()}if(d.refId){if(!closeModal())return;if(d.refKind==='chapters')browse('write',d.refId);else jump(d.refKind,d.refId)}
  });
    document.addEventListener('input',e=>{
      const {summaryId,titleId}=e.target.dataset;
      const id=summaryId||titleId;
      if(!id)return;
      const row=state.chapters.find(c=>c.id===id);
      if(!row){refreshPane('outline');return;}
      const field=summaryId?'summary':'title';
      Presence.note('chapters',id,field);
      row[field]=e.target.value;changed('chapters');
      if(titleId){
        chapterTree();
        if(id===ui.chapter&&$('#chapter-title'))$('#chapter-title').value=row.title;
      }
    });
    document.addEventListener('focusin',e=>{const row=e.target.closest('[data-outline]');if(row){if(ui.chapter!==row.dataset.outline){snapshot();ui.chapter=row.dataset.outline;if(Dock.mounted.includes('write'))renderPane('write')}document.querySelectorAll('.outline-row').forEach(x=>x.classList.toggle('active',x===row));chapterTree()}});
    let fontWheelDelta=0,fontWheelAt=0;
    document.addEventListener('wheel',e=>{
      const pane=e.target.closest('[data-pane="write"] .pane-content');
      if(!e.ctrlKey||!pane||e.target.closest('.findbar,.context-panel')||$('.modal')){fontWheelDelta=0;return}
      const editor=pane.querySelector('#editor');if(!editor)return;
      e.preventDefault();
      const delta=-e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?pane.clientHeight:1);
      if(!delta)return;
      if(e.timeStamp-fontWheelAt>250||Math.sign(delta)!==Math.sign(fontWheelDelta))fontWheelDelta=0;
      fontWheelAt=e.timeStamp;fontWheelDelta+=N.clamp(delta,-48,48);
      const steps=Math.trunc(fontWheelDelta/48);if(!steps)return;fontWheelDelta-=steps*48;
      const anchor=Writer.anchor(e.clientX,e.clientY);
      setFontSize((Number(state.prefs.fontSize)||17)+steps);
      Writer.restoreAnchor(anchor);
    },{passive:false});
    // The editor also handles Escape when text is selected. Resolve the
    // surrounding search or focus mode first, without losing the selection.
    document.addEventListener('keydown',e=>{
      if(e.isComposing||e.key!=='Escape'||$('.modal')||UI.menuOpen||ui.view!=='write')return;
      if(ui.find&&$('#find-box'))showFind(false);
      else if($('#app').classList.contains('focus'))actions.focus();
      else return;
      e.preventDefault();e.stopPropagation();
    },true);
    document.addEventListener('keydown',e=>{
      if(e.isComposing||e.defaultPrevented||Controls.open)return;
      if((e.ctrlKey||e.metaKey)&&e.key===','&&!e.altKey&&!$('.modal')){
        e.preventDefault();settings();return;
      }
      if(ui.view==='write'&&!$('.modal')&&Writer.view){
        if(e.key==='F11'){e.preventDefault();actions.focus();return;}
        if(e.ctrlKey&&!e.altKey&&!e.shiftKey&&['PageDown','PageUp'].includes(e.key)){
          e.preventDefault();changeChapter(e.key==='PageDown'?1:-1);return;
        }
        if(e.key==='F3'&&ui.find){e.preventDefault();findNext(e.shiftKey);return;}
      }
      if(e.key==='Escape'){if($('.modal'))closeModal();else if(ui.find&&ui.view==='write'&&$('#find-box'))showFind(false);else if($('#app').classList.contains('focus')){$('#app').classList.remove('focus');Dock.maximize('write',false)}else if(ui.view==='graph')Graph.escape();else Dock.maximize(ui.view,false)}
      if((e.ctrlKey||e.metaKey)&&!e.altKey){if(e.key.toLowerCase()==='s'){e.preventDefault();snapshot(activeChapter(),true);flush().then(()=>toast('已保存')).catch(()=>{})}if(e.key.toLowerCase()==='k'){e.preventDefault();if(!$('.modal'))search()}if(e.key.toLowerCase()==='f'&&ui.view==='write'&&!$('.modal')){e.preventDefault();showFind(true)}}
      if(e.key==='Tab'&&$('.modal')){const nodes=[...$('.modal').querySelectorAll('button,input,textarea,select,[tabindex="0"]')].filter(x=>!x.disabled&&x.tabIndex>=0&&x.getClientRects().length&&getComputedStyle(x).visibility==='visible');const first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}
      if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-queue-edit]')){e.preventDefault();editItem('queue',e.target.dataset.queueEdit);return;}
      if(e.key==='Enter'&&e.target.matches('[data-chapter]'))browse('write',e.target.dataset.chapter);if(e.key==='Enter'&&e.target.matches('[data-person]'))editItem('people',e.target.dataset.person);
    });
    document.addEventListener('dragstart',e=>{const row=e.target.closest('[data-chapter],[data-outline],[data-queue-row],[data-story-row]');if(!row||e.target.matches('input,textarea'))return;ui.drag={kind:row.dataset.chapter||row.dataset.outline?'chapters':row.dataset.queueRow?'queue':'story',id:row.dataset.chapter||row.dataset.outline||row.dataset.queueRow||row.dataset.storyRow};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',ui.drag.id)});
    document.addEventListener('dragover',e=>{const row=e.target.closest('[data-chapter],[data-outline],[data-queue-row],[data-story-row]');if(row&&ui.drag){e.preventDefault();row.classList.add('drag-over')}});
    document.addEventListener('dragleave',e=>e.target.closest('.drag-over')?.classList.remove('drag-over'));
    document.addEventListener('drop',e=>{const row=e.target.closest('[data-chapter],[data-outline],[data-queue-row],[data-story-row]');document.querySelectorAll('.drag-over').forEach(x=>x.classList.remove('drag-over'));if(!row||!ui.drag)return;e.preventDefault();const kind=row.dataset.chapter||row.dataset.outline?'chapters':row.dataset.queueRow?'queue':'story';const target=row.dataset.chapter||row.dataset.outline||row.dataset.queueRow||row.dataset.storyRow;const drag=ui.drag;ui.drag=null;if(kind!==drag.kind||drag.id===target)return;const list=state[kind],item=list.find(x=>x.id===drag.id),to=list.find(x=>x.id===target);if(kind==='chapters'){if(descendants(list,item.id).has(target))return;item.parentId=e.shiftKey?target:to.parentId||null}list.splice(list.indexOf(item),1);list.splice(list.indexOf(to),0,item);changed(kind);render()});document.addEventListener('dragend',()=>{ui.drag=null;document.querySelectorAll('.drag-over').forEach(x=>x.classList.remove('drag-over'))});
    $('#chapter-tree').addEventListener('pointerover',e=>{
      const row=e.target.closest('[data-chapter]');
      if(row&&!row.contains(e.relatedTarget))rowCount(row,state.chapters.find(c=>c.id===row.dataset.chapter));
    });
    $('#cloud-toggle').onclick=()=>Collaboration.openDialog();
    $('#focus-return').innerHTML=icon('restore');
    $('#focus-return').title='Esc';
    $('#workspace-tools').setAttribute('aria-label','布局');
    $('#focus-return').onclick=()=>actions.focus();
    $('#opening-write').onclick=()=>{dismissOpening();go('write');Writer.focus();UI.enterPane($('[data-pane=write]'));};
    $('#opening-import').onclick=()=>{dismissOpening();importText();};
    document.addEventListener('pointerdown',e=>{
      if(!$('#opening').hidden&&!e.target.closest('#opening,.window-controls'))dismissOpening();
    },true);
    document.addEventListener('focusin',e=>{
      if(e.target.closest('input,textarea,[contenteditable=true]'))dismissOpening();
    });
    document.addEventListener('keydown',e=>{
      if($('#opening').hidden||e.ctrlKey||e.altKey||e.metaKey)return;
      if((e.key==='Enter'||e.key===' ')&&e.target.closest?.('#opening button'))return;
      if(e.key==='Enter'||e.key==='Escape'||e.key.length===1){
        dismissOpening();Writer.focus();if(e.key==='Enter'){e.preventDefault();UI.enterPane($('[data-pane=write]'));}
      }
    },true);
    $('#work-title').oninput=e=>{Presence.note('title',state.id);state.title=e.target.value;changed('title')};
    window.addEventListener('blur',()=>{tick();writingAt=0;flush().catch(()=>{})});document.addEventListener('visibilitychange',()=>{if(document.hidden){tick();writingAt=0;flush().catch(()=>{})}});
    window.desktop?.onClose(async()=>{try{tick();snapshot(activeChapter(),true);Writer.rememberPosition();await Collaboration.shutdown();await flush();await Agent.flush();await Preferences.flush();await UserSettings.flush();desktop.closed()}catch{modal('保存',`<p class="error-message">保存失败，请先备份作品。</p>`,textButton('备份','backup','backup')+textButton('重试','retry-close','restore'));$('[data-action="retry-close"]').onclick=()=>desktop.window('close')}});
  }
  function dismissOpening(){
    const opening=$('#opening');
    if(opening.hidden)return;
    opening.hidden=true;
    localStorage.setItem('quinternion-entered','1');
  }
  function showOpening(){
    const pristine=!state.cloud&&!state.title&&state.chapters.length===1&&!state.chapters[0].text&&!state.chapters[0].title&&
      !state.chapters[0].summary&&!state.people.length&&!state.story.length&&!state.queue.length&&!state.versions.length&&!state.trash.length&&
      state.boards.length===1&&!state.boards[0].nodes.length&&state.maps.length===0;
    if(pristine&&ui.view==='write'&&!localStorage.getItem('quinternion-entered'))$('#opening').hidden=false;
  }
  async function init(){try{state=await Store.load();Settings.loaded(state);state.prefs||={theme:'light',fontSize:17,lineHeight:1.85};try{const d=JSON.parse(localStorage.getItem('novel-draft'));if(d?.workId===state.id&&d.at>state.updatedAt){const c=state.chapters.find(c=>c.id===d.id);if(c){c.text=d.text;state.stats=d.stats||state.stats;toast('已恢复')}}const p=JSON.parse(localStorage.getItem('novel-ui'));if(p)Object.assign(ui,p)}catch{}StoryCalendar.select(ui.storyDate);ui.chapter=state.chapters.find(c=>c.id===ui.chapter)?.id||state.chapters[0]?.id;ui.board=state.boards.find(b=>b.id===ui.board)?.id||state.boards[0]?.id;ui.map=state.maps.find(m=>m.id===ui.map)?.id||state.maps[0]?.id;$('#work-title').value=state.title;$('#search-button').innerHTML=icon('search');document.querySelectorAll('[data-action="chapter-add"]').forEach(b=>b.innerHTML=icon('plus'));for(const a of ['backup','history','trash','settings','sidebar'])document.querySelectorAll(`.sidebar [data-action="${a}"],.topbar-start [data-action="${a}"]`).forEach(b=>b.innerHTML=icon(a));document.querySelectorAll('[data-window]').forEach(b=>b.innerHTML=icon(({minimize:'minus',maximize:'rect',close:'close'})[b.dataset.window]));if(!await Preferences.init(state))return;applyPrefs();bind();Presence.init();Dock.init();navigation();chapterTree();status();showOpening();changed();Archives.init();Collaboration.resume().catch(e=>toast(String(e)));setInterval(tick,5000);setInterval(()=>{snapshot();if(dirty>saved)flush().catch(()=>{})},60000)}catch(e){$('#view').innerHTML=`<div class="content"><p class="error-message">${esc(e.message)}</p></div>`;window.desktop?.onClose(()=>desktop.closed());document.querySelector('[data-window="close"]').onclick=()=>desktop.closed();document.querySelector('[data-window="minimize"]').onclick=()=>desktop.window('minimize')}}
  const composing=new WeakSet();
  document.addEventListener('compositionstart',e=>composing.add(e.target),true);
  document.addEventListener('compositionend',e=>composing.delete(e.target),true);
  function syncInput(input,value){
    if(!input||input.value===value||composing.has(input))return;
    if(document.activeElement!==input||input.selectionStart==null){input.value=value;if(input.hidden)Controls.sync(input);return;}
    const before=input.value,from=input.selectionStart,to=input.selectionEnd;
    let start=0,end=before.length,next=value.length;
    while(start<end&&start<next&&before[start]===value[start])start++;
    while(end>start&&next>start&&before[end-1]===value[next-1]){end--;next--;}
    const map=pos=>pos<=start?pos:pos>=end?pos+next-end:Math.min(pos,next);
    const top=input.scrollTop,left=input.scrollLeft;
    input.setRangeText(value.slice(start,next),start,end,'preserve');
    input.setSelectionRange(map(from),map(to));
    input.scrollTop=top;input.scrollLeft=left;
  }
  const heldPanes=new WeakSet();
  function refreshPane(id){
    const pane=$('[data-pane="'+id+'"]');
    if(!pane)return;
    const focus=document.activeElement;
    if(id==='outline'&&pane.contains(focus)&&focus.matches('[data-summary-id],[data-title-id]')){
      // Keep the focused field synchronized, including its selection. Otherwise
      // the next input event replaces a collaborator's entire current text.
      const rows=new Map(state.chapters.map(c=>[c.id,c]));
      for(const el of pane.querySelectorAll('[data-outline]')){
        const c=rows.get(el.dataset.outline);
        if(!c){el.remove();continue;}
        syncInput(el.querySelector('.outline-title'),c.title||'');
        syncInput(el.querySelector('.outline-summary'),c.summary||'');
      }
    }
    if(pane.contains(focus)&&focus.matches('textarea,input,select,[contenteditable=true]')){
      if(!heldPanes.has(focus)){
        heldPanes.add(focus);
        focus.addEventListener('blur',()=>{
          heldPanes.delete(focus);
          setTimeout(()=>{if(pane.isConnected&&Dock.visible(id))refreshPane(id);},60);
        },{once:true});
      }
      return;
    }
    const content=pane.querySelector('.pane-content');
    const y=content.scrollTop,x=content.scrollLeft;
    if(id==='people'&&$('#person-search'))$('#person-cards').innerHTML=peopleCards($('#person-search').value);
    else renderPane(id);
    content.scrollTop=y;content.scrollLeft=x;
  }
  function refreshChapterContext(){
    if(ui.context&&activeChapter()&&$('.context-panel'))$('.context-panel').outerHTML=contextHTML(activeChapter(),true);
  }
  function syncFields(record){
    const host=$('#custom-fields');
    if(!host)return;
    const existing=new Map(Array.from(host.children,(row,i)=>[row.field?.id||i,row]));
    const keep=new Set();
    for(const [i,field] of (record.fields||[]).entries()){
      const key=field.id||i;
      let row=existing.get(key);existing.delete(key);
      if(!row){
        row=document.createElement('div');row.className='custom-field';
        row.innerHTML='<input placeholder="字段" aria-label="字段"><textarea placeholder="文字" aria-label="文字"></textarea>'+
          '<button class="icon-button" aria-label="删除">'+icon('close')+'</button>';
      }
      row.field=field;
      const [input,area,remove]=row.children;
      input.dataset.fieldKey=area.dataset.fieldValue=remove.dataset.fieldRemove=i;
      keep.add(row);
      syncInput(input,field.key);syncInput(area,field.value);
    }
    for(const node of existing.values())node.remove();
    let i=0;
    for(const row of keep){
      if(host.children[i]!==row)host.insertBefore(row,host.children[i]||null);
      i++;
    }
  }
  function updateRecordDialog(kinds){
    $('#link-results')?.refreshLinks?.(kinds);
    const modal=$('.modal[data-record-id]');if(!modal)return;
    const {recordId:id,recordKind:kind}=modal.dataset;
    const record=state[kind].find(item=>item.id===id);
    if(!record){closeModal();toast('条目已移除');return;}
    const links=$('#item-links');
    if(links&&(kinds.has(kind)||record.links?.some(link=>kinds.has(link.kind))))links.innerHTML=chips(record);
    if(!kinds.has(kind))return;
    const avatar=$('#avatar-upload');
    if(avatar&&(avatar.querySelector('img')?.getAttribute('src')||'')!==(record.image||'')){
      avatar.innerHTML=record.image?'<img src="'+esc(record.image)+'" alt="">':icon('person');
    }
    syncInput($('#item-title'),record.title??record.name??'');
    syncInput($('#item-body'),record.body||'');
    if(kind==='story')StoryCalendar.refreshEditor(record);
    syncFields(record);
  }
  function applyShared(next,kinds,updates){
    if(kinds.has('story'))StoryCalendar.invalidate();
    const oldChapter=activeChapter();
    const keepSelection=(key,id)=>next[key].some(row=>row.id===id)?id:next[key][0]?.id;
    for(const kind of kinds){
      if(kind==='pins'){Maps.receive(next);continue;}
      if(kind==='title'||kind==='stats'){state[kind]=next[kind];continue;}
      const old=new Map(state[kind].map(row=>[row.id,row]));
      state[kind]=next[kind].map(row=>{
        const item=old.get(row.id);
        if(!item||item===row)return row;
        if(kind==='boards'){Graph.reconcile(item,row);return item;}
        for(const key of Object.keys(item))if(!Object.hasOwn(row,key))delete item[key];
        for(const [key,value] of Object.entries(row)){
          if(item[key]===value)continue;
          if(key==='text'&&kind==='chapters'&&Writer.chapter===item){
              if(item.text.includes('\r')||value.includes('\r'))
                Writer.receive(item,[Writer.textEdit(Writer.view.state.doc.toString(),value.replace(/\r\n?/g,'\n'))]);
              else if(updates?.length)Writer.receive(item,null,updates);
            else Writer.receive(item,[Writer.textEdit(item.text,value)]);
          }else item[key]=value;
        }
        return item;
      });
    }
    ui.chapter=keepSelection('chapters',ui.chapter);ui.board=keepSelection('boards',ui.board);
    if(kinds.has('title'))syncInput($('#work-title'),state.title);
    updateRecordDialog(kinds);
    const views={outline:'chapters',people:'people',queue:'queue',calendar:'story',graph:'boards'};
    for(const id of Dock.mounted){
      if(!Dock.visible(id)&&['outline','people','queue','calendar'].includes(id))continue;
      if(id==='write'&&kinds.has('chapters')){
        if(activeChapter()!==oldChapter)renderPane('write');
        else {
          syncInput($('#chapter-title'),activeChapter()?.title||'');
          refreshChapterContext();
        }
      }else if(id==='graph'&&kinds.has('boards'))Graph.receive();
      else if(kinds.has(views[id])||(id==='calendar'&&ui.calendar==='record'&&kinds.has('stats')))refreshPane(id);
    }
    if(kinds.has('chapters'))chapterTree();
    status();
    for(const kind of kinds)changed(kind);
  }
  return {init,chapterElement,outlineInput,detailModal,snapshot,applyPrefs,get revision(){return dirty;},refreshChapterContext,refreshPane,chapterTree,addChapter,importBackup,applyShared,syncInput,refreshMatches,get busy(){return composing.has(document.activeElement)||Writer.composing||Graph.busy||!!ui.drag;},get state(){return state},ui,changed,flush,status,render,renderPane,activateView,unmount,beforeViewChange,resizeWriting,tools,view,toast,modal,closeModal,linkPicker,chips,references,remove,go,browse,jump,exportFile,remember,actions};
})();
window.addEventListener('DOMContentLoaded',async()=>{
  try{if(!await UserSettings.restore())return;}catch{}
  await App.init();Locale.ready();UserSettings.ready();if(App.state)Agent.init().catch(()=>{});
});
