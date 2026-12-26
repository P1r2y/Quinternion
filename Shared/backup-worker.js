import {encodeBackup,decodeBackup,selectHistory,historyBytes} from './backup-format.js';

let state,latest,busy=false;
async function perform({action,options,file,windows}){
  if(action==='read')return decodeBackup(file);
  if(action==='history'){
    const kept=selectHistory(state.versions,options['history.perChapter'],options['history.maxMB']);
    return {total:state.versions.length,kept:kept.length,history:historyBytes(kept),size:historyBytes(state.versions)};
  }
  const {blob,...data}=await encodeBackup(state,options,action==='estimate'?'preview':false);
  if(action==='estimate')return {...data,blob};
  if(blob)data.content=new FileReaderSync().readAsDataURL(blob).split(',')[1];
  else if(windows&&action==='export'&&data.size>=256*1024&&typeof CompressionStream!=='undefined'){
    const stream=new Blob([data.content]).stream().pipeThrough(new CompressionStream('gzip'));
    const compressed=await new Response(stream).blob();
    if(compressed.size*1.5<data.size){
      data.compressed=true;
      data.content=new FileReaderSync().readAsDataURL(compressed).split(',')[1];
    }
  }
  return data;
}
// Only the most recent selection is worth estimating. The worker is scoped
// to one visible settings/export panel or to a single import/save.
self.onmessage=async({data})=>{
  if(data.book)state=data.book;
  latest=data;
  if(busy)return;
  busy=true;
  try{
    while(latest){
      const item=latest;latest=null;
      try{const result=await perform(item);postMessage({id:item.id,result});}
      catch(e){
        const error=['backup.large','backup.unsupported'].includes(e.message)?e.message:'backup.invalid';
        postMessage({id:item.id,error});
      }
    }
  }finally{busy=false;}
};
