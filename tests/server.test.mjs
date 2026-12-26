import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { replay } from '../server/wire.mjs';
import { gzipSync } from 'node:zlib';
import { management } from '../server/runtime.mjs';

const fixture = () => ({
  title: '', 'chapters/@': ['c'], 'chapters/c': { id: 'c', title: '', text: '' },
  'people/@': [], 'queue/@': [], 'story/@': [], 'boards/@': [], 'trash/@': [], 'versions/@': [],
});
const secret = () => randomBytes(32).toString('hex');

// Every scenario owns its listener, database and credentials. A restart keeps only the data.
async function service(t, activeBooks = 8) {
  const archive = fileURLToPath(new URL('../clear_/test/', import.meta.url));
  mkdirSync(archive, { recursive: true });
  const directory = mkdtempSync(join(archive, 'sync-'));
  const adminCode = secret(), defaultCode = secret();
  let base, child, closed;
  async function stop() {
    if (!child) return;
    const timer = setTimeout(() => child.kill(), 5000);
    try {
      if (child.connected) child.send({ type: 'stop' });
      const [code] = await closed;
      assert.equal(code, 0, 'sync server exited cleanly');
    } finally {
      clearTimeout(timer);
      child = null;
    }
  }
  async function start() {
    child = fork(new URL('../server/server.mjs', import.meta.url), [], {
      cwd: directory, execArgv: [], windowsHide: true, stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      env: {
        ...process.env,
        QUINTERNION_BIND: '127.0.0.1', QUINTERNION_PORT: '0', QUINTERNION_DATA: directory,
        QUINTERNION_CONTAINER: '0', QUINTERNION_ACTIVE_BOOKS: String(activeBooks),
        QUINTERNION_MAX_MEMBERS: '8', QUINTERNION_TOKEN: defaultCode, QUINTERNION_ADMIN_TOKEN: adminCode,
      },
    });
    closed = once(child, 'exit');
    const [message] = await Promise.race([
      once(child, 'message', { signal: AbortSignal.timeout(10000) }), closed,
    ]);
    assert.equal(message?.type, 'ready');
    base = 'http://127.0.0.1:' + message.port;
  }
  async function post(path, token, body, expected = 200) {
    const response = await fetch(base + path, {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    const payload = await response.json();
    assert.equal(response.status, expected, path + ' ' + (body.action || ''));
    return payload;
  }
  t.after(stop);
  await start();
  const admin = (action, fields = {}, status) => post('/admin/api', adminCode, { action, ...fields }, status);
  const client = (path, code) => (method, body = {}, status) => post(path + '/v1/' + method, code, body, status);
  async function book(team = 'default', book = 'main') {
    const { path } = await admin('status', { team, book });
    const { code } = await admin('code', { team, book });
    return { path, code, api: client(path, code) };
  }
  return { admin, book, client, directory, post, get base(){return base;}, restart: async () => { await stop(); await start(); } };
}

test('teams and books keep independent addresses, codes and data', async t => {
  const { admin, book, client, post } = await service(t);
  const root = await book();
  assert.equal(root.path, '');
  await post('/admin/api', root.code, { action: 'status' }, 401);
  assert.equal((await root.api('info')).project, null);
  const { project } = await root.api('init', { book: fixture() });
  await root.api('init', { book: fixture() }, 409);
  assert.deepEqual((await client('/default', root.code)('info')).project, project);

  await admin('create', { name: 'north' });
  await admin('create', { name: 'south' });
  await admin('create', { name: 'north' }, 409);
  await admin('addBook', { team: 'north', name: 'novel' });
  const north = await book('north'), south = await book('south'), other = await book('north', 'novel');
  assert.deepEqual([north.path, south.path, other.path], ['/north', '/south', '/north/novel']);
  await client(north.path, root.code)('info', {}, 401);
  await client(south.path, north.code)('info', {}, 401);
  await client(other.path, north.code)('info', {}, 401);
  await north.api('init', { book: { ...fixture(), title: 'North' } });
  assert.equal((await south.api('info')).project, null);
  assert.equal((await other.api('info')).project, null);
  await other.api('init', { book: { ...fixture(), title: 'Novel' } });
  assert.equal((await client('/north/main', north.code)('info')).title, 'North');
  await admin('pauseBook', { team: 'north', book: 'novel' });
  await other.api('info', {}, 423);
  assert.equal((await north.api('info')).title, 'North');
  await admin('resumeBook', { team: 'north', book: 'novel' });
  assert.equal((await other.api('info')).title, 'Novel');
});

const tinyWebp = 'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
const imageHash = createHash('sha256').update(Buffer.from(tinyWebp,'base64')).digest('hex');
const photo = '![图](quinternion-image:'+imageHash+')';
const upload = {op:'put',data:tinyWebp,thumb:tinyWebp,name:'雨'};

test('image deletion reviews current locations, rejects stale confirmation and preserves the text', async t => {
  const {book,restart}=await service(t);
  const {api}=await book();
  const initial=fixture();
  initial['chapters/c']={id:'c',title:'渡口',text:'第一行\n'+photo+' '+photo,summary:photo};
  initial['people/@']=['p'];
  initial['people/p']={id:'p',name:'云',fields:[{key:'肖像',value:photo}]};
  initial['trash/@']=['t'];
  initial['trash/t']={id:'t',kind:'chapters',items:[{id:'gone',title:'旧稿',text:photo}]};
  initial['versions/@']=['v'];
  initial['versions/v']={id:'v',chapterId:'c',title:'旧渡口',at:1700000000000,text:'\n\n'+photo};
  const {project}=await api('init',{book:initial});
  const image=(options,status)=>api('images',{id:project.id,...options},status);
  assert.equal((await image(upload)).hash,imageHash);
  const page=await image({op:'list'});
  assert.ok(page.referencePreview);
  const {seq,count,hash}=page.items[0],target={seq,count,hash};
  const review=await image({op:'references',...target});
  assert.equal(review.last,true);
  assert.equal(review.total,5);
  assert.deepEqual(review.items.map(x=>[x.kind,x.title,x.field,x.line,x.count]),[
    ['chapters','渡口','text',2,2],['chapters','渡口','summary',1,1],
    ['people','云','fields',1,1],['chapters','旧稿','text',1,1],['versions','旧渡口','text',3,1]
  ]);
  assert.equal(review.items[2].part,'肖像');
  assert.equal(review.items[3].trash,true);
  assert.equal(review.items[4].at,1700000000000);
  assert.ok(!JSON.stringify(review).includes('第一行'));
  assert.ok((await image({op:'delete',...target})).blocked);
  assert.equal((await image({op:'get',hash})).data,tinyWebp);
  const device=randomUUID();
  const change=await api('sync',{...project,device,request:randomUUID(),delta:true,changes:[['c','c',0,0,photo+'\n']]});
  const changed=await image({op:'delete',...target,confirmation:review.confirmation});
  assert.ok(changed.changed);
  assert.equal(changed.total,6);
  assert.equal((await image({op:'get',hash})).data,tinyWebp);
  const watch=api('watch',{id:project.id,revision:change.revision,device,pictureVersion:page.version});
  const deleted=await image({op:'delete',...target,confirmation:changed.confirmation});
  assert.ok(deleted.removed&&deleted.last);
  assert.equal((await watch).pictureVersion,deleted.version);
  assert.deepEqual((await image({op:'status',hashes:[hash]})).missing,[hash]);
  await image({op:'status',hashes:Array(101).fill(hash)},422);
  await image({op:'get',hash},404);
  assert.equal((await image({op:'get',hash,reportMissing:true})).missing,true);
  await restart();
  assert.equal((await image({op:'list'})).items.length,0);
  const {book:restored}=await api('sync',{id:project.id,revision:0,device,changes:[]});
  initial['chapters/c'].text=photo+'\n'+initial['chapters/c'].text;
  assert.deepEqual(restored,initial);
  await image(upload);
  assert.deepEqual((await image({op:'status',hashes:[hash]})).missing,[]);
  assert.equal((await image({op:'get',hash})).data,tinyWebp);
});

test('deleting duplicate uploads never removes a remaining copy or reuses an obsolete review',async t=>{
  const {book}=await service(t);
  const {api}=await book(),initial=fixture();
  initial['chapters/c'].text=Array(35).fill(photo).join('\n');
  const {project}=await api('init',{book:initial});
  const image=options=>api('images',{id:project.id,...options});
  await image(upload);await image(upload);
  const [first,second]=(await image({op:'list'})).items.map(({hash,seq,count})=>({hash,seq,count}));
  const a=await image({op:'references',...first}),b=await image({op:'references',...second});
  assert.equal(a.last,false);
  assert.equal(a.total,35);
  assert.equal(a.items.length,32);
  const tail=await image({op:'references',...first,offset:a.next,confirmation:a.confirmation});
  assert.deepEqual(tail.items.map(x=>x.line),[33,34,35]);
  assert.equal(tail.previous,0);
  assert.equal(tail.next,null);
  assert.equal((await image({op:'delete',...first,confirmation:a.confirmation})).last,false);
  const stale=await image({op:'delete',...second,confirmation:b.confirmation});
  assert.ok(stale.changed&&stale.last);
  assert.equal((await image({op:'get',hash:imageHash})).data,tinyWebp);
  await image(upload);
  const latest=(await image({op:'list'})).items[0];
  await image({op:'merge'});
  assert.ok((await image({op:'delete',hash:imageHash,seq:latest.seq,count:1})).stale);
  const merged={hash:imageHash,seq:latest.seq,count:2};
  const {confirmation}=await image({op:'references',...merged});
  assert.ok((await image({op:'delete',...merged,confirmation})).removed);
  assert.deepEqual((await image({op:'list'})).items,[]);
});

test('merged gallery results retain names and authors of the original uploads',async t=>{
  const {book}=await service(t);
  const {api}=await book();
  const {project}=await api('init',{book:fixture()});
  const image=options=>api('images',{...options,id:project.id});
  await image({...upload,uploader:'Alice',name:'Mountains'});
  await image({...upload,uploader:'Bob',name:'River'});
  await image({op:'merge'});
  for(const query of ['alice','mountains','Bob','River']){
    const result=await image({op:'list',query});
    assert.equal(result.items.length,1);
    assert.equal(result.items[0].count,2);
  }
});

test('two writers can retry, catch up and continue without a duplicate edit', async t => {
  const { book, restart } = await service(t);
  const { api } = await book();
  const initial = fixture();
  const { project } = await api('init', { book: initial });
  const a = randomUUID(), b = randomUUID();
  const edit = { ...project, device: a, request: randomUUID(), delta: true, changes: [['c', 'c', 0, 0, 'A📕']] };
  const first = await api('sync', edit);
  assert.equal(first.accepted, true);
  assert.equal(first.revision, project.revision + 1);
  const pending = { ...project, device: b, request: randomUUID(), delta: true, changes: [['c', 'c', 0, 0, 'B']] };
  const stale = await api('sync', pending);
  assert.equal(stale.accepted, false);
  assert.equal(replay(initial, stale.batches)['chapters/c'].text, 'A📕');
  const next = await api('sync', { ...pending, revision: first.revision, changes: [['c', 'c', 3, 3, 'B']] });
  assert.equal(next.accepted, true);
  await restart();
  const retried = await api('sync', edit);
  assert.equal(retried.accepted, true);
  assert.equal(retried.revision, next.revision);
  const snapshot = await api('sync', { id: project.id, revision: 0, device: b, changes: [] });
  assert.equal(snapshot.book['chapters/c'].text, 'A📕B');
});

test('presence and temporary device pauses apply only to the selected book', async t => {
  const { admin, book } = await service(t);
  await admin('addBook', { name: 'notes' });
  const main = await book(), notes = await book('default', 'notes');
  const a = randomUUID(), b = randomUUID();
  const { project } = await main.api('init', { book: fixture() });
  const { project: second } = await notes.api('init', { book: fixture() });
  const profile = { name: 'Reader', avatar: '' };
  await main.api('presence', { id: project.id, device: a, profile, latency: 15 });
  await notes.api('presence', { id: second.id, device: a, profile: { ...profile, name: 'Editor' } });
  const watch = { device: b, awareness: {}, compact: true };
  const roster = await main.api('watch', { ...project, ...watch });
  assert.deepEqual(roster.roster.members.map(x => x.name), ['Reader']);
  const status = await admin('status');
  assert.equal(status.devices[0].latency, 15);
  assert.equal(status.devices[0].id, a);
  await admin('pause', { id: a });
  await main.api('sync', { ...project, device: a, changes: [] }, 423);
  const other = await notes.api('watch', { ...second, ...watch });
  assert.deepEqual(other.roster.members.map(x => x.name), ['Editor']);
  assert.equal((await admin('status')).devices[0].paused, true);
  await admin('resume', { id: a });
  await main.api('presence', { id: project.id, device: a, profile });
  await main.api('presence', { id: project.id, device: a, leave: true });
  assert.equal((await admin('status')).devices.length, 0);
});

test('a team pause survives restart and a book backup preserves the earlier revision', async t => {
  const { admin, book, restart, directory } = await service(t);
  const team = 'north', fields = { team, book: 'new-book' };
  await admin('create', { name: team });
  await admin('addBook', { team, name: fields.book });
  const main = await book(team), other = await book(team, fields.book), root = await book();
  const { project } = await other.api('init', { book: { ...fixture(), title: 'Before' } });
  const { filename } = await admin('backup', fields);
  await other.api('sync', { ...project, device: randomUUID(), request: randomUUID(), changes: [{ key: 'title', value: 'After' }] });
  await admin('pauseTeam', { team });
  await restart();
  await main.api('info', {}, 423);
  await other.api('info', {}, 423);
  assert.equal((await root.api('info')).project, null);
  await admin('resumeTeam', { team });
  assert.equal((await other.api('info')).title, 'After');

  const file = join(directory, 'teams', team, fields.book, 'backups', filename);
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(JSON.parse(copy.prepare("SELECT value FROM records WHERE key='title'").get().value), 'Before');
  } finally { copy.close(); }
});

test('cache pressure releases idle books and preserves active sessions', async t => {
  const { admin, book } = await service(t, 1);
  await admin('create', { name: 'other' });
  const first = await book(), second = await book('other');
  const { project } = await first.api('init', { book: { ...fixture(), title: 'Retained' } });
  const device = randomUUID();
  await first.api('presence', { id: project.id, device, profile: { name: 'Reader', avatar: '' } });
  await second.api('info', {}, 429);
  await first.api('presence', { id: project.id, device, leave: true });
  assert.equal((await second.api('info')).project, null);
  assert.equal((await first.api('info')).title, 'Retained');
});

test('per-book limits are validated, versioned and isolated across teams, alias routes and restarts',async t=>{
  const {admin,book,restart,client}=await service(t);
  const root=await book();
  await admin('create',{name:'north'});
  await admin('addBook',{team:'north',name:'winter'});
  const target={team:'north',book:'winter'};
  const initial=await admin('status',target);
  assert.equal(initial.limits.members,8);
  assert.equal(initial.limits.bookBytes,150*1024*1024);
  const limits={members:1,bookBytes:500,fileBytes:25,galleryBytes:100,galleryCount:2,trafficBytes:5000000,period:'day'};
  for(const [key,value] of [['members',0],['members',129],['members',1.5],['period','hour'],['fileBytes',-5],
    ['trafficBytes','512'],['unknown',1],['galleryCount',null],['bookBytes',151*1024**2]]){
    assert.equal((await admin('setLimits',{...target,limits:{[key]:value},policyVersion:0},422)).error,'limits');
  }
  const saved=await admin('setLimits',{...target,limits,policyVersion:0});
  assert.equal(saved.policyVersion,1);
  assert.equal((await admin('setLimits',{...target,limits:{members:2},policyVersion:0},409)).error,'conflict');
  await restart();
  const status=await admin('status',target);
  assert.deepEqual(status.limits,limits);
  assert.equal(status.capacity,1);
  assert.deepEqual(status.activity[0].details.members,[8,1]);
  assert.deepEqual((await admin('status',{team:'north'})).limits,initial.limits);
  assert.deepEqual((await admin('status')).limits,initial.limits);
  assert.ok(!JSON.stringify(status).includes(root.code));
  const limited=await book('north','winter');
  const large={...fixture(),title:'长'.repeat(200)};
  const rejected=await limited.api('init',{book:large},413);
  assert.equal(rejected.limit,'bookBytes');
  await client('/default/main',root.code)('init',{book:large});
  const restored=await admin('resetLimits',{...target,policyVersion:1});
  assert.deepEqual(restored.limits,initial.limits);
  assert.deepEqual((await admin('status',target)).custom,[]);
  await limited.api('init',{book:large});
});

test('member limits reserve simultaneous sync seats and release them on leave, pause and resize',async t=>{
  const {admin,book}=await service(t);
  const {api}=await book();
  const {project}=await api('init',{book:fixture()});
  const [a,b,c]=[randomUUID(),randomUUID(),randomUUID()];
  await admin('setLimits',{limits:{members:1},policyVersion:0});
  const sync=(device,status=200)=>api('sync',{...project,device,changes:[]},status);
  const join=(device,name,status=200)=>api('presence',{id:project.id,device,profile:{name,avatar:''}},status);
  await sync(a);
  assert.equal((await sync(b,429)).limit,'members');
  await join(a,'林');
  await join(b,'唐',429);
  await api('watch',{...project,device:b,pictureVersion:0},429);
  await api('images',{id:project.id,op:'list',device:b},429);
  await sync(a);
  await admin('setLimits',{limits:{members:2},policyVersion:1});
  await join(b,'唐');
  assert.equal((await admin('status')).usage.members,2);
  await admin('setLimits',{limits:{members:1},policyVersion:2});
  assert.deepEqual((await admin('status')).devices.map(x=>x.id),[a]);
  await sync(b,429);
  await admin('pause',{id:a});
  await join(c,'季');
  await api('presence',{id:project.id,device:c,leave:true});
  await sync(b);
  assert.equal((await admin('status')).usage.members,1);
});

test('book growth, single WebP, deduplicated bytes and count ceilings apply before a durable write',async t=>{
  const {admin,book,restart}=await service(t);
  const {api}=await book();
  const initial=fixture();
  initial['chapters/c'].text='潮汐'.repeat(100);
  const {project}=await api('init',{book:initial});
  const initialBytes=Buffer.byteLength(JSON.stringify(initial));
  assert.equal((await admin('status')).usage.bookBytes,initialBytes);
  const device=randomUUID(),edit=(from,to,insert,status)=>api('sync',{...project,device,request:randomUUID(),delta:true,changes:[['c','c',from,to,insert]]},status);
  const length=Buffer.from(tinyWebp,'base64').length;
  const picture=(op,status)=>api('images',{id:project.id,...op},status);
  let v=0;
  const set=limits=>admin('setLimits',{limits,policyVersion:v++});
  await set({bookBytes:initialBytes-10,fileBytes:length-1});
  assert.equal((await edit(0,0,'x',413)).limit,'bookBytes');
  assert.equal((await admin('status')).revision,1);
  assert.ok((await edit(0,1,'')).accepted);
  assert.equal((await picture(upload,413)).limit,'fileBytes');
  await set({fileBytes:length,galleryBytes:2*length-1});
  assert.equal((await picture(upload,413)).limit,'galleryBytes');
  assert.equal((await picture({op:'list'})).items.length,0);
  await set({galleryBytes:2*length,galleryCount:1});
  const {hash}=await picture(upload);
  await picture(upload);
  const other=Buffer.from(tinyWebp,'base64');other[other.length-1]^=1;
  assert.equal((await picture({...upload,data:other.toString('base64')},413)).limit,'galleryCount');
  const usage=(await admin('status')).usage;
  assert.equal(usage.galleryCount,1);assert.equal(usage.galleryBytes,2*length);
  assert.equal(usage.bookBytes,initialBytes-3);
  await restart();
  const cold=await admin('status');
  assert.deepEqual(cold.usage,{...usage,members:0});assert.equal(cold.revision,2);
  await set({galleryBytes:0});
  assert.equal((await picture({op:'get',hash})).data,tinyWebp);
  await picture(upload,413);
  for(const item of (await picture({op:'list'})).items)
    await picture({op:'delete',hash,seq:item.seq,count:item.count});
  assert.equal((await admin('status')).usage.galleryBytes,0);
});

test('meter counts compressed uploads, cached reads and restarts; no partial write at the traffic ceiling',async t=>{
  const serviceState=await service(t);
  const {book,admin,restart}=serviceState;
  const {api,code}=await book();
  const source=fixture();
  source['chapters/c'].text='abc'.repeat(10000);
  const body=gzipSync(JSON.stringify({book:source}));
  const headers={'Content-Type':'application/json','Content-Encoding':'gzip',Authorization:'Bearer '+code};
  const response=await fetch(serviceState.base+'/v1/init',{method:'POST',headers,body});
  const raw=await response.text(),{project}=JSON.parse(raw);
  const start=await admin('status');
  assert.equal(start.traffic.today.rx,body.length);
  assert.equal(start.traffic.today.tx,Buffer.byteLength(raw));
  const device=randomUUID(),pull={id:project.id,device,revision:0,changes:[]};
  await api('sync',pull);
  const once=await admin('status');await api('sync',pull);
  const twice=await admin('status');
  assert.ok(once.traffic.today.tx>start.traffic.today.tx);
  assert.equal(twice.traffic.today.tx-once.traffic.today.tx,once.traffic.today.tx-start.traffic.today.tx);
  const edit={...project,device,request:randomUUID(),changes:[{key:'title',value:'Too late'}]};
  const budget=twice.traffic.month.rx+twice.traffic.month.tx+Buffer.byteLength(JSON.stringify(edit));
  await admin('setLimits',{limits:{trafficBytes:budget},policyVersion:0});
  assert.equal((await api('sync',edit,429)).limit,'trafficBytes');
  const full=await admin('status');
  assert.equal(full.revision,1);
  assert.equal(full.traffic.month.rx+full.traffic.month.tx,budget);
  await restart();
  await api('info',{},429);
  assert.deepEqual((await admin('status')).traffic.month,full.traffic.month);
  assert.ok((await admin('backup')).filename);
  await admin('setLimits',{limits:{trafficBytes:0},policyVersion:1});
  assert.equal((await api('info')).title,'');
  assert.ok((await api('sync',edit)).accepted);
});

test('day/month UTC boundaries, shared reservations and administrative activity retention',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,1,27,23,59,59)});
  const folder=fileURLToPath(new URL('../clear_/test/',import.meta.url));
  mkdirSync(folder,{recursive:true});
  const dir=mkdtempSync(join(folder,'traffic-'));
  const control=management(dir);
  try{
    const m=control.forBook({id:'a'},{id:'main'});
    m.configure({trafficBytes:50},0);
    assert.ok(m.spend('rx',20));
    const release=m.reserve(25);
    assert.ok(!m.spend('tx',10));release();
    assert.ok(m.spend('tx',10));assert.equal(m.remaining(),20);
    t.mock.timers.tick(2000);
    assert.equal(m.remaining(),20);
    m.configure({period:'day'},1);assert.equal(m.remaining(),50);
    assert.ok(m.spend('rx',15));
    m.configure({period:'month'},2);assert.equal(m.remaining(),5);
    t.mock.timers.tick(86400000);
    assert.equal(m.remaining(),50);assert.equal(m.report().traffic.series.length,2);
    for(let i=0;i<90;i++)m.event('backup');
    assert.equal(m.report().activity.length,40);
  }finally{control.close();}
});

test('a full gallery rejects new files without applying an unacknowledged upload',async t=>{
  const {admin,book}=await service(t);
  const {api}=await book();
  const {project}=await api('init',{book:fixture()});
  const status=await admin('status');
  const request={id:project.id,...upload};
  const cap=status.traffic.month.rx+status.traffic.month.tx+Buffer.byteLength(JSON.stringify(request))+2;
  await admin('setLimits',{policyVersion:0,limits:{trafficBytes:cap}});
  assert.equal((await api('images',request,429)).limit,'trafficBytes');
  const used=await admin('status');
  assert.equal(used.usage.galleryBytes,0);
  assert.equal(used.usage.galleryCount,0);
  assert.equal(used.activity[0].details.limit,'trafficBytes');
  await admin('resetLimits',{policyVersion:1});
  assert.deepEqual((await api('images',{id:project.id,op:'list'})).items,[]);
});

test('cached and concurrent requests cannot jointly exceed the traffic budget',async t=>{
  const svc=await service(t),{admin,book}=svc;
  const {api,code}=await book();
  const {project}=await api('init',{book:fixture()});
  const request={id:project.id,revision:0,device:randomUUID(),changes:[]};
  const before=(await admin('status')).traffic.month;
  await api('sync',request);
  const used=(await admin('status')).traffic.month;
  const cap=used.rx+used.tx+(used.rx-before.rx)+(used.tx-before.tx);
  await admin('setLimits',{policyVersion:0,limits:{trafficBytes:cap}});
  const send=async()=>{const r=await fetch(svc.base+'/v1/sync',{method:'POST',headers:{Authorization:'Bearer '+code,
    'Content-Type':'application/json'},body:JSON.stringify(request)});await r.arrayBuffer();return r.status};
  const results=await Promise.all([send(),send()]);
  assert.deepEqual(results.sort(),[200,429]);
  const final=(await admin('status')).traffic.month;
  assert.equal(final.rx+final.tx,cap);
});

test('cold book overview preserves titles, quotas and usage without evicting an online writer',async t=>{
  const {admin,book,restart}=await service(t,1);
  const root=await book();
  await admin('addBook',{name:'draft'});
  const draft=await book('default','draft');
  await draft.api('init',{book:{...fixture(),title:'𠮷野 · 第二稿'}});
  await admin('setLimits',{book:'draft',policyVersion:0,limits:{members:2}});
  const ordinary=await admin('status',{book:'draft'});
  await restart();
  const {project}=await root.api('init',{book:fixture()});
  const device=randomUUID();
  await root.api('presence',{id:project.id,device,profile:{name:'作者',avatar:''}});
  const status=await admin('status');
  assert.equal(status.books[1].title,'𠮷野 · 第二稿');
  const overview=await admin('overview');
  assert.equal(overview.rows[1].limits.members,2);
  assert.equal(overview.rows[1].usage.trafficBytes,ordinary.traffic.month.rx+ordinary.traffic.month.tx);
  assert.equal(overview.rows[1].usage.bookBytes,ordinary.usage.bookBytes);
  assert.equal(overview.rows[0].usage.members,1);
  assert.ok(!JSON.stringify(overview).includes(draft.code));
  await draft.api('info',{},429);
  await root.api('sync',{...project,device,changes:[]});
});
test('rejected initial sync releases a temporary seat without removing an accepted writer',async t=>{
  const {admin,book}=await service(t);
  const {api}=await book();
  const {project}=await api('init',{book:fixture()});
  const [a,b]=[randomUUID(),randomUUID()];
  const invalid=device=>api('sync',{...project,device,request:randomUUID(),changes:[{key:'bad',value:'x'}]},422);
  const sync=(device,status)=>api('sync',{...project,device,changes:[]},status);
  await admin('setLimits',{limits:{members:1},policyVersion:0});
  await invalid(a);
  assert.equal((await admin('status')).usage.members,0);
  const {month}= (await admin('status')).traffic;
  const cap=month.rx+month.tx+Buffer.byteLength(JSON.stringify({...project,device:a,changes:[]}))+1;
  await admin('setLimits',{limits:{trafficBytes:cap},policyVersion:1});
  assert.equal((await sync(a,429)).limit,'trafficBytes');
  assert.equal((await admin('status')).usage.members,0);
  await admin('setLimits',{limits:{trafficBytes:0},policyVersion:2});
  await sync(b);
  await invalid(b);
  assert.equal((await sync(a,429)).limit,'members');
  assert.deepEqual((await admin('status')).devices.map(d=>d.id),[b]);
});
