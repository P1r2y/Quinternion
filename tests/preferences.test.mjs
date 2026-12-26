import test from 'node:test';
import assert from 'node:assert/strict';
import {loaded,snapshot,restoreVersion} from '../Shared/chapter-history.js';
import {checked,defaults,parseSettings,fields,matchesSetting} from '../Shared/setting-schema.js';
import {imageSize,prepareBackground,imageKey} from '../Shared/background-image.js';
import {readFileSync} from 'node:fs';

test('setting.json contains general settings only, and never accepts secrets or executable styles',()=>{
  const sample=defaults(false);
  assert.deepEqual(parseSettings(JSON.stringify(sample)),sample);
  assert.deepEqual(parseSettings('\uFEFF{}',true),defaults(true));
  for(const k of ['auth','agent.key','avatar','profile','agent.url','permission','agent.customURL','__proto__','constructor']){
    assert.throws(()=>parseSettings(JSON.stringify({[k]:'not allowed'})));
  }
  for(const [k,v] of [['editor.fontSize','12'],['editor.lineHeight',1.751],['editor.fontFamily','arial; color:red'],
    ['backup.include',['people']],['backup.include',['chapters','chapters']],['backup.include',['chapters','cloud']],
    ['backup.format','exe'],['history.maxMB',-1],['history.backupCopies',51],['history.perChapter',0],['ui.language','fr'],
    ['appearance.transparency',101],['appearance.colors',{...sample['appearance.colors'],paper:'url(fake)'}],
    ['appearance.colors',{...sample['appearance.colors'],paper:'#000000',text:'#000000'}]]){
    assert.throws(()=>checked(k,v),err=>err.key===k);
  }
  const configured=parseSettings('{"appearance.theme":"custom","history.perChapter":3,"appearance.transparency":40}');
  assert.equal(configured['history.perChapter'],3);
  assert.equal(configured['appearance.transparency'],40);
  assert.equal(configured['history.backupCopies'],12);
  assert.throws(()=>checked('ui.scale',130,true));
  assert.equal(checked('ui.scale',130,false),130);
});
test('setting search supports visible text, property names, mixed keywords and @modified',()=>{
  const base=defaults(),s={...base,'history.perChapter':2};
  for(const term of ['历史','PerChApter','history.perChapter','历史 perChapter','@modified 历史']){
    assert.ok(matchesSetting(term,'本机历史 条数',['history.perChapter'],s,base));
  }
  assert.equal(matchesSetting('@modified','历史',['history.maxMB'],s,base),false);
  assert.equal(matchesSetting('密钥','字号',['editor.fontSize'],s,base),false);
  assert.notEqual(defaults()['appearance.colors'],base['appearance.colors']);
});
test('wallpapers accept only a local generated WebP name and keep opacity separate from window transparency',()=>{
  const name='qi-bg-'+ 'a'.repeat(64)+'.webp';
  assert.equal(defaults()[imageKey],'');
  const data=parseSettings(JSON.stringify({[imageKey]:name,'appearance.imageOpacity':41,'appearance.transparency':9}));
  assert.equal(data[imageKey],name);
  assert.equal(data['appearance.imageOpacity'],41);
  assert.equal(data['appearance.transparency'],9);
  assert.ok(matchesSetting('@modified 图片',fields[imageKey].label,[imageKey],data,defaults()));
  for(const path of ['../'+name,'C:\\'+name,'data:image/png;base64,foo','https://example.test/a','file:///wallpaper.jpg',
    name.replace('.webp','.svg'),name.toUpperCase(),name+'\n',true,null,[]]){
    assert.throws(()=>checked(imageKey,path),e=>e.key===imageKey);
  }
  for(const x of [-1,101,3.5,'12'])assert.throws(()=>checked('appearance.imageOpacity',x));
});
test('image import enforces input and decoded size limits without stretching or upsampling',async()=>{
  assert.deepEqual(imageSize(640,480,false),[640,480]);
  assert.deepEqual(imageSize(3840,2160,false),[2560,1440]);
  assert.deepEqual(imageSize(2160,3840,true),[1152,2048]);
  const [w,h]=imageSize(6000,6000,false);
  assert.equal(w,h);assert.ok(w<=2050);
  for(const dims of [[0,20],[1000000,2],[10000,9000]])assert.throws(()=>imageSize(...dims,false));
  await assert.rejects(prepareBackground({size:21*1024*1024,type:'image/png'}),/20 MB/);
  await assert.rejects(prepareBackground({size:10,type:'image/svg+xml'}),/PNG/);
});
test('opening, importing or estimating a chapter never performs history pruning',()=>{
  const chapter={id:'a',text:'restored',title:'title'};
  const book={chapters:[chapter],versions:Array.from({length:23},(_,i)=>({chapterId:'a',text:'v'+i,at:i}))};
  const settings={...defaults(),'history.perChapter':7};
  loaded(book);
  let n=0;
  const save=(force,before=false)=>snapshot(book,chapter,settings,force,before,()=>String(++n));
  for(const force of [true,false,true])assert.equal(save(force),false);
  assert.equal(book.versions.length,23);
  chapter.text+='!';
  assert.equal(save(true),true);assert.equal(book.versions.length,7);
  assert.equal(save(true),false);
  chapter.text+='?';
  assert.equal(save(false),false);
  assert.equal(book.versions.length,7);
  book.cloud={id:'shared'};
  assert.equal(save(true),true);assert.equal(book.versions.length,8);
});
test('an explicit pre-edit snapshot still protects a restored chapter for undo',()=>{
  const chapter={id:'a',title:'before',text:'original'};
  const book={chapters:[chapter],versions:[]};
  loaded(book);
  assert.ok(snapshot(book,chapter,defaults(),true,true,()=>'v'));
  assert.equal(book.versions[0].text,'original');
});
test('restoring just after launch keeps the newer draft even at one version per chapter',()=>{
  const chapter={id:'a',title:'Title',text:'latest'};
  const old={chapterId:'a',id:'old',title:'Title',text:'first',at:1};
  const book={chapters:[chapter],versions:[old]};
  const opts={...defaults(),'history.perChapter':1};
  loaded(book);
  assert.equal(restoreVersion(book,chapter,old,opts,()=> 'latest'),true);
  assert.equal(chapter.text,'first');
  assert.equal(snapshot(book,chapter,opts,true,false,()=> 'automatic'),false);
  assert.deepEqual(book.versions.map(v=>v.text),['latest']);
  assert.equal(restoreVersion(book,chapter,book.versions[0],opts,()=> 'copy'),true);
  assert.equal(chapter.text,'latest');
  assert.deepEqual(book.versions.map(v=>v.text),['first']);
  chapter.text='长'.repeat(350000);
  assert.equal(restoreVersion(book,chapter,old,{...opts,'history.maxMB':1},()=> 'big'),null);
  assert.equal(chapter.text.length,350000);
  assert.deepEqual(book.versions.map(v=>v.text),['first']);
});
test('both native preference bridges know the editable keys',()=>{
  const windows=readFileSync(new URL('../Windows/src/options.rs',import.meta.url),'utf8');
  const android=readFileSync(new URL('../Android/src/AgentSettings.java',import.meta.url),'utf8');
  const keys=android.match(/it\.next\(\)\.matches\("([^"]+)"/)[1];
  const allowed=new RegExp('^(?:'+keys.replaceAll('\\\\','\\')+')$');
  for(const key of Object.keys(fields)){
    assert.ok(windows.includes('"'+key+'"'),key);
    assert.ok(allowed.test(key),key);
  }
  assert.ok(!allowed.test('agent.key'));
});
