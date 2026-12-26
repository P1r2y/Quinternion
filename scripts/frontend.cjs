const fs=require('node:fs/promises'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const shared=path.join(root,'Shared');
const locales=require('./localize.cjs');
const files=['index.html','styles.css','ui.css','workspace.css','layout.css','core.js','ui.js','store.js','calendar.js','graph.js','graph-renderer.js','maps.js','dock.js','app.js'];
(async()=>{
  const study=process.argv.includes('--ui-preview');
  const phone=process.argv.includes('--phone');
  const out=path.join(root,phone?'Tclear_/phone-dist':study?'Tclear_/preview-dist':'Tclear_/webdist');await fs.mkdir(out,{recursive:true});
  const build=require('esbuild');
  async function compile(file){
    const base=file==='desktop-bridge.js'?path.join(root,'Windows'):shared;
    const loader=path.extname(file).slice(1);
    if(loader!=='js'&&loader!=='css')return fs.copyFile(path.join(base,file),path.join(out,file));
    const raw=await fs.readFile(path.join(base,file),'utf8');
    const source=loader==='js'?locales.js(raw):locales.css(raw);
    const result=await build.transform(source,{loader,minify:true,target:'chrome105',charset:'utf8'});
    await fs.writeFile(path.join(out,file),result.code);
  }
  await Promise.all((phone?files:[...files,'desktop-bridge.js']).map(compile));
  await fs.writeFile(path.join(out,'locale.js'),(await build.transform(locales.bootstrap(phone?'Android':'Windows'),{minify:true,target:'chrome105',charset:'utf8'})).code);
  if(phone){
    const index=path.join(out,'index.html');
    const page=(await fs.readFile(index,'utf8')).replace('desktop-bridge.js','phone-bridge.js')
      .replace('</head>','<link rel="stylesheet" href="phone.css"><script defer src="phone.js"></script></head>')
      .replace('width=device-width,initial-scale=1','width=device-width,initial-scale=1,maximum-scale=1,interactive-widget=resizes-content');
    await fs.writeFile(index,page);
    for(const name of ['phone.js','phone-backup.js','phone-bridge.js','phone.css']){
      const data=await fs.readFile(path.join(root,'Android',name),'utf8');
      await fs.writeFile(path.join(out,name),name.endsWith('.css')?locales.css(data):locales.js(data));
    }
  }
  if(study){
    for(const file of ['preview.css','preview.js'])await fs.copyFile(path.join(shared,'preview-ui',file),path.join(out,file));
    const index=path.join(out,'index.html');
    const page=(await fs.readFile(index,'utf8')).replace('<title>五纸帖</title>','<title>五纸帖预览</title>')
      .replace('</head>','<link rel="stylesheet" href="preview.css"><script defer src="preview.js"></script></head>');
    await fs.writeFile(index,page);
  }
  const assets=path.join(out,'assets');
  await fs.mkdir(path.join(assets,'type'),{recursive:true});
  // Windows and Android already carry native icons. Remove obsolete web
  // copies from prior builds only when they still match our source assets.
  for(const icon of ['icon.ico','icon.png']){
    const previous=path.join(assets,icon);
    try{
      if((await fs.readFile(previous)).equals(await fs.readFile(path.join(root,'assets',icon))))await fs.unlink(previous);
    }catch(e){if(e.code!=='ENOENT')throw e}
  }
  for(const item of ['type/Heading.woff2','type/Interface.woff2','type/ChillRound-OFL.txt','type/Xiaolai-OFL.txt']){
    await fs.copyFile(path.join(root,'assets',item),path.join(assets,item));
  }
  await fs.copyFile(path.join(root,'LICENSE'),path.join(assets,'LICENSE.txt'));
  const agent=await build.build({
    absWorkingDir:root,entryPoints:['agent-worker.js','agent-panel.css'].map(file=>path.join(shared,file)),
    bundle:true,format:'iife',target:'chrome105',minify:true,outdir:assets,legalComments:'eof',metafile:true
  });
  const bundle=await build.build({absWorkingDir:root,plugins:[locales.plugin],entryPoints:[path.join(shared,'editor.js')],bundle:true,format:'iife',target:'es2022',minify:true,outfile:path.join(out,'assets/writer.js'),legalComments:'eof',metafile:true});
  const worker=await require('esbuild').build({
    absWorkingDir:root,entryPoints:[path.join(shared,'render-worker.js')],bundle:true,format:'iife',target:'es2022',
    minify:true,outfile:path.join(out,'assets/render-worker.js'),
    plugins:[locales.plugin],banner:{js:"globalThis.__qiEnglish=location.search==='?en';"},
    legalComments:'eof',metafile:true
  });
  await build.build({absWorkingDir:root,entryPoints:[path.join(shared,'backup-worker.js')],bundle:true,
    format:'iife',target:'es2022',minify:true,outfile:path.join(out,'assets/backup-worker.js'),legalComments:'eof'});
  const katex=path.join(root,'node_modules/katex/dist');
  const css=(await fs.readFile(path.join(katex,'katex.min.css'),'utf8')).replace(/(format\(["']?woff2["']?\))[^;}]+/g,'$1');
  await fs.writeFile(path.join(out,'assets/katex.css'),css);
  await fs.mkdir(path.join(out,'assets/fonts'),{recursive:true});
  for(const name of await fs.readdir(path.join(katex,'fonts'))){
    if(name.endsWith('.woff2'))await fs.copyFile(path.join(katex,'fonts',name),path.join(out,'assets/fonts',name));
  }
  const packages=new Set(),notices=[];
  for(const input of Object.keys({...bundle.metafile.inputs,...worker.metafile.inputs,...agent.metafile.inputs})){
    let dir=path.dirname(path.resolve(root,input));
    while(dir!==root&&dir!==path.dirname(dir)){
      try{const pkg=JSON.parse(await fs.readFile(path.join(dir,'package.json'),'utf8'));if(!packages.has(pkg.name)){packages.add(pkg.name);let license='';for(const name of ['LICENSE','LICENSE.md','LICENSE.txt','LICENSE-MIT.txt'])try{license=await fs.readFile(path.join(dir,name),'utf8');break;}catch{}notices.push(pkg.name+' '+pkg.version+'\n'+license);}break;}catch{dir=path.dirname(dir);}
    }
  }
  await fs.writeFile(path.join(out,'assets/editor-licenses.txt'),notices.join('\n\n'));
  console.log('Frontend ready');
})().catch(e=>{console.error(e);process.exitCode=1;});
