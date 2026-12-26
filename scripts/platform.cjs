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

// Older launchers accept only a fixed list of UTF-8 source files. Carry
// supplemental fonts together with the notices in a permitted module.
function serverSources(distribution) {
  const code=Object.fromEntries(distribution.map(file=>[
    file,fs.readFileSync(path.join(root,'server',file),'utf8').replaceAll('\r\n','\n'),
  ]));
  for(const asset of ['Console.woff2','ConsoleHand.woff2','ChillRound-OFL.txt','Xiaolai-OFL.txt']){
    const bytes=fs.readFileSync(path.join(root,'assets','type',asset)).toString('base64');
    code['admin.mjs']+="\nembedded.set('"+asset+"',Buffer.from('"+bytes+"','base64'));\n";
  }
  return code;
}
module.exports={version,serverSources};
