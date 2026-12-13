// Build the standalone handbook with the same control and expression engine as the editor.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const build=require('esbuild'),md=require('markdown-it')({html:false,linkify:false});
const read=name=>fs.readFileSync(path.join(root,name),'utf8').replace(/\r\n?/g,'\n');
const {productName,version}=JSON.parse(read('package.json'));
const esc=md.utils.escapeHtml;
const number=i=>String(i+1).padStart(2,'0');
const icon=name=>`<i data-symbol="${name}" aria-hidden="true"></i>`;

// Markdown only runs at build time. Preserve the complete example from the
// original lines (including the wrapper) for editing and clipboard export.
function labels(text){
  const names={
    'Wrap your controls in a code fence or a <widget> element.':'请用代码围栏或 <widget> 包住组件',
    'Restore the original code and values':'恢复源码和默认值','Copy the complete widget':'复制完整组件',
    'Reset example':'还原示例','Use light theme':'切换浅色','Use dark theme':'切换深色',
    'Example settings':'外观','Example font':'示例字体','Smaller text':'缩小字号',
    'Larger text':'放大字号','Text size':'字号','Change theme':'切换主题','Copy manually':'请手动复制',
    'Example ':'示例 ','Preview':'预览','Source':'源码','Reset':'复位','Copied':'已复制',
    'Copy':'复制','Contents':'目录','>Font<':'>字体<','>Sans<':'>无衬线<','>Serif<':'>衬线<',
    '>Script<':'>楷体<','>Round<':'>圆体<','>Mono<':'>等宽<','Top ↑':'回到页首 ↑','lang="en"':'lang="zh-CN"'
  };
  for(const [key,value] of Object.entries(names))text=text.replaceAll(key,value);
  return text;
}
function contents(chinese){
const source=read(chinese?'docs/widgets.zh-CN.md':'docs/widgets.md'),lines=source.split('\n');
const tokens=md.parse(source,{});
const title=tokens[1].content,subtitle=tokens[4].content;
if(!title.startsWith(productName+' · ')||!subtitle.startsWith(version+' '))
  throw Error('Check the handbook title and version');
const chapters=[];
let examples=0;
for(let i=0;i<tokens.length;i++){
  const token=tokens[i];
  if(token.type==='heading_open'&&token.tag==='h2'){
    chapters.push({start:i,id:'part-'+(chapters.length+1),name:tokens[i+1].content});
  }
  if(token.type==='paragraph_open'&&/^<widget>[\s\S]*<\/widget>$/.test(tokens[i+1].content)){
    token.type='example';
    tokens.splice(i+1,2);
  }
  if(token.type==='fence'&&/^(quinternion|html|widget)$/i.test(token.info.trim()))token.type='example';
}
md.renderer.rules.image=(items,i)=>esc(items[i].content);
md.renderer.rules.link_open=md.renderer.rules.link_close=()=>'';
md.renderer.rules.example=(items,i)=>{
  const code=lines.slice(...items[i].map).join('\n');
  const name='Example '+(++examples);
  return `<div class="example" role="group" aria-label="${name}">
    <div class="actions">
      <button class="preview" aria-pressed="true">Preview</button>
      <button class="edit" aria-pressed="false">Source</button>
      <button class="restore" title="Restore the original code and values" aria-label="Reset example">${icon('restore')}<span>Reset</span></button>
      <button class="copy" title="Copy the complete widget">${icon('copy')}<span aria-live="polite">Copy</span></button>
    </div>
    <textarea aria-label="${name} source" spellcheck="false" autocomplete="off" autocapitalize="off" rows="${Math.min(16,code.split('\n').length+3)}">${esc(code)}</textarea>
    <div class="demo" hidden></div>
  </div>`;
};
const nav=chapters.map(({id,name},i)=>`<a href="#${id}"><small>${number(i)}</small>${esc(name)}</a>`).join('');
const article=chapters.map(({start,id,name},i)=>{
  const body=md.renderer.render(tokens.slice(start+3,chapters[i+1]?.start),md.options,{});
  return `<section class="chapter" id="${id}"><h2><small>${number(i)}</small>${esc(name)}</h2>${body}</section>`;
}).join('');
if(examples!==4)throw Error('Expected four working examples');
return {title,subtitle,nav,article};
}

// Mount at most one copy of each guide. Switching never replaces edited examples.
function start(widgets,english,chinese){
  const pages=new Map(), host=document.getElementById('guide');
  function show(lang){
    const en=lang==='en';
    globalThis.__qiEnglish=en;
    document.documentElement.lang=lang;
    Controls.close();
    let next=pages.get(lang);
    if(!next){
      const template=document.getElementById('guide-'+lang);
      const node=template.content.firstElementChild;
      host.replaceChildren(node);
      next={node,title:template.dataset.title,activate:(en?english:chinese)(widgets)};
      pages.set(lang,next);
      const toggle=node.querySelector('#language');
      toggle.onclick=()=>show(en?'zh-CN':'en');
    }else host.replaceChildren(next.node);
    document.title=next.title;
    next.activate();
  }
  show(/^zh(?:-|$)/i.test(navigator.language)?'zh-CN':'en');
}

// This function is compiled into the handbook, with no app bridge or storage.
function handbook(widgets){
  const $=selector=>document.querySelector(selector);
  const root=document.documentElement;
  const nav=$('nav'),menu=$('#menu');
  function closeMenu(){
    nav.classList.remove('open');
    menu.setAttribute('aria-expanded','false');
  }
  window.UI={closeMenu};
  menu.onclick=()=>menu.setAttribute('aria-expanded',String(nav.classList.toggle('open')));
  document.addEventListener('click',e=>{if(!menu.contains(e.target))closeMenu()});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&nav.classList.contains('open')){closeMenu();menu.focus()}
  });
  for(const el of document.querySelectorAll('[data-symbol]'))el.innerHTML=N.icon(el.dataset.symbol);
  const links=[...nav.querySelectorAll('a')],sections=links.map(link=>$(link.hash));
  let current,frame;
  function highlight(){
    frame=null;
    if(!nav.isConnected)return;
    let index=0;
    sections.forEach((section,i)=>{if(section.getBoundingClientRect().top<innerHeight*.32)index=i});
    if(scrollY+innerHeight>=root.scrollHeight-1)index=links.length-1;
    if(current!==links[index]){
      current?.removeAttribute('aria-current');
      current=links[index];current.setAttribute('aria-current','location');
    }
  }
  addEventListener('scroll',()=>{frame??=requestAnimationFrame(highlight)},{passive:true});
  const theme=$('#theme');
  function appearance(dark){
    root.dataset.theme=dark?'dark':'light';
    theme.innerHTML=N.icon(dark?'sun':'moon');
    theme.setAttribute('aria-label',theme.title=dark?'Use light theme':'Use dark theme');
  }
  appearance(matchMedia('(prefers-color-scheme: dark)').matches);
  theme.onclick=()=>appearance(root.dataset.theme!=='dark');
  const size=$('#size'),less=$('#less'),more=$('#more'),font=$('#font-family');
  function resize(value){
    const n=N.clamp(Math.round(Number(value)||17),10,28);
    size.value=n;
    less.disabled=n===10;more.disabled=n===28;
    root.style.setProperty('--font',n+'px');
  }
  less.onclick=()=>resize(+size.value-1);
  more.onclick=()=>resize(+size.value+1);
  size.onchange=()=>resize(size.value);
  size.onkeydown=e=>{if(e.key==='Enter')size.blur()};
  size.onfocus=()=>size.select();
  font.onchange=()=>root.style.setProperty('--content-font',font.value);
  Controls.mount($('.settings'));font.onchange();resize(size.value);
  for(const card of document.querySelectorAll('.example')){
    const child=selector=>card.querySelector(selector);
    const editor=child('textarea'),demo=child('.demo'),preview=child('.preview'),edit=child('.edit');
    const copy=child('.copy'),status=copy.querySelector('span');
    let previous,timeout;
    function view(editing){
      editor.hidden=!editing;demo.hidden=editing;
      edit.setAttribute('aria-pressed',String(editing));
      preview.setAttribute('aria-pressed',String(!editing));
      if(editing||previous===editor.value)return;
      previous=editor.value;
      const code=editor.value.trim();
      const inner=code.match(/^<widget>([\s\S]*)<\/widget>$/)?.[1]??
        code.match(/^(~~~|```)(?:quinternion|html|widget)[ \t]*\n([\s\S]*\n)\1$/i)?.[2];
      if(!inner?.trim()){
        demo.textContent='Wrap your controls in a code fence or a <widget> element.';
        return;
      }
      // Only the application's allowlist parser sees the editable source.
      const host=document.createElement('div');
      host.className='html-tool';host.textContent=inner;
      demo.replaceChildren(host);widgets(demo);
    }
    function message(label){
      clearTimeout(timeout);status.textContent=label;
      timeout=setTimeout(()=>{status.textContent='Copy'},1900);
    }
    edit.onclick=()=>{view(true);editor.focus({preventScroll:true})};
    preview.onclick=()=>view(false);
    child('.restore').onclick=()=>{
      editor.value=editor.defaultValue;previous=undefined;view(false);
    };
    copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(editor.value)}
      catch{
        const wasHidden=editor.hidden;
        view(true);editor.focus({preventScroll:true});editor.select();
        let copied=false;
        try{copied=document.execCommand('copy')}catch{}
        if(!copied){message('Copy manually');return}
        if(wasHidden){view(false);copy.focus({preventScroll:true})}
      }
      message('Copied');
    };
    view(false);
  }
  return ()=>{
    window.UI={closeMenu};
    closeMenu();
    font.onchange();
    resize(size.value);
    appearance(root.dataset.theme==='dark');
    highlight();
  };
}

const appCSS=read('workspace.css');
function part(from,to){
  const start=appCSS.indexOf(from),end=to?appCSS.indexOf(to,start):appCSS.length;
  if(start<0||end<=start)throw Error('Missing style rule for '+from);
  return appCSS.slice(start,end);
}
const round=fs.readFileSync(path.join(root,'assets/type/Interface.woff2')).toString('base64');
const css=`
@font-face{font-family:QuinternionRound;src:url(data:font/woff2;base64,${round}) format("woff2");font-display:swap}
*{box-sizing:border-box}
body{margin:0}
button,input,textarea,select{font:inherit;color:inherit;background:none;border:none}
button{cursor:pointer}
button:disabled{cursor:default;opacity:.32}
[hidden]{display:none!important}
${part(':root{','.icon-button,.button')}
${part('.html-tool,.live-tool{','#picture-status')}
${part('body input[type=range]:not([hidden])','.modal .modal-title-input,.modal #profile-name')}
${part('body input[type=number]::-webkit-inner-spin-button','.preferences .font-row .pick-trigger')}
${part('.pick-panel{','.date-head,.colour-line')}
${part('.live-tool button.pick-trigger,.tool-options')}

:root{--width:1040px;--pad:clamp(20px,5vw,68px);--font:17px;--bar:66px;--mono:Consolas,"SFMono-Regular",monospace;--sans:"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color-scheme:light;scroll-padding-top:calc(var(--bar) + 22px);text-size-adjust:100%;-webkit-text-size-adjust:100%}
:root[data-theme=dark]{color-scheme:dark}
a{color:inherit;text-decoration:none}
i[data-symbol],.icon{display:inline-flex;width:17px;height:17px;flex:none}
header{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line)}
.wrap{max-width:calc(var(--width) + 2 * var(--pad));padding-inline:var(--pad);margin:auto}
header .wrap,.brand,.settings,.actions,.settings button,.actions button,#menu,.scale{display:flex;align-items:center}
header .wrap{height:var(--bar);justify-content:space-between}
.brand{gap:10px;font-size:19px;font-weight:bold;letter-spacing:.08em}
.brand .icon,.brand i{height:25px;width:25px}
.brand small{font:13px var(--mono);letter-spacing:0;color:var(--muted);margin-left:3px}
.settings{gap:10px;color:var(--muted);font-size:14px}
.settings button,#menu,.actions button{height:34px;border-radius:7px;gap:6px;justify-content:center;padding:0 10px}
.settings .pick-trigger{font-size:14px;background:var(--paper);width:90px;justify-content:space-between}
.scale{border:1px solid var(--line);border-radius:7px;color:var(--ink);background:var(--paper)}
.scale button{height:32px;width:32px;padding:0}
#size{padding:0;text-align:center;width:32px;appearance:textfield;font:15px var(--sans)}
#theme{margin-left:3px;width:34px;color:var(--ink)}
.settings button:enabled:hover,.actions button:hover,#menu:hover{background:var(--accent-soft);color:var(--ink)}
#menu{display:none}
.layout{display:grid;grid-template-columns:175px minmax(0,1fr);gap:clamp(32px,6vw,92px);align-items:start}
nav{position:sticky;top:calc(var(--bar) + 52px);font-size:15px}
nav b{display:block;color:var(--muted);font-size:13px;letter-spacing:.15em;margin-bottom:22px}
nav a{display:flex;align-items:center;gap:13px;line-height:42px;color:var(--muted);padding-left:16px;border-left:1px solid var(--line)}
nav small,h2>small{font:14px var(--mono);color:var(--muted)}
nav a:hover,nav a[aria-current]{color:var(--ink)}
nav a[aria-current]{border-color:var(--ink);box-shadow:inset 1px 0 var(--ink);font-weight:bold}
main{font:16px/1.9 var(--sans);min-width:0;overflow-wrap:anywhere}
.cover{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:41px 0 32px;border-bottom:1px solid var(--edge)}
.cover svg{width:clamp(110px,13vw,150px);height:auto}
h1{font-size:clamp(30px,3.3vw,43px);line-height:1.35;letter-spacing:-.025em;margin:0}
.cover p{margin:12px 0 0;font:15px var(--round);color:var(--muted);letter-spacing:.09em}
.chapter{padding:35px 0 26px}
.chapter+.chapter{border-top:1px solid var(--line)}
.chapter>h2{display:flex;align-items:baseline;gap:15px;font:bold 25px/1.45 var(--sans);margin:0 0 13px}
.chapter>h2 small{font-size:17px}
.chapter>p{margin:12px 0 18px}
.chapter>ul{padding:0;margin:20px 0 10px;list-style:none}
.chapter>ul>li{position:relative;padding-left:20px;margin:10px 0}
.chapter>ul>li:before{content:"";position:absolute;top:.92em;left:0;width:8px;border-top:1px solid var(--muted)}
.chapter>ul:has(strong) li{display:block;padding-left:4.4em}
.chapter>ul:has(strong) li:before{display:none}
.chapter>ul li>strong:first-child{position:absolute;left:0}
.chapter>ul li:has(>strong:first-child){text-indent:-1em}
.chapter>ul li>strong:first-child{text-indent:0}
.chapter>table{width:100%;border-collapse:collapse;text-align:left;font-size:15px;line-height:1.85;margin:22px 0}
.chapter>table :is(th,td){border-bottom:1px solid var(--line);padding:12px 12px 12px 0;vertical-align:top}
.chapter>table th{font-size:14px;color:var(--muted);border-color:var(--edge)}
.chapter>table :is(th,td):first-child{width:7em;font-weight:600}
.chapter>table:has(td:first-child code) td:first-child{width:31%;font-weight:400}
.chapter>:is(p,ul,table) code{background:var(--hover);padding:.12em .27em;border-radius:4px;font:.94em/1.6 var(--mono)}
.example{margin:23px 0 26px;border:1px solid var(--edge);border-radius:13px;background:var(--paper);box-shadow:var(--shadow)}
.actions{padding:9px 12px;gap:4px;border-bottom:1px solid var(--line);font:14px var(--round);color:var(--muted)}
.actions .restore{margin-left:auto}
.actions [aria-pressed=true]{font-weight:bold;background:var(--accent-soft);color:var(--ink)}
.actions .copy{background:var(--button-face);color:var(--button-text);padding-inline:13px}
.actions button.copy:hover{background:var(--button-face);color:var(--button-text);opacity:.85}
.example textarea{display:block;resize:vertical;field-sizing:content;border-radius:0 0 13px 13px;font:15px/1.7 var(--mono);background:var(--hover);padding:18px;width:100%;min-height:170px;max-height:65vh;tab-size:2}
.demo{font-size:var(--font)}
.demo .live-tool{margin:0;border:0;background:none;padding:1.3em}
.demo .live-tool p{margin:.7em 0}
.demo .live-tool :is(td,th){border:1px solid var(--line);padding:.25em}
.demo .live-tool table{border-collapse:collapse}
.demo:not(:has(.html-tool)),.demo>.tool-error{padding:1.25em}
.tool-error{font-weight:bold;text-decoration:underline dotted;text-underline-offset:.3em}
footer{margin:0 0 50px;padding-top:20px;border-top:1px solid var(--line);display:flex;justify-content:space-between;font:14px var(--round);color:var(--muted)}
footer a:hover{text-decoration:underline}
@media(max-width:850px){
  :root{--bar:58px}
  .layout{display:block}
  #menu{display:flex}
  nav{display:none;position:fixed;left:var(--pad);top:var(--bar);z-index:6;background:var(--pop);border:1px solid var(--line);border-radius:10px;box-shadow:0 10px 30px #0002;padding:14px 22px;max-height:calc(100dvh - var(--bar) - 12px);overflow:auto}
  nav.open{display:block}
  nav b{display:none}
  nav a{padding-left:12px}
  .brand{margin-right:auto;margin-left:12px}
  .brand i{display:none}
  .cover{padding:28px 0}
}
@media(max-width:600px){
  :root{--pad:16px}
  .brand,.settings>span,.actions .restore span{display:none}
  header .wrap{padding-inline:9px}
  .settings{gap:5px}
  .settings .pick-trigger{width:75px;padding-inline:7px}
  #theme{margin:0}
  .settings button,#menu{height:38px}
  #menu{padding:0 5px;font-size:14px}
  .scale button{height:36px}
  h1{font-size:clamp(22px,5.8vw,31px)}
  .cover svg{width:19vw}
  .cover p{font-size:13px}
  .chapter{padding:24px 0 17px}
  .chapter>h2{font-size:21px;gap:11px}
  .chapter>h2 small{font-size:15px}
  main{font-size:15px}
  .chapter>ul:has(strong) li{padding-left:3.3em}
  .example{margin:19px 0}
  .example textarea{font-size:16px;padding:14px}
  .actions{padding:7px;gap:2px}
  .actions button,.actions .copy{height:36px;padding:0 9px}
  .demo .live-tool{padding:16px}
  .chapter>table{font-size:14px}
  .chapter>table :is(th,td){padding:10px 6px 10px 0}
  .chapter>table :is(th,td):first-child{width:5.1em}
  .chapter>table:has(td:first-child code) :is(th,td){display:block;width:100%}
  .chapter>table:has(td:first-child code) td:first-child{width:100%;border:none;padding-bottom:0}
  .chapter>table:has(td:first-child code) thead{display:none}
}
#language{font-weight:600}
@media(max-width:720px){.brand,.settings>span{display:none}}
@media(max-width:470px){
  :root{--pad:12px}
  .settings{gap:3px}
  .settings button,#language,#theme,#more,#less{padding-inline:5px}
  #menu{font-size:0;gap:0}
}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
`;

(async()=>{
const js=(await build.build({
  plugins:[require('./localize.cjs').plugin],
  banner:{js:"globalThis.__qiEnglish=!/^zh(?:-|$)/i.test(navigator.language);"},
  stdin:{contents:`import './core.js';import './controls.js';import {widgets} from './widgets.js';(${start})(widgets,${handbook},${labels(handbook.toString())});`,resolveDir:root},
  bundle:true,write:false,format:'iife',minify:true,target:'chrome105',charset:'utf8'
})).outputFiles[0].text;
const digest=crypto.createHash('sha256').update(js).digest('base64');
const style=build.transformSync(css,{loader:'css',target:'chrome105',minify:true,charset:'utf8'}).code;
if(/url\((?!["']?data:)|@import/i.test(style))throw Error('Handbook styles must be offline');
const head=`<!doctype html>
<html lang="en" id="top"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; font-src data:; style-src 'unsafe-inline'; script-src 'sha256-${digest}'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Quinternion · ${version}</title>
<style>${style}</style></head>
<body><div id="guide"></div>`;
function template(lang){
  const zh=lang==='zh-CN';
  const {title,subtitle,nav,article}=contents(zh);
  const html=`<div><header><div class="wrap">
  <button id="menu" aria-label="Contents" aria-controls="contents" aria-expanded="false">${icon('list')}Contents</button>
  <a href="#top" class="brand">${icon('book')}${esc(productName)}<small>${version}</small></a>
  <div class="settings" role="group" aria-label="Example settings">
    <span>Font</span>
    <select id="font-family" aria-label="Example font">
      <option value="system-ui,sans-serif">Sans</option>
      <option value="Georgia,serif">Serif</option>
      <option value="KaiTi,cursive">Script</option>
      <option value="var(--round)">Round</option>
      <option value="var(--mono)">Mono</option>
    </select>
    <div class="scale">
      <button id="less" aria-label="Smaller text">${icon('minus')}</button>
      <input type="number" id="size" min="10" max="28" value="17" inputmode="numeric" aria-label="Text size">
      <button id="more" aria-label="Larger text">${icon('plus')}</button>
    </div>
    <button id="theme" aria-label="Change theme"></button>
    <button id="language" lang="${zh?'en':'zh-CN'}">${zh?'English':'中文'}</button>
  </div>
</div></header>
<div class="layout wrap"><nav id="contents" aria-label="Contents"><b>Contents</b>${nav}</nav>
<main>
  <div class="cover">
    <div><h1>${esc(title.split(' · ')[1])}</h1><p>${esc(subtitle.split(' · ').at(-1).trim())}</p></div>
    <svg viewBox="0 0 154 104" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
      <path d="M7 62 95 33l52 37-88 29Z" fill="currentColor"/>
      <path d="M7 55 95 26l52 37-88 29Z M7 48 95 19l52 37-88 29Z M7 41 95 12l52 37-88 29Z" fill="var(--paper)"/>
      <path d="M7 41 95 12q20-5 30-10l22 47-88 29Z" fill="var(--paper)"/>
      <path d="m60 40-13 10 23 1m26-24 23 1-13 10M86 23 79 55" stroke-width="2.7"/>
    </svg>
  </div>
  ${article}
  <footer><span>${esc(productName)} · ${version}</span><a href="#top">Top ↑</a></footer>
</main></div></div>`;
  return `<template id="guide-${lang}" data-title="${esc(title)} · ${version}">${zh?labels(html):html}</template>`;
}
const page=head+template('en')+template('zh-CN')+`
<details hidden><summary>ChillRound</summary><pre>${esc(read('assets/type/ChillRound-OFL.txt'))}</pre></details>
<script>${js}</script></body></html>`;
const file=path.join(root,'release',`${productName}-${version}-Widgets.html`);
fs.mkdirSync(path.dirname(file),{recursive:true});
fs.writeFileSync(file,page);
console.log(file,Buffer.byteLength(page),'bytes');
})().catch(e=>{console.error(e);process.exitCode=1;});
