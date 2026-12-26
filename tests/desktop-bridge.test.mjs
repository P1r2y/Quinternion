import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../Windows/desktop-bridge.js',import.meta.url),'utf8');
function bridge(invoke){
  const window={__TAURI__:{core:{invoke},event:{listen:()=>Promise.resolve()}}};
  const context={window,document:{addEventListener(){}},Locale:{message:e=>e.message},TextEncoder};
  runInNewContext(source,context);
  return window.desktop;
}
const bulk=()=>({revision:7,upserts:[{value:{id:'a',text:'渡江🌊\r\n'.repeat(50000)}}]});
test('large native saves use a frozen, lossless snapshot and never retry a rejected commit',async()=>{
  const calls=[];
  const desktop=bridge(async(method,args)=>{calls.push([method,args]);throw Error('no space')});
  const patch=bulk(),pending=desktop.save(patch);
  patch.upserts[0].value.text='still editing';
  await assert.rejects(pending,/no space/);
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],'work_save_bulk');
  assert.deepEqual(JSON.parse(new TextDecoder().decode(calls[0][1])),bulk());
});
test('small writes bypass the bulk transfer path',async()=>{
  const calls=[];
  const desktop=bridge(async(method,args)=>calls.push([method,args]));
  const patch={upserts:[{value:{text:'x'}}]};
  await desktop.save(patch);
  assert.equal(calls[0][0],'work_save');
  assert.equal(calls[0][1].patch,patch);
  assert.equal(calls.length,1);
});
