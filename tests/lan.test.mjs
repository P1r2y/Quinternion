import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createLanRoom} from '../Shared/lan-room.js';
import {open,roomKey,seal,secret} from '../Shared/lan.js';
import {replay} from '../server/wire.mjs';

function snapshot(){
  return {title:'Test', 'chapters/@':['c'], 'chapters/c':{id:'c',text:'A📕Z'},
    'people/@':[], 'queue/@':[], 'story/@':[], 'boards/@':[], 'trash/@':[], 'versions/@':[]};
}
async function setup(t) {
  const room=createLanRoom(snapshot());
  t.after(()=>room.close());
  const {project}=await room.handle('info');
  const a={...project,device:randomUUID()}, b={...project,device:randomUUID()};
  return {a,b,send:room.handle,close:room.close};
}

test('LAN invitation, challenge and message direction are all required',async()=>{
  const code=secret(),key=await roomKey(code),peer=await roomKey(code);
  assert.equal(code.length,22);
  await assert.rejects(roomKey('too-short'));
  const message={action:'sync',input:{text:'稿📕'.repeat(12000)}};
  const frame=await seal(key,'request:hello',message);
  assert.deepEqual(await open(peer,'request:hello',frame),message);
  assert.notEqual(frame,await seal(key,'request:hello',message));
  await assert.rejects(open(await roomKey(secret()),'request:hello',frame));
  await assert.rejects(open(peer,'request:other',frame));
  await assert.rejects(open(peer,'reply:hello',frame));
  await assert.rejects(open(peer,'request:hello',(frame[0]==='A'?'B':'A')+frame.slice(1)));
});

test('LAN exchanges validate edits, deduplicate retries and replay stale writes',async t=>{
  const {a,b,send}=await setup(t);
  const write={...a,request:randomUUID(),delta:true,changes:[['c','c',1,3,'🐈']]};
  const result=await send('sync',write);
  assert.equal(result.revision,2);
  assert.ok(result.accepted);
  const retry=await send('sync',write);
  assert.equal(retry.revision,2);
  assert.ok(retry.accepted);
  const stale=await send('sync',{...write,device:b.device,request:randomUUID()});
  assert.equal(stale.accepted,false);
  assert.equal(replay(snapshot(),stale.batches)['chapters/c'].text,'A🐈Z');
  await assert.rejects(send('sync',{...write,revision:2,request:randomUUID(),changes:[['c','c',0,900,'']]}));
  await assert.rejects(send('sync',{...write,revision:2,request:randomUUID(),changes:[{key:'prefs',value:{}}]}));
  await assert.rejects(send('init',{...a,book:snapshot()}));
  await assert.rejects(send('sync',{...a,id:randomUUID(),changes:[]}));
  assert.equal((await send('info')).project.revision,2);
});

test('LAN roster and long polls wake on edits, leave and room closure',async t=>{
  const {a,b,send,close}=await setup(t);
  for(const [c,name] of [[a,'First'],[b,'Second']])
    await send('presence',{...c,profile:{name,avatar:''}});
  const {roster}=await send('watch',a);
  assert.equal(roster.members[0].name,'Second');
  const next=send('watch',{...a,awareness:{cursor:roster.cursor}});
  await send('sync',{...b,delta:true,request:randomUUID(),changes:[['c','c',0,0,'Hello']]});
  assert.equal((await next).batches[0][0].insert,'Hello');
  const departure=send('watch',{...a,revision:2,awareness:{cursor:roster.cursor}});
  await send('presence',{...b,leave:true});
  const left=await departure;
  assert.equal(left.roster.members.length,0);
  const waiting=send('watch',{...a,revision:2,awareness:{cursor:left.roster.cursor}});
  close();
  await assert.rejects(waiting);
  await assert.rejects(send('info'));
});

test('old LAN revisions fall back to a validated snapshot',async t=>{
  const {a,b,send}=await setup(t);
  for(let revision=1;revision<=515;revision++){
    await send('sync',{...a,revision,request:randomUUID(),changes:[{key:'title',value:'Book '+revision}]});
  }
  const reply=await send('sync',{...b,changes:[]});
  assert.equal(reply.revision,516);
  assert.equal(reply.book.title,'Book 515');
  assert.equal(reply.batches,undefined);
});
