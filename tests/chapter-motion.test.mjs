import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {buildSync} from 'esbuild';

function setup(){
  const window=new EventTarget(),doc=new EventTarget(),motion=new EventTarget(),frames=[];
  let now=0;
  const cue={isConnected:true,
    animate(keyframes,options){
      const a={keyframes,options,cancel(){this.cancelled=true}};frames.push(a);return a;
    }};
  const host={isConnected:true,classList:{remove(){}},
    querySelector(selector){assert.equal(selector,'.chapter-cue');return cue;},
    animate(){assert.fail('moving or fading the manuscript changes glyph rendering')},
    startViewTransition(){assert.fail('chapter selection must not wait for a snapshot')}};
  runInNewContext(readFileSync(new URL('../Shared/ui.js',import.meta.url),'utf8'),{
    document:doc,window,AbortController,performance:{now:()=>now},setTimeout,clearTimeout,matchMedia:()=>motion
  });
  return {host,cue,ui:window.UI,doc,window,frames,motion,advance:n=>{now+=n}};
}
test('only the title rule moves, and chapter selection stays synchronous during rapid navigation',()=>{
  const {host,ui,frames,doc,advance}=setup();
  let count=0;
  ui.dissolve(host,()=>{count++;ui.finishTurn()},1);
  assert.equal(count,1);
  assert.equal(frames.length,1);
  assert.equal(frames[0].keyframes[0].backgroundPositionX,'-100%');
  assert.equal(frames[0].keyframes.at(-1).backgroundPositionX,'200%');
  assert.ok(frames[0].keyframes.every(f=>Object.keys(f).join()==='backgroundPositionX'));
  doc.dispatchEvent(new Event('beforeinput'));
  assert.ok(frames[0].cancelled);
  advance(250);
  ui.dissolve(host,()=>count++,-1);
  assert.equal(frames[1].keyframes[0].backgroundPositionX,'200%');
  assert.equal(frames[1].keyframes.at(-1).backgroundPositionX,'-100%');
  advance(15);
  ui.dissolve(host,()=>count++,1);
  assert.ok(frames[1].cancelled);
  assert.equal(frames.length,2);
  ui.finishTurn();assert.equal(count,3);
});

test('only the latest preview may reveal its first rendered chunk',()=>{
  const {host,ui,frames,advance}=setup();
  let old,current;
  ui.dissolve(host,()=>{old=ui.awaiting()},1);
  advance(250);
  ui.dissolve(host,()=>{current=ui.awaiting()},1);
  old();assert.equal(frames.length,0);
  current();current();assert.equal(frames.length,1);
  frames[0].onfinish();ui.finishTurn();
  assert.ok(!frames[0].cancelled);
});

test('a detached indicator, new input or a rapid preview cannot restart an old motion',()=>{
  const {host,cue,ui,frames,doc,advance}=setup();
  let ready;
  const switchChapter=()=>ui.dissolve(host,()=>{ready=ui.awaiting()},1);
  switchChapter();doc.dispatchEvent(new Event('wheel'));ready();
  switchChapter();ready();
  advance(250);switchChapter();cue.isConnected=false;ready();
  assert.equal(frames.length,0);
});

test('reduced motion, composition and hidden documents change chapters without animation',()=>{
  const {host,ui,window,doc,frames,motion}=setup();
  let n=0;
  motion.matches=true;ui.dissolve(host,()=>n++,1);
  motion.matches=false;window.Writer={composing:true};ui.dissolve(host,()=>n++,1);
  window.Writer.composing=false;doc.hidden=true;ui.dissolve(host,()=>n++,-1);
  assert.equal(n,3);assert.deepEqual(frames,[]);
});

const previewCode=buildSync({
  entryPoints:[fileURLToPath(new URL('../Shared/preview.js',import.meta.url))],
  external:['./fragments.js','./pictures.js'],bundle:true,format:'cjs',write:false
}).outputFiles[0].text;
function previewFixture(){
  const workers=[],frames=[],commits=[],classes=new Set();
  class Worker{
    constructor(){workers.push(this)}
    postMessage(){}
    terminate(){this.terminated=true}
    send(html){this.onmessage({data:html==null?{done:true}:{html,lines:1,size:html.length}})}
  }
  const host={dispatchEvent(){},classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)}};
  const panel={hidden:true,scrollTop:0,children:[],classList:{toggle(){},remove(){}},
    setAttribute(){},removeAttribute(){},focus(){},append(x){this.children.push(x)},
    replaceChildren(...nodes){this.children=nodes;commits.push(nodes.map(x=>x.html))}};
  const Writer={view:{},chapter:{text:'A'},length:10,selectionStatus(){},resize(){},focus(){}};
  const document={querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{}}),
    getElementById:id=>id==='writer'?host:panel};
  const module={exports:{}};
  const helpers={clearLocal(){},forgetPictures(){},mathStyle(){},paint(node,html){node.html=html}};
  runInNewContext(previewCode,{module,require:()=>helpers,document,Event,Worker,Writer,App:{ui:{}},Locale:{},
    performance,clearTimeout,cancelAnimationFrame(){},requestAnimationFrame:fn=>frames.push(fn),
    IntersectionObserver:class {observe(){} disconnect(){}},
    UI:{awaiting:()=>undefined}});
  return {host,panel,classes,commits,frames,Writer,workers,preview:module.exports.Preview};
}

test('source and preview hand off atomically, including delayed, superseded and empty chapters',()=>{
  const {host,panel,classes,commits,Writer,workers,preview}=previewFixture();
  preview.set(true);
  assert.ok(host.inert&&panel.hidden&&!classes.has('reading'));
  workers[0].send('<strong>A</strong>');
  assert.ok(classes.has('reading')&&!panel.hidden&&!panel.inert);
  panel.scrollTop=210;
  Writer.chapter={text:'B'};preview.mount();
  Writer.chapter={text:'C'};Writer.length=150000;preview.mount();
  assert.ok(panel.inert&&workers[1].terminated);
  workers[1].send('stale');
  assert.equal(panel.scrollTop,210);
  assert.deepEqual(commits,[['<strong>A</strong>']]);
  workers[2].send('<strong>C</strong>');
  assert.deepEqual(commits,[['<strong>A</strong>'],['<strong>C</strong>']]);
  assert.equal(panel.scrollTop,0);assert.equal(panel.inert,false);
  Writer.chapter={text:''};Writer.length=0;preview.mount();workers[3].send(null);
  assert.deepEqual(commits.at(-1),[]);
  Writer.chapter={text:'D'};preview.mount();preview.set(false);workers[4].send('late');
  assert.ok(panel.hidden&&!host.inert&&!classes.has('reading'));
  assert.equal(panel.children.length,0);
});
