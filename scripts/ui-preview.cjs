const {spawnSync}=require('node:child_process');
const {copyFileSync,mkdirSync}=require('node:fs');
const {root}=require('./toolchain.cjs');
const path=require('node:path');
const {productName}=require('../package.json');
const {version}=require('../Windows/tauri.conf.json');
const env={...process.env,TAURI_CONFIG:JSON.stringify({
  productName:productName+'预览',identifier:'io.github.p1r2y.quinternion.preview',build:{frontendDist:'../Tclear_/preview-dist'}
})};
function node(...args) {
  const result=spawnSync(process.execPath,args,{env,cwd:root,stdio:'inherit',windowsHide:true});
  if(result.error) throw result.error;
  if(result.status!==0) throw Error('Preview build failed');
}
node('scripts/frontend.cjs','--ui-preview');
node('scripts/toolchain.cjs','build','--locked','--release','--features','ui-preview','--manifest-path','Windows/Cargo.toml');
mkdirSync(path.join(root,'release'),{recursive:true});
const out=path.join(root,'release',productName+'-'+version+'-Preview.exe');
copyFileSync(path.join(root,'Tclear_/cargo-target/release/Quinternion.exe'),out);
console.log(out);
