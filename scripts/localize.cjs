// Translate source literals at build time. Manuscripts, filenames and server
// responses never pass through the source translator.
const fs = require('node:fs');
const path = require('node:path');
const acorn = require('acorn');
const words = require('./english.json');
const root = path.resolve(__dirname,'..');
const han = /[\u3400-\u9fff]/;
const phrases = Object.keys(words).filter(s=>/[^一-鿿]/.test(s)).sort((a,b)=>b.length-a.length);

function english(s, strict=true) {
  if (!han.test(s)) return s;
  for (const phrase of phrases) s=s.replaceAll(phrase,words[phrase]);
  return s.replace(/[\u3400-\u9fff]+/g, part=>{
    if(Object.hasOwn(words,part))return words[part];
    if(strict)throw Error('Missing English text: '+part);
    return part;
  }).replaceAll('，',', ').replaceAll('。','.').replaceAll('：',': ');
}
function js(source,force){
  if (!han.test(source))return source;
  const ast=acorn.parse(source,{ecmaVersion:'latest',sourceType:'module'});
  const edits=[];
  function visit(n,parent){
    if (!n || typeof n.type!=='string')return;
    const quasi=n.type==='TemplateElement';
    const text=quasi?n.value.cooked:n.type==='Literal'?n.value:null;
    if(typeof text==='string' && han.test(text) && !(parent?.key===n && !parent.computed)){
      const label=english(text);
      const expr=force===true ? JSON.stringify(label) : force===false ? JSON.stringify(text) :
        '(globalThis.__qiEnglish?'+JSON.stringify(label)+':'+JSON.stringify(text)+')';
      edits.push([n.start,n.end,quasi?'${'+expr+'}':expr]);
      return;
    }
    for(const child of Object.values(n)){
      if(Array.isArray(child))for(const x of child)visit(x,n);
      else if(child?.type)visit(child,n);
    }
  }
  visit(ast);
  let out='',index=0;
  for(const [from,to,value] of edits.sort((a,b)=>a[0]-b[0])){
    out+=source.slice(index,from)+value;index=to;
  }
  return out+source.slice(index);
}
const plugin={
  name:'quinternion-locales',
  setup(build){
    build.onLoad({filter:/\.m?js$/},({path:file})=>{
      const local=path.relative(root,file);
      if (local.startsWith('..')||local.includes('node_modules')) return;
      return {contents:js(fs.readFileSync(file,'utf8')),loader:'js'};
    });
  }
};
function css(source){
  return source.replace(/\[data-state="([\u3400-\u9fff]+)"\]/g,(s,key)=>':is('+s+',[data-state="'+english(key)+'"])')
    .replace("content:'图片'","content:var(--photo-caption,'图片')");
}
function bootstrap(platform='Windows'){
  const version=require('./platform.cjs').version(platform);
  const note=path.join(root,platform,'versions',version,'notes.json');
  const beta=fs.existsSync(note)&&JSON.parse(fs.readFileSync(note,'utf8')).stage==='Beta';
  const native={};
  for(const dir of [platform+'/src']){
    for(const file of fs.readdirSync(path.join(root,dir)).filter(s=>/\.(rs|java)$/.test(s))){
      for(const [,s] of fs.readFileSync(path.join(root,dir,file),'utf8').matchAll(/"([^"\n]*[\u3400-\u9fff][^"\n]*)"/g)){
        if(!s.includes('{'))native[s]=english(s,false);
      }
    }
  }
  const html=fs.readFileSync(path.join(root,'Shared','index.html'),'utf8');
  const labels={};
  for(const [key] of html.matchAll(/[\u3400-\u9fff]+/g))labels[key]=english(key);
  return fs.readFileSync(path.join(root,'Shared','locale.js'),'utf8')
    .replace('__NATIVE_LABELS__',()=>JSON.stringify(native))
    .replace('__SHELL_LABELS__',()=>JSON.stringify(labels))
    .replace('__VERSION__',version)
    .replace('__DISPLAY_VERSION__',version+(beta?' Beta':''))
    .replace('__PLATFORM__',platform)
    .replace('__PREVIEW__',String(process.argv.includes('--ui-preview')));
}
module.exports={plugin,js,css,bootstrap,english};
