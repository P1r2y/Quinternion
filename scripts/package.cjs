const fs=require('node:fs/promises'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
function run(file,args=[]){const result=spawnSync(process.execPath,[path.join(root,file),...args],{cwd:root,stdio:'inherit',windowsHide:true});if(result.error)throw result.error;if(result.status!==0)throw Error('Build failed for '+file);}
(async()=>{
  run('scripts/frontend.cjs');
  run('scripts/toolchain.cjs',['build','--locked','--release','--manifest-path','Windows/Cargo.toml']);
  const out=path.join(root,'release');
  await fs.mkdir(out,{recursive:true});
  const {productName}=require('../package.json');
const {version}=require('../Windows/tauri.conf.json');
  const exe=path.join(out,productName+'-'+version+'.exe');
  await fs.copyFile(path.join(root,'Tclear_/cargo-target/release/Quinternion.exe'),exe);
  console.log(exe);
})().catch(e=>{console.error(e.message);process.exitCode=1;});
