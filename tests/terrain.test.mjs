import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {randomUUID} from 'node:crypto';
import {prepareScene} from '../Shared/terrain-art.js';
import {encodeTerrain,decodeTerrain,parseMapFile,parseMapHTML,validateTerrain,MAX_HTML} from '../Shared/terrain-format.js';
import {cameraMatrix,hit} from '../Shared/terrain.js';
import {atlasKey,capture,pinsFor} from '../Shared/team-model.js';
import {checkBook} from '../server/wire.mjs';
import {validate} from '../server/validate.mjs';

const hill={name:'Hill',heights:[[0,0,0],[0,15,0],[0,0,0]]};
const ledge={name:'Ledge',vertices:[[5,5,30,'#abcdef'],[90,5,30,'#11cc33'],[50,90,30,'#11cc33']],triangles:[0,1,2]};
const spec={version:1,width:100,height:100,layers:[hill,ledge]};
const tag='<script type="application/json" id="quinternion-map">';
const page=raw=>'<!doctype html>'+tag+JSON.stringify(raw)+'</script>';
const src=encodeTerrain(spec);
const entry={id:'m',name:'Map',src,kind:'terrain',pins:[{id:'p',x:10,y:30,name:'North',links:[]}]};
const verify=state=>validate(state,undefined,validateTerrain);
function mock(desktop){
  const window={validateWork:verify,desktop};
  runInNewContext(readFileSync(new URL('../Shared/store.js',import.meta.url),'utf8'),{N:{uid:randomUUID},window,desktop});
  return window.Store;
}

test('only one inert terrain data block enters local storage',()=>{
  const html=page(spec).replace(tag,"<SCRIPT id='quinternion-map' type='application/json'>")+
    '<script>globalThis.__danger=true</script><img src="https://example.invalid/">';
  assert.equal(parseMapHTML(html),src);
  assert.equal(parseMapHTML(page(JSON.parse(src))),src);
  assert.ok(!src.includes('script')&&!src.includes('example.invalid'));
  assert.equal(globalThis.__danger,undefined);
  for(const text of ['<html></html>',page(spec)+page(spec),tag+'{</script>',tag+'{}',tag+'<script></script>',
    'x'.repeat(MAX_HTML+1)])assert.throws(()=>parseMapHTML(text));
});

test('rejects inconsistent grids, extreme values, unsupported versions and malformed binary indices',()=>{
  for(const layer of [
    {...hill,heights:[[1,1],[1]]},{...hill,heights:[[0,0],[0,0]]},{...hill,heights:[[0,0],[1,Infinity]]},
    {...ledge,triangles:[1,0,3]},{...ledge,triangles:[0,1]},{...ledge,vertices:[[1,2,3,'red']]},
    {...hill,heights:Array(500).fill(Array(500).fill(1))},
  ])assert.throws(()=>encodeTerrain({...spec,layers:[layer]}));
  for(const extra of [{width:0},{height:1e8},{version:2},{layers:[]},{sea:'url(https://example.org)'},{layers:Array(17).fill(hill)}]){
    assert.throws(()=>encodeTerrain({...spec,...extra}));
  }
  const malformed=JSON.parse(src);
  malformed.layers[1].triangles='////////////////';
  assert.throws(()=>validateTerrain(JSON.stringify(malformed)));
  assert.throws(()=>validateTerrain(src.replace('Hill','Hill","extra":"secret')));
});

test('projected coordinates hit the same terrain in both modes and respect hidden layers',()=>{
  const scene=decodeTerrain(src);
  assert.ok(Math.abs(hit(scene,[],50,50).z-30)<.001);
  assert.ok(Math.abs(hit(scene,[1],50,50).z-15)<.001);
  for(const mode of ['2d','3d']){
    const {m}=cameraMatrix(scene,{mode,yaw:.48,tilt:.7,x:3,y:2,zoom:1.5},780,490);
    const x=50,y=32,z=30;
    const p=hit(scene,[],m[0]*x+m[4]*y+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m);
    assert.ok(Math.abs(p.x-x)<.002 && Math.abs(p.y-y)<.002 && Math.abs(p.z-z)<.002);
  }
});

test('backup, trash and pin sharing preserve the local terrain boundary',()=>{
  const book=structuredClone(mock().fresh());
  book.maps=[entry];verify(book);
  const shared=checkBook(capture(book,false,null,null,true));
  assert.ok(!JSON.stringify(shared).includes('Hill'));
  assert.equal(pinsFor({...entry,name:'Renamed',pins:[]},shared)[0].id,'p');
  assert.notEqual(atlasKey(entry),atlasKey({...entry,src:encodeTerrain({...spec,sea:'#cc0022'})}));
  book.maps=[];book.trash=[{kind:'maps',id:'t',items:[entry]}];
  verify(book);assert.ok(!JSON.stringify(capture(book)).includes('Hill'));
  book.trash[0].items=[{...entry,src:'not JSON'}];
  assert.throws(()=>verify(book));
});

test('a pin edit saves the correct immutable source, never a second map or a script',async()=>{
  let patch;
  const store=mock({incremental:true,load:async()=>({}),save:async p=>{patch=p;return {revision:1};}});
  const state=await store.load();state.maps=[structuredClone(entry)];
  await store.save(state);
  state.maps[0].pins[0].name='West';await store.save(state,new Set(['pins']));
  assert.equal(patch.upserts.length,1);
  assert.equal(patch.upserts[0].value.src,src);
  assert.equal(patch.upserts[0].value.pins[0].name,'West');
  await store.save(state,new Set(['maps']));assert.equal(patch.upserts.length,0);
});
const appearance={
  light:[50,40,40,65],frame:[94,90],relief:1,lift:1.5,contours:true,seabed:[[],[],[]],
  layers:[{parts:[],rivers:[0,1],emissive:false},{parts:[[0,3,50,35,20,5]],rivers:[],emissive:true}]
};

test('a new illustration keeps shared pin keys, backup links and native key-order round-trips',()=>{
  const upgraded=parseMapFile(page({...spec,appearance}));
  assert.equal(upgraded.src,src);
  const map={...entry,...upgraded},book=structuredClone(mock().fresh());
  assert.equal(atlasKey(map),atlasKey(entry));
  book.maps=[map];verify(book);
  assert.ok(!JSON.stringify(checkBook(capture(book,false,null,null,true))).includes('seabed'));
  const reordered=Object.fromEntries(Object.entries(upgraded.appearance).reverse());
  validateTerrain(src,reordered);
  const scene=decodeTerrain(src,reordered);
  prepareScene(scene);
  assert.equal(scene.layers[1].cliffs.indices.length,45);
  assert.ok(Math.abs(hit(scene,[],50,50).z-40)<.002);
  assert.ok(Math.abs(hit(scene,[1],50,50).z-15)<.002);
  const {m}=cameraMatrix(scene,{mode:'3d',yaw:.3,tilt:1.25,x:0,y:0,zoom:1},812,340);
  for(const {positions:p} of scene.layers)for(let i=0;i<p.length;i+=3){
    assert.ok(Math.abs(m[0]*p[i]+m[4]*p[i+1]+m[12])<1);
    assert.ok(Math.abs(m[1]*p[i]+m[5]*p[i+1]+m[9]*p[i+2]+m[13])<1);
  }
});

test('rejects invalid layer runs, line indices and non-path data before rendering',()=>{
  const invalid=[
    {light:[0,0,0,0]},{frame:[0,100]},{lift:9},{hidden:'extra'},
    {seabed:[['M0 0<script>'],[],[]]},{layers:[]},
    ...[{parts:[[0,10,1,1,2,2]]},{rivers:[0,100]},{rivers:[1]},{emissive:'yes'}].map(bad=>({
      layers:[{...appearance.layers[0],...bad},appearance.layers[1]]
    }))
  ];
  for(const change of invalid){
    const style={...appearance,...change};
    assert.throws(()=>parseMapFile(page({...spec,appearance:style})));
    assert.throws(()=>validateTerrain(src,style));
  }
});
