const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');

// Each platform owns its version. The npm version belongs to the shared tools.
function version(platform) {
  if(platform==='Windows')return require('../Windows/tauri.conf.json').version;
  if(platform==='Android'){
    const xml=fs.readFileSync(path.join(root,'Android/AndroidManifest.xml'),'utf8');
    return xml.match(/android:versionName="([^"]+)"/)[1];
  }
  if(platform==='server')return require('../server/version.json').version;
  throw Error('Unknown platform');
}
module.exports={version};
