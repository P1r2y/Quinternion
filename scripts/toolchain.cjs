const path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'..'),tools=path.join(root,'Tclear_/tooling');
function environment(){
  const env={...process.env},msvcBase=path.join(tools,'msvc/VC/Tools/MSVC'),sdk=path.join(tools,'winsdk/c');
  if(fs.existsSync(path.join(tools,'cargo/bin/cargo.exe'))){env.CARGO_HOME=path.join(tools,'cargo');env.RUSTUP_HOME=path.join(tools,'rustup');env.PATH=[path.join(env.CARGO_HOME,'bin'),env.PATH||env.Path].join(';');delete env.Path;}
  // Stripping symbols alone leaves absolute source paths in panic messages.
  if(process.argv.includes('--release')){
    const flags=env.CARGO_ENCODED_RUSTFLAGS?.split('\x1f')||env.RUSTFLAGS?.split(/\s+/).filter(Boolean)||[];
    const roots=[[env.USERPROFILE,'home'],[root,'Quinternion'],[env.CARGO_HOME,'cargo'],[env.RUSTUP_HOME,'rustup']];
    for(const [source,to] of roots)if(source){
      for(const from of new Set([source,source.replaceAll('\\','/')]))flags.push('--remap-path-prefix='+from+'='+to);
    }
    env.CARGO_ENCODED_RUSTFLAGS=flags.join('\x1f');
    delete env.RUSTFLAGS;
  }
  env.CARGO_TARGET_DIR=path.join(root,'Tclear_/cargo-target');
  env.TEMP=env.TMP=path.join(root,'Tclear_/temp');
  fs.mkdirSync(env.TEMP,{recursive:true});env.CARGO_BUILD_JOBS||='6';
  const generated=path.join(root,'Tclear_/tauri-gen'),link=path.join(root,'src-tauri/gen');
  fs.mkdirSync(generated,{recursive:true});if(!fs.existsSync(link))fs.symlinkSync(generated,link,'junction');
  if(!fs.existsSync(msvcBase)||!fs.existsSync(path.join(sdk,'Include')))return env;
  const msvc=path.join(msvcBase,fs.readdirSync(msvcBase).sort().at(-1)),sdkVersion=fs.readdirSync(path.join(sdk,'Include')).sort().at(-1);
  const bin=path.join(msvc,'bin/Hostx64/x64'),sdkBin=path.join(sdk,'bin',sdkVersion,'x64');
  env.PATH=[bin,sdkBin,env.PATH||env.Path].join(';');delete env.Path;
  env.INCLUDE=[path.join(msvc,'include'),...['ucrt','shared','um','winrt'].map(x=>path.join(sdk,'Include',sdkVersion,x))].join(';');
  env.LIB=[path.join(msvc,'lib/x64'),...['ucrt','um'].map(x=>path.join(sdk,x,'x64'))].join(';');
  env.CARGO_BUILD_JOBS='6';
  env.CC=path.join(bin,'cl.exe');env.AR=path.join(bin,'lib.exe');env.RC=path.join(sdkBin,'rc.exe');env.CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER=path.join(bin,'link.exe');env.VCToolsInstallDir=msvc+path.sep;env.WindowsSdkDir=sdk+path.sep;env.WindowsSDKVersion=sdkVersion+'\\';
  return env;
}
module.exports={root,environment};
if(require.main===module){const {spawn}=require('node:child_process'),env=environment();const processArgs=process.argv.slice(2);const local=path.join(tools,'cargo/bin/cargo.exe');const child=spawn(fs.existsSync(local)?local:'cargo',processArgs,{cwd:root,env,stdio:'inherit',windowsHide:true});child.on('error',error=>{console.error(error.message);process.exitCode=1;});child.on('exit',code=>process.exitCode=code??1);}
