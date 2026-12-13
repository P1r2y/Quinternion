// A small, stable launcher. The worker can only activate a verified bundle.
import { fork, execFile } from 'node:child_process';
import { existsSync, copyFileSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { loadBundle, updateDir } from './updates.mjs';
import { setting, language } from './runtime.mjs';

process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const zh=language()==='zh-CN';
if(!setting('TOKEN')&&!setting('TOKEN_FILE'))await import('./keygen.mjs');
const root=updateDir();
const active=join(root,'active.json'),pending=join(root,'pending.json'),previous=join(root,'previous.json');
const shipped=fileURLToPath(new URL('server.mjs',import.meta.url));
let worker,stopping=false,open=process.argv.includes('--open');
function stop(){stopping=true;if(worker?.connected)worker.send({type:'stop'});}
process.once('SIGTERM',stop);
process.once('SIGINT',stop);

function start(candidate=false){
  const source=candidate?pending:active;
  let target=shipped;
  try{
    if(existsSync(source))target=loadBundle(source)||shipped;
    if(candidate && target===shipped)throw Error('No newer version');
  }catch{
    if(candidate){console.error(zh?'更新校验失败，保留当前版本。':'Update rejected. Keeping current version.');return start(false);}
    // Do not silently open a newer database with an unverified release.
    throw Error('The installed update could not be verified. Restore its signed backup.');
  }
  let ready=false,update=false;
  const child=worker=fork(target,[],{stdio:['inherit','inherit','inherit','ipc'],windowsHide:true});
  const watchdog=setTimeout(()=>{if(!ready)child.kill()},30000);
  child.on('message',msg=>{
    if(msg.type==='ready'&&!ready){
      clearTimeout(watchdog);
      if(candidate){
        if(existsSync(active))copyFileSync(active,previous);
        renameSync(pending,active);
      }
      ready=true;
      const link='http://127.0.0.1:'+msg.port+'/admin';
      if(open&&process.platform==='win32'){
        open=false;execFile('explorer.exe',[link],{windowsHide:true},()=>{});
      }
      if(!setting('CONTAINER'))console.log((zh?'管理页 ':'Admin: ')+link);
    }
    if(msg.type==='apply'&&ready&&!stopping&&!update){
      update=true;
      child.send({type:'stop'});
    }
  });
  child.on('exit',code=>{
    clearTimeout(watchdog);
    if(stopping)return;
    if(update)return start(true);
    if(candidate&&!ready){console.error(zh?'新版启动失败，正在回退。':'New version failed to start. Rolling back.');return start(false);}
    process.exitCode=code||1;
  });
}
start();
