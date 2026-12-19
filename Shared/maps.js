'use strict';
window.Maps=(()=>{
  const {esc,icon,uid,button,textButton,clamp}=N;
  const $=id=>document.getElementById(id);
  let current,pinMode=false,selected=null,cleanup=[],imageView={x:0,y:0,k:1},drag=null,imageSize={w:1,h:1};

  let terrain=null;
  // Camera movement must not rewrite a multi-megabyte atlas or trigger sync.
  const viewKey='quinternion-terrain-views';
  function savedViews(){
    try{
      const data=JSON.parse(localStorage.getItem(viewKey));
      if(Array.isArray(data))return data.filter(v=>v&&typeof v.id==='string').slice(0,16);
    }catch{}
    return [];
  }
  function rememberTerrain(){
    if(!terrain)return;
    const recent=savedViews().filter(v=>v.id!==current.id).slice(0,15);
    try{localStorage.setItem(viewKey,JSON.stringify([{id:current.id,...terrain.view},...recent]));}catch{}
  }
  function render(){
    const maps=App.state.maps;
    current=maps.find(m=>m.id===App.ui.map)||maps[0];
    pinMode=false;
    selected=null;
    App.ui.map=current?.id;
    const importAction=textButton('导入','map-import','image','aria-label="导入" data-tip="导入图片或 HTML 地图"');
    if(!current){
      App.tools(importAction);
      App.view().innerHTML='<div class="empty">'+icon('map')+'</div>';
      return;
    }
    const elevated=current.kind==='terrain';
    const modes=elevated?'<div class="segmented terrain-modes"><button data-map-mode="2d">平面</button><button data-map-mode="3d">立体</button></div>'+button('图层','map-layers','layers'):'';
    const items=maps.map(m=>'<option value="'+esc(m.id)+'" '+(m===current?'selected':'')+'>'+esc(m.name||'未命名')+'</option>');
    App.tools(button('更多','map-more','more')+importAction,
      '<select id="map-select" class="map-selector" aria-label="地图">'+items.join('')+'</select>'+
      button('命名','map-name','pen')+button('标记','map-pin','pin')+modes);
    $('map-select').onchange=e=>{App.ui.map=e.target.value;App.render();App.remember();};
    App.view().innerHTML='<div class="map-wrap">'+
      (elevated?'<div class="terrain-stage" id="terrain-stage" tabindex="0" aria-label="地图"><svg id="map-pins"></svg></div><div class="terrain-scale"></div>':
      '<div class="map-image-stage" id="map-image-stage" tabindex="0" aria-label="地图">'+
        '<div class="map-image-content" id="map-image-content">'+
          '<img id="map-image" src="'+esc(current.src)+'" alt="地图" draggable="false"><svg id="map-pins"></svg>'+
        '</div></div>')+
      '<div class="zoom-tools">'+button('缩小','map-minus','minus')+'<output id="map-zoom">100%</output>'+
        button('放大','map-plus','plus')+button('复位','map-fit','focus')+'</div>'+
      '<div id="map-pin-host"></div></div>';
    if(elevated)setupTerrain();else setupImage();
    App.view().querySelector('.map-wrap').addEventListener('contextmenu',context);
    const key=e=>{if(App.ui.view==='maps'&&e.key==='Escape'&&!UI.menuOpen)setPinMode(false);};
    document.addEventListener('keydown',key);
    cleanup.push(()=>document.removeEventListener('keydown',key));
  }

  function setupTerrain(){
    const stage=$('terrain-stage'), pins=$('map-pins'), scale=stage.nextElementSibling;
    const modes=[...document.querySelectorAll('[data-map-mode]')];
    const initial=savedViews().find(v=>v.id===current.id);
    terrain=Terrain.mount(stage,current.src,{
      view:initial,appearance:current.appearance,
      intercept(e,point){
        const pin=e.target.closest('[data-map-pin]');
        if(pin){selectPin(pin.dataset.mapPin);return true;}
        if(!pinMode)return false;
        if(e.button===0){
          const p=point(e.clientX,e.clientY);
          if(p)addPin(p.x,p.y);
        }
        return true;
      },
      onRender({width,height,view,scale:km,scaleWidth}){
        const zoom=Math.round(view.zoom*100)+'%';
        if($('map-zoom').textContent!==zoom)$('map-zoom').textContent=zoom;
        scale.textContent=km<1?+(km*1000).toPrecision(3)+' m':+km.toPrecision(3)+' km';
        scale.style.width=scaleWidth+'px';
        for(const b of modes){
          const chosen=b.dataset.mapMode===view.mode;
          b.classList.toggle('active',chosen);b.setAttribute('aria-pressed',String(chosen));
        }
        pins.setAttribute('viewBox','0 0 '+width+' '+height);
        if(current.pins.length){refreshPins();placePanel();}
      }
    });
    window.addEventListener('pagehide',rememberTerrain);
    cleanup.push(()=>window.removeEventListener('pagehide',rememberTerrain));
    for(const b of modes)b.onclick=()=>{setPinMode(false);terrain.setMode(b.dataset.mapMode);};
  }
  function layers(){
    if(!terrain)return;
    const active=terrain;
    const rows=active.layers.map((name,i)=>'<label class="settings-row"><span>'+esc(name)+'</span>'+
      '<input type="checkbox" data-terrain-layer="'+i+'" '+(active.view.hidden.includes(i)?'':'checked')+'></label>');
    App.modal('图层','<div class="terrain-layers">'+rows.join('')+
      '<label class="settings-row"><span>等高线</span><input type="checkbox" id="terrain-contours" '+(active.view.contours?'checked':'')+'></label></div>');
    for(const box of document.querySelectorAll('[data-terrain-layer]')){
      box.onchange=()=>active.setLayer(Number(box.dataset.terrainLayer),box.checked);
    }
    $('terrain-contours').onchange=e=>active.setContours(e.target.checked);
  }
  function setPinMode(value){
    pinMode=!!value;
    const b=document.querySelector('[data-action="map-pin"]');
    b?.classList.toggle('active',pinMode);
    b?.setAttribute('aria-pressed',String(pinMode));
    ($('terrain-stage')||$('map-image-stage'))?.classList.toggle('pinning',pinMode);
  }
  function addPin(x,y){const p={id:uid(),x,y,name:'',body:'',links:[]};current.pins.push(p);selected=p.id;setPinMode(false);App.changed('pins');refreshPins();panel();$('pin-name')?.focus();}
  function selectPin(id){selected=id;refreshPins();panel();}
  function placePanel(){
    const panel=$('map-pin-host')?.firstElementChild;
    if(!panel||!selected)return;
    const pin=$('map-pins')?.querySelector('.selected');
    if(!pin)return;
    const stage=panel.closest('.map-wrap').getBoundingClientRect();
    const mark=pin.querySelector('circle').getBoundingClientRect();
    const x=mark.x+mark.width/2-stage.x,y=mark.y+mark.height/2-stage.y;
    panel.classList.toggle('dock-left',x>stage.width/2);
    panel.classList.toggle('dock-low',stage.width<500&&y<stage.height/2);
  }
  function panel(){const host=$('map-pin-host');if(!host)return;const p=current.pins.find(p=>p.id===selected);if(!p){UI.closeSurface(host.firstElementChild);return;}
    const fresh=!host.firstElementChild||host.firstElementChild.inert;
    UI.stopSurface(host.firstElementChild);
    host.innerHTML='<aside class="map-pin-panel"><input id="pin-name" placeholder="名称" aria-label="名称" value="'+esc(p.name)+'"><textarea id="pin-body" placeholder="文字" aria-label="文字">'+esc(p.body)+'</textarea>'+App.chips(p)+'<div class="pin-toolbar">'+button('关联','pin-link','link')+button('删除','pin-delete','trash')+button('关闭','pin-close','close')+'</div></aside>';
    placePanel();if(fresh)UI.openSurface(host.firstElementChild);
    $('pin-name').oninput=e=>{p.name=e.target.value;Presence.note('pins',p.id,'name');App.changed('pins');refreshPins();};$('pin-body').oninput=e=>{p.body=e.target.value;Presence.note('pins',p.id,'body');App.changed('pins');};}
  const markerDom=new WeakMap();
  function refreshPins(){
    const svg=$('map-pins');
    if(!svg||!current)return;
    let cache=markerDom.get(svg);
    if(!cache){cache=new Map();markerDom.set(svg,cache);}
    const live=new Set();
    for(const p of current.pins){
      live.add(p.id);
      let node=cache.get(p.id);
      if(!node){
        node=document.createElementNS('http://www.w3.org/2000/svg','g');
        node.innerHTML='<circle class="pin-halo" r="12"/><circle r="5"/><text x="13" y="4"></text>';
        node.dataset.mapPin=p.id;node.classList.add('map-pin');svg.append(node);cache.set(p.id,node);
      }
      const xy=terrain?terrain.project(p):[p.x,p.y];
      node.setAttribute('transform','translate('+xy[0]+' '+xy[1]+')'+(terrain?'':' scale('+1/imageView.k+')'));
      node.classList.toggle('selected',p.id===selected);
      if(node.lastChild.textContent!==p.name)node.lastChild.textContent=p.name;
    }
    for(const [id,node] of cache)if(!live.has(id)){node.remove();cache.delete(id);}
    peers();
  }
  function peers(){
    const svg=$('map-pins');if(!svg)return;
    Presence.place(svg.parentElement,Presence.peers.filter(m=>m.editing.kind==='pins'),m=>svg.querySelector('[data-map-pin="'+CSS.escape(m.editing.id)+'"]'));
  }
  function receive(next){
    const updates=new Map(next.maps.map(m=>[m.id,m.pins]));
    for(const map of App.state.maps){
      const rows=updates.get(map.id);if(!rows)continue;
      const old=new Map(map.pins.map(p=>[p.id,p]));
      map.pins=rows.map(row=>Object.assign(old.get(row.id)||{},row));
    }
    if(!current||!$('map-pins'))return;
    const pin=current.pins.find(p=>p.id===selected);
    if(!pin&&selected){selected=null;panel();}
    if(pin){
      App.syncInput($('pin-name'),pin.name);
      App.syncInput($('pin-body'),pin.body);
    }
    refreshPins();
  }
  function locate(id){
    const map=App.state.maps.find(m=>m.pins.some(p=>p.id===id));
    if(!map)return;
    App.ui.map=map.id;App.go('maps');selectPin(id);
  }
  function setupImage(){const img=$('map-image'),stage=$('map-image-stage');cleanup.push(()=>{img.onload=null;});img.onload=()=>{if(!img.isConnected)return;imageSize={w:img.naturalWidth,h:img.naturalHeight};imageView=current.view||{x:0,y:0,k:1};if(!current.view)fitImage();else applyImage();};if(img.complete&&img.naturalWidth)img.onload();
    stage.onpointerdown=e=>{if(e.button!==0&&e.button!==1)return;e.preventDefault();const pin=e.target.closest('[data-map-pin]');if(pin){selectPin(pin.dataset.mapPin);return;}const r=stage.getBoundingClientRect();if(pinMode){addPin((e.clientX-r.left-imageView.x)/imageView.k,(e.clientY-r.top-imageView.y)/imageView.k);return;}drag={x:e.clientX,y:e.clientY,ox:imageView.x,oy:imageView.y};stage.setPointerCapture(e.pointerId);stage.classList.add('dragging');};
    stage.onpointermove=e=>{if(!drag)return;imageView.x=drag.ox+e.clientX-drag.x;imageView.y=drag.oy+e.clientY-drag.y;applyImage();};
    const done=()=>{if(drag){drag=null;stage.classList.remove('dragging');current.view={...imageView};App.changed('maps');}};stage.onpointerup=done;stage.onpointercancel=done;stage.onlostpointercapture=done;
    stage.addEventListener('wheel',e=>{e.preventDefault();const r=stage.getBoundingClientRect();zoomImage(Math.exp(-clamp(e.deltaY,-150,150)*.002),e.clientX-r.left,e.clientY-r.top);},{passive:false});
  }
  function applyImage(){const content=$('map-image-content');if(!content)return;content.style.width=imageSize.w+'px';content.style.height=imageSize.h+'px';content.style.transform='translate('+imageView.x+'px,'+imageView.y+'px) scale('+imageView.k+')';$('map-pins').setAttribute('viewBox','0 0 '+imageSize.w+' '+imageSize.h);$('map-zoom').textContent=Math.round(imageView.k*100)+'%';refreshPins();}
  function fitImage(){const r=$('map-image-stage').getBoundingClientRect();if(!r.width||!r.height)return;const k=clamp(Math.min((r.width-60)/imageSize.w,(r.height-60)/imageSize.h),.05,8);imageView={x:(r.width-imageSize.w*k)/2,y:(r.height-imageSize.h*k)/2,k};applyImage();current.view={...imageView};App.changed('maps');}
  function zoomImage(f,px,py){const r=$('map-image-stage').getBoundingClientRect();px??=r.width/2;py??=r.height/2;const k=clamp(imageView.k*f,.05,8);imageView.x=px-(px-imageView.x)*k/imageView.k;imageView.y=py-(py-imageView.y)*k/imageView.k;imageView.k=k;applyImage();current.view={...imageView};App.changed('maps');}
  function zoom(f){if(terrain)terrain.zoom(f);else if(current)zoomImage(f);}
  function fit(){if(terrain)terrain.reset();else if(current)fitImage();}
  function removePin(){current.pins=current.pins.filter(p=>p.id!==selected);selected=null;App.changed('pins');refreshPins();panel();}
  function context(e){
    if(e.target.closest('input,textarea,.map-pin-panel'))return;
    const pin=e.target.closest('[data-map-pin]');
    if(pin)selectPin(pin.dataset.mapPin);
    UI.context(e,pin?[
      {label:'文字',icon:'pen',run:()=>$('pin-name')?.focus()},
      {label:'关联',icon:'link',run:()=>App.actions['pin-link']()},null,
      {label:'删除',icon:'trash',danger:true,run:removePin}
    ]:[
      {label:'标记',icon:'pin',run:()=>setPinMode(true)},
      {label:'复位',icon:'focus',run:fit}
    ]);
  }

  function more(b){
    if(!current)return;
    const r=b.getBoundingClientRect();
    UI.context({preventDefault(){},stopPropagation(){},target:b,clientX:r.left,clientY:r.bottom+4},[
      {label:'删除',icon:'trash',danger:true,run:()=>App.remove('maps',current.id)}
    ]);
  }

  // Adapters and the picker share a single import and pin-matching path.
  async function importFile(file){
    const work=App.state;
    const html=/\.html?$/i.test(file.name)||['text/html','application/xhtml+xml'].includes(file.type);
    if(html&&file.size>Terrain.limit)throw Error('地图文件过大');
    const data=html?Terrain.parse(await file.text()):{src:await N.imageData(file)};
    if(work!==App.state)throw Error('作品已切换');
    if(html){
      const existing=work.maps.find(m=>m.kind==='terrain'&&m.src===data.src);
      if(existing){
        if(data.appearance&&!sameValue(existing.appearance,data.appearance)){
          existing.appearance=data.appearance;
          App.changed('maps');
        }
        App.ui.map=existing.id;App.render();return existing.id;
      }
    }
    const map={id:uid(),kind:html?'terrain':'image',name:file.name.replace(/\.[^.]+$/,''),...data,pins:[]};
    if(work.cloud?.sharedPins)map.pins=pinsFor(map,work.cloud.base);
    work.maps.push(map);
    App.ui.map=map.id;
    App.changed('maps');
    App.render();
    return map.id;
  }

  async function importImage(){
    try{
      const file=await N.file('image/png,image/jpeg,image/webp,image/svg+xml,text/html,.html,.htm');
      if(file)await importFile(file);
    }catch(e){App.toast(e.message);}
  }
  function rename(){if(!current)return;App.modal('名称','<input class="modal-title-input" id="map-name" aria-label="名称" placeholder="名称" value="'+esc(current.name)+'">',textButton('完成','modal-close','check'));$('map-name').oninput=e=>{current.name=e.target.value;App.changed('maps');const opt=document.querySelector('#map-select option[value="'+current.id+'"]');if(opt)opt.textContent=current.name||'未命名';};}
  function destroy(){
    UI.closeMenu();cleanup.forEach(f=>f());cleanup=[];
    if(terrain){
      rememberTerrain();
      terrain.destroy();terrain=null;
    }
    current=null;drag=null;
  }
  window.addEventListener('DOMContentLoaded',()=>Object.assign(App.actions,{'map-import':importImage,'map-layers':layers,'map-name':rename,'map-delete':()=>{if(current)App.remove('maps',current.id);},'map-more':more,'map-pin':()=>{if(current)setPinMode(!pinMode);},'pin-close':()=>{selected=null;refreshPins();panel();},'pin-delete':removePin,'pin-link':()=>{const p=current.pins.find(p=>p.id===selected);if(p)App.linkPicker(p,panel);},'map-plus':()=>zoom(1.2),'map-minus':()=>zoom(1/1.2),'map-fit':fit}));
  return {render,destroy,receive,peers,locate,importFile};
})();
