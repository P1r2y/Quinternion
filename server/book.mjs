import { imageScheme, imageStore } from './images.mjs';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { gzip, gunzip } from 'node:zlib';
import { promisify } from 'node:util';
const decompress = promisify(gunzip);
import { DatabaseSync } from 'node:sqlite';
import { checkBook, patch, expandText, sparsePatch } from './wire.mjs';

import { defaults } from './runtime.mjs';
import { createPresence } from './presence.mjs';
const limit = defaults.bookBytes;
const logLimit = 12 * 1024 * 1024;
const maxRevisions = 4096;
const pullBudget = 8 * 1024 * 1024;
let reading=0,buffered=0,encodingBytes=0;
const receiveBudget=limit+24*1024*1024;

export function openBook(directory,database,meter){
  const {announce,roster,displayName,blocked,deviceList,pauseDevice,reset,resize,admit,claim}=createPresence(meter.limits.members);
  const pulls = new Map();
  let pullBytes = 0;
  // Across commits, pending compression jobs can outlive their cache entries.
  // Reserve the uncompressed size until the callback completes, independently
  // from the limit on retained (already encoded) responses.
  const encodeBudget = 192 * 1024 * 1024;

  const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const waiters = new Set();
  // Allow watch renewal and a transient duplicate for reconnecting devices.
  let watchLimit = Math.max(48, 2 * meter.limits.members);
  const watchBytes = Math.max(8192, 1024 + 80 * 128);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(database);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS project (singleton INTEGER PRIMARY KEY CHECK(singleton=1), id TEXT NOT NULL, revision INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS records (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS changes (revision INTEGER PRIMARY KEY, data TEXT NOT NULL, size INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS receipts (device TEXT PRIMARY KEY, request TEXT NOT NULL);
  `);
  // Reuse the strings already read or serialized for storage. Keep only keys
  // of rows that can contain an image, including revisions and trash.
  const imageRows = new Set();
  const images = imageStore(db, fail, displayName, () => book, imageRows);
  const meta = db.prepare('SELECT id,revision FROM project WHERE singleton=1');
  const put = db.prepare('INSERT OR REPLACE INTO records VALUES(?,?)');
  const remove = db.prepare('DELETE FROM records WHERE key=?');
  const receipt = db.prepare('SELECT request FROM receipts WHERE device=?');
  const logSince = db.prepare('SELECT revision,data FROM changes WHERE revision>? ORDER BY revision');
  const saveProject = db.prepare('INSERT OR REPLACE INTO project VALUES(1,?,?)');
  const saveReceipt = db.prepare('INSERT OR REPLACE INTO receipts VALUES(?,?)');
  const appendLog = db.prepare('INSERT INTO changes VALUES(?,?,?)');
  const expireLog = db.prepare('DELETE FROM changes WHERE revision<=? RETURNING size');
  const logWeight = db.prepare('SELECT coalesce(sum(size),0) AS bytes FROM changes');
  let logged = logWeight.get().bytes;
  const clearLog = db.prepare('DELETE FROM changes');
  const trimLog = db.prepare(`DELETE FROM changes WHERE revision IN (
    SELECT revision FROM (SELECT revision,sum(size) OVER (ORDER BY revision DESC) AS used FROM changes) WHERE used>?
  )`);
  let project = meta.get() || null;
  let book = {};
  const sizes = new Map();
  const weight = (key, value) => Buffer.byteLength(JSON.stringify(key)) + Buffer.byteLength(value) + 2;
  for (const { key, value } of db.prepare('SELECT key,value FROM records').iterate()) {
    book[key] = JSON.parse(value);
    if (value.includes(imageScheme)) imageRows.add(key);
    sizes.set(key, weight(key, value));
  }
  if (project) checkBook(book);
  let total = [...sizes.values()].reduce((sum, n) => sum + n, 2);

  function fail(status,reason) {
    throw Object.assign(new Error('request failed'), { status, reason });
  }
  // Before committing a mutation, keep room for its receipt even when a
  // commit wakes several outstanding long polls that share the same budget.
  function reserve(res,value){
    const release=meter.reserve(Buffer.byteLength(JSON.stringify(value)));
    if(!release)fail(429,'trafficBytes');
    res.releaseTraffic=release;
  }
  function release(res){
    res.releaseTraffic?.();
    res.releaseTraffic=null;
  }
  function reject(res,status,reason){
    release(res);
    if(res.destroyed||res.writableEnded)return;
    res.statusCode=status;
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    if(reason){
      res.setHeader('X-Quinternion-Limit',reason);
      try{meter.denied(reason);}catch(e){console.error('Limit event not recorded',e.code||e.name);}
    }
    res.end(JSON.stringify({error:true,limit:reason}));
  }
  function persist(res,next, changes, device, request, partial=false, lean=null) {
    const revision = (project?.revision || 0) + 1;
    const id = project?.id || randomUUID();
    const entries = [];
    let nextTotal = total;
    for (const { key } of changes) {
      const data = JSON.stringify(next[key]);
      const size = data === undefined ? 0 : weight(key, data);
      nextTotal += size - (sizes.get(key) || 0);
      entries.push({ key, data, size });
    }
    if (nextTotal-1 > limit || (nextTotal-1>meter.limits.bookBytes && nextTotal>total)) fail(413,'bookBytes');
    const reply=device?{ id,revision,accepted:true,compact:true,delta:true,sharedPins:true,presence:true }:{project:{id,revision}};
    reserve(res,reply);
    const journal = project ? JSON.stringify(changes) : '';
    const bytes = Buffer.byteLength(journal);
    db.exec('BEGIN IMMEDIATE');
    try {
      const disk = meta.get();
      if ((disk?.revision || 0) !== revision - 1 || disk?.id !== project?.id) fail(409);
      for (const { key, data } of entries) {
        if (data === undefined) remove.run(key);
        else put.run(key, data);
      }
      saveProject.run(id, revision);
      if (device) saveReceipt.run(device, request);
      let size = 0;
      if (journal && bytes <= logLimit) {
        appendLog.run(revision, journal, bytes);
        size = logged + bytes;
        if (revision > maxRevisions) for (const row of expireLog.all(revision - maxRevisions)) size -= row.size;
        if (size > logLimit) {
          trimLog.run(logLimit);
          size = logWeight.get().bytes;
        }
      } else clearLog.run();
      db.exec('COMMIT');
      logged = size;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    for (const { key, size, data } of entries) {
      if (data?.includes(imageScheme)) imageRows.add(key);
      else imageRows.delete(key);
      if (size) sizes.set(key, size);
      else sizes.delete(key);
    }
    project = { id, revision };
    pulls.clear();
    pullBytes = 0;
    if (partial) Object.assign(book, next);
    else book = next;
    total = nextTotal;
    for (const wake of waiters) wake(device, changes, bytes, null, lean);
    return reply;
  }
  // Cache only immutable /sync reads. Presence, real-time notices and images
  // never go through this path. A commit drops all entries, even in-flight ones.
  function sendPull(res, body, compressed) {
    release(res);
    if (res.destroyed || res.writableEnded) return;
    if(!res.available())return reject(res,423);
    if(res.device&&blocked(res.device))return reject(res,423);
    if(res.device&&!admit(res.device))return reject(res,429,'members');
    try{
      if(!meter.spend('tx',Buffer.byteLength(body)))return reject(res,429,'trafficBytes');
    }catch{return reject(res,503);}
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control','no-store');
    if (compressed) res.setHeader('Content-Encoding','gzip');
    res.end(body);
  }
  function replyToPull(res, input, accepted) {
    const { revision, compact, sharedPins } = input;
    const since = project.revision-revision>maxRevisions ? 0 : revision;
    const key = [since,since!==0&&!!compact,!!sharedPins,!!accepted,!!res.compress].join('/');
    const prior = pulls.get(key);
    if (prior) {
      pulls.delete(key);
      pulls.set(key,prior);
      if(prior.body) return sendPull(res,prior.body,prior.compressed);
      if(prior.waiting.size>=watchLimit)fail(429);
      prior.waiting.add(res);
      res.once('close',()=>prior.waiting?.delete(res));
      return;
    }
    function evict() {
      for(const [k,v] of pulls) if(v.body) {
        pullBytes-=v.body.length;
        pulls.delete(k);
        return true;
      }
      return false;
    }
    if(pulls.size>=8 && !evict())fail(429);
    if(encodingBytes && !since && total+encodingBytes>encodeBudget)fail(429);
    const value={...project,accepted,sharedPins:true,presence:true,compact:true,delta:true,
      ...(since===project.revision?{batches:[]}:readChanges(since,compact,sharedPins))};
    const json=JSON.stringify(value);
    const reserve=res.compress && json.length>4096 ? Buffer.byteLength(json) : 0;
    if(reserve && encodingBytes && encodingBytes+reserve>encodeBudget)fail(429);
    const entry={waiting:new Set([res])};
    pulls.set(key,entry);
    function deliver(body,compressed) {
      if(pulls.get(key)===entry) {
        if(body.length>pullBudget)pulls.delete(key);
        else {
          while(pullBytes+body.length>pullBudget&&evict()) {}
          entry.body=body;entry.compressed=compressed;pullBytes+=body.length;
        }
      }
      for(const waiter of entry.waiting)sendPull(waiter,body,compressed);
      entry.waiting=null;
    }
    if(reserve){
      encodingBytes+=reserve;
      gzip(json,{level:3},(err,buf)=>{
        encodingBytes-=reserve;
        deliver(err?Buffer.from(json):buf,!err);
      });
    }else deliver(Buffer.from(json),false);
  }
  function answer(res, value) {
    if (res.destroyed || res.writableEnded) return release(res);
    const json = JSON.stringify(value);
    if (json.length > 4096 && res.compress && !res.imagePayload) {
      gzip(json, { level: 3 }, (error, compressed) => {
        sendPull(res,error?json:compressed,!error);
      });
    } else sendPull(res,json,false);
  }
  function watch(res, { revision, device, compact, awareness, sharedPins, pictureVersion, delta }) {
    if (waiters.size >= watchLimit) fail(429);
    const finish = (sender, changes, size, initial, lean) => {
      clearTimeout(timer);
      waiters.delete(finish);
      res.off('close', finish);
      if (res.destroyed) return;
      const reply = { revision: project.revision, compact: true, delta:true, sharedPins: true, presence: true, pictureVersion:images.version, imageChecks:true };
      if (awareness) reply.roster = initial || roster(device, awareness.cursor, awareness.known);
      if (compact === true && revision + 1 === project.revision && changes) {
        if (device === sender) reply.own = true;
        else if (size <= 256 * 1024 || (delta && lean && lean.bytes<=256*1024)) {
          if (delta && lean)changes=lean.changes;
          reply.id = project.id;
          reply.batches = [sharedPins ? changes : changes.filter((op) => Array.isArray(op) || !op.key.startsWith('pins/'))];
        }
      }
      answer(res, reply);
    };
    const timer = setTimeout(finish, 18000);
    res.on('close', finish);
    finish.peer = awareness ? device : null;
    waiters.add(finish);
    if (awareness) {
      const current = roster(device, awareness.cursor, awareness.known);
      if (current.members) return finish(null,null,0,current);
    }
    if (revision !== project.revision || (Number.isSafeInteger(pictureVersion)&&pictureVersion!==images.version)) finish();
  }
  function readChanges(since, compact, sharedPins) {
    const snapshot = () => ({
      book: sharedPins
        ? book
        : Object.fromEntries(Object.entries(book).filter(([k]) => !k.startsWith('pins/'))),
    });
    if (since === 0 || project.revision - since > maxRevisions) return snapshot();
    const rows = logSince.all(since);
    if (rows.length !== project.revision - since) return snapshot();
    const batches = rows.map((row) => JSON.parse(row.data));
    if (!compact && batches.some((batch) => batch.some((op) => op.graph || op.snapshot))) return snapshot();
    return {
      batches: sharedPins
        ? batches
        : batches.map((batch) => batch.filter((op) => !op.key.startsWith('pins/'))),
    };
  }
  function validate(fn) {
    try {
      return fn();
    } catch {
      fail(422);
    }
  }
  function api(path, input, res) {
    if (input.device && blocked(input.device)) fail(423);
    if (path === '/v1/info')
      return answer(res, {
        protocol: 1,
        images: true,
        imageScheme,
        sharedPins: true,
        presence: true,
        compact: true, delta:true,
        project,
        title: book.title,
      });
    if (path === '/v1/init') {
      if (project) fail(409);
      const next = validate(() => checkBook(input.book));
      const receipt=persist(
        res,next,
        Object.keys(next).map((key) => ({ key }))
      );
      return answer(res,receipt);
    }
    if (!project || input.id !== project.id) fail(409);
    const { revision, device, request, changes } = input;
    if(path==='/v1/presence'&&input.leave){
      if(!uuid.test(device))fail(400);
      const result=announce(input);
      for(const wake of waiters)if(wake.peer&&wake.peer!==device)wake();
      return answer(res,result);
    }
    if (path === '/v1/images') {
      if(device!=null&&!uuid.test(device))fail(400);
      if(!admit(device))fail(429,'members');
      res.imagePayload = true;
      const previous=images.version, result=images(input,meter.limits,value=>reserve(res,value));
      if(images.version!==previous)for(const wake of waiters)wake();
      return answer(res, result);
    }
    if (path === '/v1/presence') {
      if (!uuid.test(device)) fail(400);
      if(!admit(device))fail(429,'members');
      reserve(res,!input.profile&&!displayName(device)?{needProfile:true}:{metrics:true});
      const receipt = validate(() => announce(input));
      for (const wake of waiters) if (wake.peer && wake.peer !== device) wake();
      return answer(res, receipt);
    }
    if (!Number.isSafeInteger(revision) || revision < 0 || revision > project.revision) fail(409);
    if (path === '/v1/watch'){
      if(!uuid.test(device))fail(400);
      if(!admit(device))fail(429,'members');
      res.device=device;
      return watch(res, input);
    }
    if (path !== '/v1/sync') fail(404);
    if (!uuid.test(device) || !Array.isArray(changes) || (changes.length && !uuid.test(request))) fail(400);
    const settle=claim(device);
    if(!settle)fail(429,'members');
    res.once('close',()=>settle(res.writableFinished&&res.statusCode===200));
    res.device=device;
    // Only one batch per device is in flight. Commit and its receipt share a transaction.
    const duplicate = !!request && receipt.get(device)?.request === request;
    if (revision !== project.revision || duplicate || changes.length === 0) {
      return replyToPull(res,input,duplicate);
    }
    if (!input.sharedPins && changes.some((op) => String(op?.key).startsWith('pins/'))) fail(422);
    // Validate a bounded write set and publish it only after commit. Keep
    // expanded log entries so older clients can still replay the same journal.
    const full = input.delta===true ? validate(()=>expandText(book,changes)) : changes;
    const partial = validate(()=>sparsePatch(book,full));
    const next = partial || validate(()=>checkBook(patch(book,full),book));
    const lean = input.delta===true ? {changes,bytes:res.inputSize} : null;
    answer(res,persist(res,next,full,device,request,!!partial,lean));
  }

  function acceptsGzip(header='') {
    let wildcard=false;
    for(const part of header.toLowerCase().split(',')){
      const [encoding,...params]=part.trim().split(/\s*;\s*/);
      if(encoding!=='gzip'&&encoding!=='*')continue;
      const q=params.find(x=>/^q\s*=/.test(x));
      const weight=q===undefined?1:Number(q.slice(q.indexOf('=')+1));
      const allowed=weight>0&&weight<=1;
      if(encoding==='gzip')return allowed;
      wildcard=allowed;
    }
    return wildcard;
  }
  async function serve(req,res,available){
    try {
      res.available=available;
      if (
        req.method !== 'POST' ||
        !['/v1/info', '/v1/init', '/v1/sync', '/v1/watch', '/v1/presence', '/v1/images'].includes(req.url)
      )
        fail(404);
      if (!req.headers['content-type']?.startsWith('application/json')) fail(400);
      const lightweight = req.url === '/v1/watch' || req.url === '/v1/presence';
      if (reading >= (lightweight ? watchLimit : 12)) fail(429);
      const max =
        req.url === '/v1/images' ? 6 * 1024 * 1024 :
        req.url === '/v1/init' || req.url === '/v1/sync'
          ? limit + 1024 * 1024
          : req.url === '/v1/presence'
            ? 49152
            : req.url === '/v1/watch' ? watchBytes : 8192;
      if (Number(req.headers['content-length']) > max) fail(413);
      if (Number(req.headers['content-length']) > meter.remaining()) fail(429,'trafficBytes');
      res.compress = acceptsGzip(req.headers['accept-encoding']);
      let input;
      let held=0;
      reading++;
      try {
        let size = 0;
        const parts = [];
        for await (const part of req) {
          size += part.length;
          if (size > max) fail(413);
          if(size>meter.remaining())fail(429,'trafficBytes');
          if (buffered+part.length>receiveBudget)fail(429);
          buffered+=part.length;
          held+=part.length;
          parts.push(part);
        }
        if(!meter.spend('rx',size))fail(429,'trafficBytes');
        try {
          let bytes = parts.length === 1 ? parts[0] : Buffer.concat(parts, size);
          parts.length = 0;
          if (req.headers['content-encoding'] === 'gzip') {
            bytes = await decompress(bytes, { maxOutputLength: max });
          }
          res.inputSize=bytes.length;
          input = JSON.parse(bytes.toString('utf8'));
        } catch (error) {
          fail(error.code === 'ERR_BUFFER_TOO_LARGE' ? 413 : 400);
        }
        if (!input || typeof input !== 'object') fail(400);
      } finally {
        buffered-=held;
        reading--;
      }
      if(res.destroyed)return;
      if(!available())fail(423);
      api(req.url, input, res);
    } catch (error) {
      if (!error.status) console.error('Database or service error:', error.code || error.name);
      reject(res,error.status||500,error.reason);
    }
  }
  const wake=()=>{for(const waiter of waiters)waiter()};
  return {db,serve,deviceList,pauseDevice,wake,revision:()=>project?.revision??0,
    usage:()=>({revision:project?.revision??0,title:book.title||'',bookBytes:project?total-1:0,...images.usage()}),
    applyLimits(){
      resize(meter.limits.members);
      watchLimit=Math.max(48,2*meter.limits.members);
      wake();
    },
    disconnect(){reset();wake();},close(){wake();db.close();}};
}
