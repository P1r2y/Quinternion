import test from 'node:test';
import assert from 'node:assert/strict';
import {fitWindow,resizeWindow} from '../Shared/floating-window.js';

const rect={x:137,y:90,width:440,height:380};
test('chat resizing preserves the opposite edge, including minimum bounds',()=>{
  for(const edge of ['n','ne','e','se','s','sw','w','nw']){
    for(const delta of [32,3000,-3000]){
      const next=resizeWindow(rect,edge,delta,delta,1000,750);
      assert.ok(next.x>=8&&next.y>=8&&next.x+next.width<=992&&next.y+next.height<=742);
      assert.ok(next.width>=310&&next.height>=254);
      if(edge.includes('w'))assert.equal(next.x+next.width,rect.x+rect.width);
      else assert.equal(next.x,rect.x);
      if(edge.includes('n'))assert.equal(next.y+next.height,rect.y+rect.height);
      else assert.equal(next.y,rect.y);
    }
  }
});
test('a narrow or keyboard-reduced viewport clamps without changing saved bounds',()=>{
  assert.deepEqual(fitWindow(rect,rect.width,rect.height,267,240),{x:8,y:8,width:251,height:224});
  assert.deepEqual(fitWindow(rect,rect.width,rect.height,1000,750),rect);
  const moved=fitWindow({x:10000,y:-2000},360,400,1000,700);
  assert.deepEqual(moved,{x:632,y:8,width:360,height:400});
});
