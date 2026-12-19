import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRequest,extract} from '../Shared/agent-worker.js';
import {fileLabel,fileLookup,mediaKind,offeredFiles} from '../Shared/agent-file-format.js';
import {checkFile,decodeText} from '../Shared/agent-media.js';
import {library,conversations,bookKey,fileRecord,randomId} from '../Shared/agent-storage.js';
import {permissions} from '../Shared/agent-permissions.js';

const base={name:'test',message:'read',mode:'ask',model:'example',history:[],context:{},scope:'none'};
const file={name:'甲.md',id:'abcd'.repeat(6),kind:'uploads',session:'ef10'.repeat(6),size:123};
test('attachments use the correct provider types, preserve timestamps and never enter prior messages',()=>{
  const attachments=[{...file,type:'text',text:'sample'},{...file,type:'video',images:[{at:1.25,data:'data:image/jpeg;base64,/9j/'}]},
    {...file,type:'pdf',name:'notes.pdf',pdf:'data:application/pdf;base64,JVBERi0='}];
  const history=[{role:'assistant',content:'previous'}];
  for(const protocol of ['responses','chat']){
    const request=buildRequest({...base,protocol,history,attachments});
    const messages=request.input||request.messages,parts=messages.at(-1).content;
    assert.equal(messages.at(-2).content,'previous');
    assert.equal(parts[0].text,'read');
    assert.match(parts[1].text,/sample/);assert.match(parts[3].text,/1\.25 s/);
    if(protocol==='responses'){
      assert.equal(parts[4].type,'input_image');assert.equal(parts[4].image_url,attachments[1].images[0].data);
      assert.equal(parts[6].type,'input_file');assert.equal(parts[6].file_data,attachments[2].pdf);
    }else{
      assert.equal(parts[4].image_url.url,attachments[1].images[0].data);
      assert.equal(parts[6].file.filename,'notes.pdf');
    }
    const fresh=buildRequest({...base,protocol,history});
    assert.equal((fresh.input||fresh.messages).at(-1).content,'read');
    assert.doesNotMatch(JSON.stringify(fresh),/base64,/);
  }
});
test('chat persona and writing conventions are independent and omitted when unset',()=>{
  const prompt=(persona,style)=>buildRequest({...base,persona,style,protocol:'responses'}).instructions;
  assert.match(prompt('friendly','terse'),/Chat voice only[^\n]*friendly/);
  assert.match(prompt('friendly','terse'),/Writer preferences[^\n]*terse/);
  assert.doesNotMatch(prompt('friendly',''),/Writer preferences:/);
  assert.doesNotMatch(prompt('','terse'),/Chat voice only/);
});
test('generated downloads are opt-in, inert text files with safe filenames',()=>{
  const reply='~~~file:story.md\nHello\n~~~\n~~~file:binary.exe\nignored\n~~~';
  assert.deepEqual(offeredFiles(reply),[{name:'story.md',text:'Hello\n'}]);
  assert.equal(offeredFiles('~~~file:notes.txt\nunfinished').length,0);
  assert.ok(!offeredFiles('~~~file:../note.txt\na\n~~~')[0].name.includes('/'));
});
test('local file lookup is a separate read-only operation, never a write request in a code example',()=>{
  const tag='<qi>{"op":"find_file","query":"设定"}</qi>';
  assert.equal(fileLookup(tag,true),'设定');
  assert.equal(fileLookup(tag,false),undefined);
  assert.equal(fileLookup('~~~\n'+tag+'\n~~~',true),undefined);
  assert.equal(fileLookup(tag+tag,true),undefined);
  assert.throws(()=>extract(tag,'review'),/agent.action/);
  assert.equal(permissions().bookFiles,false);
});
test('only bounded known files and normalized IDs enter the session library',async()=>{
  assert.equal(fileLabel('../../test.txt').includes('/'),false);
  assert.equal(mediaKind('稿件.DOCX'),'office');
  assert.equal(mediaKind('run.exe'),'');
  assert.throws(()=>checkFile({name:'x.webm',size:193*1024*1024}),/fileLimit/);
  assert.equal(fileRecord({...file,session:'../outside'}),null);
  assert.equal(fileRecord({...file,name:'../outside.txt'}),null);
  assert.equal(await decodeText(new Blob([new Uint8Array([255,254,65,0])])),'A');
  assert.notEqual(await bookKey('a'),await bookKey('b'));
  assert.notEqual(randomId(),randomId());
  const seen=[];
  const desk=library('book-a',async req=>{
    seen.push(req);
    assert.equal(req.session,file.session);
    if(req.action==='list')return [file,{...file,name:'../bad.txt'}];
    if(req.action==='get')return Buffer.alloc(123,65).toString('base64');
  });
  const rows=await desk.find(file.session,'甲');
  assert.equal(rows.length,1);assert.equal(rows[0].name,file.name);
  assert.equal(seen[0].book,await bookKey('book-a'));
});
test('restoring chats keeps files and drafts without restoring automatic writes or web access',async()=>{
  const old=globalThis.window;globalThis.window={desktop:{rust:true}};
  try{
    const map=new Map(),files={async call(action,{session,value}){
      if(action==='load_chat')return map.get(session)||null;
      if(action==='delete_chat')return map.delete(session);
      if(action==='save_chat')map.set(session,value);
    }};
    const one=conversations(files,assert.fail);
    await one.load();
    const t={id:randomId(),title:'Old',records:[{message:'test',reply:'result',files:[file]}],draft:'unfinished',files:[{row:file}],
      web:true,mode:'auto',scope:'book',rights:permissions(),job:{body:'sensitive request'}};
    one.save(t,true);await one.flush();
    const two=conversations(files,assert.fail);await two.load();
    const back=await two.get(two.last);
    assert.equal(back.mode,'review');assert.equal(back.scope,'near');assert.equal(back.web,undefined);
    assert.equal(back.draft,t.draft);assert.equal(back.files[0].id,file.id);
    assert.equal(back.records[0].reply,'result');
    assert.ok(!JSON.stringify(back).includes('sensitive request'));
    await two.drop(t.id);assert.equal(two.catalogue.size,0);
  }finally{if(old)globalThis.window=old;else delete globalThis.window;}
});
