import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

function setup(){
  const window=new EventTarget(),doc=new EventTarget(),motion=new EventTarget(),frames=[];
  let now=0;
  const host={isConnected:true,classList:{remove(){}},
    startViewTransition(){assert.fail('chapter selection must not wait for a snapshot')},
    animate(keyframes,options){
      const a={keyframes,options,cancel(){this.cancelled=true}};frames.push(a);return a;
    }};
  runInNewContext(readFileSync(new URL('../Shared/ui.js',import.meta.url),'utf8'),{
    document:doc,window,AbortController,performance:{now:()=>now},setTimeout,clearTimeout,matchMedia:()=>motion
  });
  return {host,ui:window.UI,doc,window,frames,motion,advance:n=>{now+=n}};
}
test('chapter content changes synchronously, stays visible and yields immediately to editing',()=>{
  const {host,ui,frames,doc,advance}=setup();
  let count=0;
  ui.dissolve(host,()=>{count++;ui.finishTurn()},1);
  assert.equal(count,1);
  assert.equal(frames.length,1);
  assert.ok(frames[0].keyframes.every(f=>f.opacity>0));
  assert.equal(frames[0].keyframes[0].translate,'0px 4px');
  doc.dispatchEvent(new Event('beforeinput'));
  assert.ok(frames[0].cancelled);
  advance(250);
  ui.dissolve(host,()=>count++,-1);
  assert.equal(frames[1].keyframes[0].translate,'0px -4px');
  advance(15);
  ui.dissolve(host,()=>count++,1);
  assert.ok(frames[1].cancelled);
  assert.equal(frames[2].keyframes[0].translate,'0px 0px');
  assert.ok(frames[2].options.duration<frames[1].options.duration);
  ui.finishTurn();assert.equal(count,3);
});

test('only the latest preview may reveal its first rendered chunk',()=>{
  const {host,ui,frames}=setup();
  let old,current;
  ui.dissolve(host,()=>{old=ui.awaiting()},1);
  ui.dissolve(host,()=>{current=ui.awaiting()},1);
  old();assert.equal(frames.length,0);
  current();current();assert.equal(frames.length,1);
  frames[0].onfinish();ui.finishTurn();
  assert.ok(!frames[0].cancelled);
});

test('reduced motion, composition and hidden documents change chapters without animation',()=>{
  const {host,ui,window,doc,frames,motion}=setup();
  let n=0;
  motion.matches=true;ui.dissolve(host,()=>n++,1);
  motion.matches=false;window.Writer={composing:true};ui.dissolve(host,()=>n++,1);
  window.Writer.composing=false;doc.hidden=true;ui.dissolve(host,()=>n++,-1);
  assert.equal(n,3);assert.deepEqual(frames,[]);
});
