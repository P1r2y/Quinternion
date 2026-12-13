import { DatabaseSync, backup } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { location } from './library.mjs';
import { storage } from './runtime.mjs';
import { checkBook } from './wire.mjs';
import { randomUUID } from 'node:crypto';

// Offline only. Keep a complete, checkpointed rollback copy before switching.
const [team,book,file]=process.argv.slice(2);
if(!file)throw Error('Stop the service, then run node restore.mjs <team> <book> <snapshot.sqlite3>');
const {directory,database}=location(team,book);
const root=storage().directory, registry=join(root,'library.json');
if((team!=='default'||book!=='main')&&(!existsSync(registry)||
  !JSON.parse(readFileSync(registry)).some(t=>t.id===team&&t.books.some(b=>b.id===book))))
  throw Error('Create the team and book before restoring.');
if(resolve(database)===resolve(file))throw Error('Choose an external snapshot.');
const lock=join(root,'running.pid');
if(existsSync(lock)&&process.env.QUINTERNION_CONTAINER!=='1'){
  const pid=Number(readFileSync(lock,'utf8'));
  if(Number.isSafeInteger(pid)&&pid>0){
    let active=true;
    try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')active=false;}
    if(active)throw Error('Stop the sync server before restoring.');
  }
}
function lineage(db){
  const restored=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='restore_origin'").get();
  if(restored)return db.prepare("SELECT original_id FROM restore_origin WHERE singleton=1").get()?.original_id;
  return db.prepare('SELECT id FROM project WHERE singleton=1').get()?.id;
}
function verify(db){
  if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Invalid SQLite snapshot.');
  const project=db.prepare('SELECT id FROM project WHERE singleton=1').get();
  if(project){
    const flat=Object.create(null);
    for(const {key,value} of db.prepare('SELECT key,value FROM records').iterate())flat[key]=JSON.parse(value);
    checkBook(flat);
  }
  return lineage(db);
}
mkdirSync(join(directory,'backups'),{recursive:true,mode:0o700});
const nonce=Date.now(),next=join(directory,'restore-'+nonce+'.tmp');
const rollback=join(directory,'backups','before-restore-'+nonce+'.sqlite3');
const src=new DatabaseSync(resolve(file),{readOnly:true});
try{
  const id=verify(src);
  if(existsSync(database)){
    const current=new DatabaseSync(database);
    try{
      const old=lineage(current);
      if(old && old!==id)throw Error('The snapshot belongs to a different book.');
      if(current.prepare('PRAGMA journal_mode=DELETE').get().journal_mode!=='delete')throw Error('Database in use.');
    }finally{current.close();}
  }
  await backup(src,next);
}finally{src.close();}
const test=new DatabaseSync(next);
try{
  const origin=verify(test);
  test.exec('PRAGMA journal_mode=DELETE');
  // A restored snapshot starts a new sync epoch. Stale client revisions must
  // never match a later revision of a different timeline, even after rejoining.
  if(origin){
    test.exec('BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS restore_origin(singleton INTEGER PRIMARY KEY,original_id TEXT NOT NULL)');
    test.prepare('INSERT OR REPLACE INTO restore_origin VALUES(1,?)').run(origin);
    test.prepare('UPDATE project SET id=? WHERE singleton=1').run(randomUUID());
    test.exec('DELETE FROM receipts; DELETE FROM changes; COMMIT');
  }
}finally{test.close();}
if(existsSync(database))renameSync(database,rollback);
try{renameSync(next,database);}catch(e){if(existsSync(rollback))renameSync(rollback,database);throw e;}
console.log('Restored',team,book);
console.log('Keep any offline drafts, then leave and rejoin the restored book on each device.');
if(existsSync(rollback))console.log('Previous database:',rollback);
