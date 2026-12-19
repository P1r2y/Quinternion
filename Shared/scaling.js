const mobile=!!window.QuinternionAndroid;
const min=mobile?85:80,max=mobile?120:140;
let zoom=100,frame=0,physical=0;
function apply(percent) {
  const scale=percent/100;
  if(mobile){
    const vp=window.visualViewport;
    physical=Math.round(vp.width*vp.scale);
    document.querySelector('meta[name=viewport]').content=
      'width='+Math.round(physical/scale)+',initial-scale='+scale+',minimum-scale='+scale+
      ',maximum-scale='+scale+',interactive-widget=resizes-content';
  }else if(window.desktop?.rust) {
    window.__TAURI__.core.invoke('ui_scale',{percent}).catch(()=>{
      if(zoom===percent && percent!==100){set(100);App.toast('缩放失败');}
    });
  }
}
function set(value,remember=true) {
  zoom=Math.max(min,Math.min(max,Math.round((Number(value)||100)/5)*5));
  const slider=document.getElementById('ui-scale');
  if(slider) {
    slider.value=zoom;Controls.sync(slider);
    document.getElementById('ui-ratio').textContent=zoom+'%';
  }
  cancelAnimationFrame(frame);
  frame=requestAnimationFrame(()=>{
    apply(zoom);
    if(remember)try{localStorage.setItem('ui-scale',String(zoom));window.UserSettings?.changed();}catch{}
    App.resizeWriting();
  });
}
function settings(){
  const row=document.createElement('div');row.className='settings-row scale-row slider-row';
  row.innerHTML='<span>界面</span><input type="range" min="'+min+'" max="'+max+'" step="5" id="ui-scale" aria-label="界面缩放">'+
    '<output id="ui-ratio" for="ui-scale"></output><button class="icon-button" aria-label="复位" data-tip="复位">'+N.icon('restore')+'</button>';
  document.querySelector('#ui-font').closest('.settings-row').before(row);
  row.querySelector('input').value=zoom;
  row.querySelector('output').textContent=zoom+'%';
  row.querySelector('input').oninput=e=>set(e.target.value);
  row.querySelector('button').onclick=()=>set(100);
}
window.addEventListener('DOMContentLoaded',()=>{
  set(localStorage.getItem('ui-scale')||100,false);
  document.addEventListener('keydown',e=>{
    if(!e.isComposing && (e.ctrlKey||e.metaKey) && !e.altKey && ['0','+','=','-'].includes(e.key)){
      e.preventDefault();
      set(e.key==='0'?100:zoom+(e.key==='-'?-5:5));
    }
  },true);
  if(mobile)window.addEventListener('resize',()=>{
    const vp=window.visualViewport;
    if(Math.abs(physical-vp.width*vp.scale)>2)apply(zoom);
  });
});
export const Scaling={settings,restore:()=>set(localStorage.getItem('ui-scale')||100,false)};
