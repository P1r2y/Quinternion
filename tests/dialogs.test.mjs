import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const code=readFileSync(new URL('../Shared/ui.js',import.meta.url),'utf8');

// Test the transition contract without starting WebView2 or opening a real book.
function fixture(reduced=false){
  const observers=[],animations=[],window={};
  class Observer{
    constructor(handler){this.handler=handler;observers.push(this);}
    observe(node){this.node=node;}
    disconnect(){this.node=null;}
  }
  const node={
    offsetWidth:380,offsetHeight:250,isConnected:true,
    contains:n=>node===n,classList:{add(){},remove(){}},
    getBoundingClientRect(){return this.visible||{width:this.offsetWidth,height:this.offsetHeight};},
    animate(frames,options){
      const animation={frames,options,cancel(){this.cancelled=true;}};
      animations.push(animation);
      return animation;
    }
  };
  runInNewContext(code,{
    window,document:{addEventListener(){},hidden:false},
    getComputedStyle:node=>node.style||{scale:'1',translate:'none',opacity:'1'},
    matchMedia:()=>({matches:reduced,addEventListener(){}}),
    innerHeight:800,innerWidth:1000,ResizeObserver:Observer,MutationObserver:Observer,queueMicrotask,WeakMap,
  });
  return {ui:window.UI,observers,animations,node};
}

test('a second dialog starts at the current frame and only interpolates its dimensions',async()=>{
  const {ui,node,observers,animations}=fixture();
  const dispose=ui.watchDialog(node,{width:450,height:540});
  node.offsetHeight=300;
  await Promise.resolve();
  const first=animations[0];
  assert.equal(first.frames[0].width,'450px');
  assert.equal(first.frames[0].height,'540px');
  assert.equal(first.frames[1].height,'300px');
  assert.deepEqual(Object.keys(first.frames[1]).sort(),['height','width']);
  node.visible={width:400,height:360};
  node.offsetHeight=432;
  observers.find(o=>o.node).handler();
  assert.ok(first.cancelled);
  assert.equal(animations[1].frames[0].height,'360px');
  assert.equal(animations[1].frames[1].height,'432px');
  node.visible={width:394,height:420};
  assert.equal(dispose().height,420);
  assert.ok(animations[1].cancelled);
  assert.ok(observers.every(o=>!o.node));
  first.onfinish();
  assert.equal(animations.length,2);
});

test('a settled dialog consumes no frames at rest, and releases observers on close',async()=>{
  const {ui,node,observers,animations}=fixture();
  const dispose=ui.watchDialog(node);
  await Promise.resolve();
  assert.equal(animations.length,0);
  ui.resizeHeight(node,()=>{node.offsetHeight=310;});
  const [animation]=animations;
  assert.equal(animation.frames[0].height,'250px');
  assert.equal(animation.frames[1].height,'310px');
  animation.onfinish();
  for(let i=0;i<8;i++)observers.find(o=>o.node).handler();
  assert.equal(animations.length,1);
  dispose();
  assert.ok(observers.every(o=>!o.node));
});

test('reduced motion and closing before the first paint never start an animation',async()=>{
  for(const reduced of [true,false]){
    const {ui,node,observers,animations}=fixture(reduced);
    const dispose=ui.watchDialog(node,{width:500,height:500});
    if(reduced){
      await Promise.resolve();
      ui.resizeHeight(node,()=>{node.offsetHeight=420;});
      assert.equal(node.offsetHeight,420);
    }
    dispose();
    await Promise.resolve();
    assert.equal(animations.length,0);
    assert.ok(observers.every(o=>!o.node));
  }
});
test('floating surfaces share entry and exit motion and reverse without hiding a reopened panel',()=>{
  const {node,ui,animations}=fixture();
  let hidden=false;
  ui.openSurface(node);
  const first=animations.at(-1);
  assert.equal(first.options.duration,180);
  assert.equal(first.frames.at(-1).scale,'1');
  node.style={scale:'.99',opacity:'.68',translate:'none'};
  ui.closeSurface(node,()=>{hidden=true;});
  const exit=animations.at(-1),stale=exit.onfinish;
  assert.equal(exit.options.duration,135);
  assert.equal(node.inert,true);
  assert.equal(exit.frames[0].opacity,'.68');
  assert.equal(first.cancelled,true);
  node.style={scale:'.98',opacity:'.45',translate:'none'};
  ui.openSurface(node);
  assert.equal(node.inert,false);
  assert.equal(animations.at(-1).frames[0].opacity,'.45');
  stale();
  assert.equal(hidden,false);
  animations.at(-1).onfinish();
  ui.closeSurface(node,()=>{hidden=true;});
  animations.at(-1).onfinish();
  assert.equal(hidden,true);
});
test('only the backdrop fades for modal dialogs, and reduced motion tears down immediately',()=>{
  const {node,ui,animations}=fixture();
  const veil={animate:node.animate};
  ui.openSurface(node,{veil});
  assert.equal(animations.length,2);
  assert.equal(animations[0].frames[0].opacity,undefined);
  assert.equal(animations[1].frames[0].opacity,'0');
  animations[0].onfinish();
  assert.ok(animations.every(a=>a.cancelled));
  const low=fixture(true);
  let exits=0;
  low.ui.openSurface(low.node);
  low.ui.closeSurface(low.node,()=>exits++);
  assert.equal(exits,1);
  assert.equal(low.animations.length,0);
});
