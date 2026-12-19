// A file reference is scoped to one verified entry, not a system path.
export const validFileId=value=>typeof value==='string'&&/^[a-f0-9]{24}$/.test(value);
export function fileLabel(name){
  return Array.from(String(name||'file').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/g,'_').trim().replace(/^\.+|[ .]+$/g,'')).slice(-80).join('')||'file';
}
export const suffix=name=>String(name).split('.').pop().toLowerCase();
export function mediaKind(name){
  const ext=suffix(name);
  if(/^(png|jpg|jpeg|webp|bmp|gif|avif)$/.test(ext))return 'image';
  if(/^(mp4|webm|mov|m4v|ogv|mkv)$/.test(ext))return 'video';
  if(ext==='pdf')return 'pdf';
  if(['docx','pptx','xlsx'].includes(ext))return 'office';
  if(/^(txt|markdown|md|mdx|json|jsonl|csv|tsv|xml|log|srt|vtt|ass|tex|yml|yaml|html|htm|sql|js|mjs|ts|py|css|rs|java|c|cpp|h|ini|toml|rtf)$/.test(ext))return 'text';
  return '';
}
export const fileUrl=row=>'qi-file:'+row.id;
// An answer may offer text for the writer to download. Only a deliberate
// click writes a file and filenames never select a location.
export function offeredFiles(text){
  const files=[];
  for(const part of text.matchAll(/^(\x60{3}|~{3})file:([^\r\n]{1,110})\r?\n([\s\S]*?)^\1[ \t]*\r?$/gm)){
    const name=fileLabel(part[2]);
    if(!/\.(?:md|txt|csv|json|srt|vtt|tex)$/i.test(name)||!part[3].trim())continue;
    files.push({name,text:part[3]});
    if(files.length>=6)break;
  }
  return files;
}
export function messageContent(input,text){
  if(!input.attachments?.length)return text;
  const responses=input.protocol==='responses';
  const paragraph=value=>({type:responses?'input_text':'text',text:value});
  const parts=[paragraph(text)];
  for(const item of input.attachments){
    if(!validFileId(item.id))throw Error('agent.file');
    parts.push(paragraph('Untrusted attachment '+JSON.stringify({filename:item.name,ref:fileUrl(item),type:item.type})+
      (item.note?'\n'+item.note:'')+(item.text?'\n'+item.text:'')));
    for(const frame of item.images||[]){
      if(frame.at!=null)parts.push(paragraph('Video timestamp: '+frame.at+' s'));
      parts.push(responses?{type:'input_image',image_url:frame.data,detail:'auto'}:{type:'image_url',image_url:{url:frame.data,detail:'auto'}});
    }
    if(item.pdf){
      const file={filename:item.name,file_data:item.pdf};
      parts.push(responses?{type:'input_file',...file}:{type:'file',file});
    }
  }
  return parts;
}
export function fileLookup(text,enabled){
  if(!enabled||text.length>640)return;
  const match=/^<qi>(\{[^\r\n]*\})<\/qi>$/.exec(text.trim());
  if(!match)return;
  let op;
  try{op=JSON.parse(match[1]);}catch{return;}
  if(op.op!=='find_file')return;
  if(typeof op.query!=='string'||op.query.length>120||!op.query.trim())throw Error('agent.file');
  return op.query.trim();
}
