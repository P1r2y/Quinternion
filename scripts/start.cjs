const path=require('node:path'),fs=require('node:fs'),{spawn,spawnSync}=require('node:child_process');
const {productName}=require('../package.json');
const {version}=require('../Windows/tauri.conf.json');
const root=path.resolve(__dirname,'..'),exe=path.join(root,'release',productName+'-'+version+'.exe');
if(!fs.existsSync(exe)){const result=spawnSync(process.execPath,[path.join(__dirname,'package.cjs')],{cwd:root,stdio:'inherit',windowsHide:true});if(result.status!==0)process.exit(result.status||1);}
const child=spawn(exe,[],{cwd:root,detached:true,windowsHide:true,stdio:'ignore'});child.on('error',e=>{console.error(e.message);process.exitCode=1;});child.unref();
