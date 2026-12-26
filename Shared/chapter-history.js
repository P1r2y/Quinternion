import {selectHistory,historyBytes} from './backup-format.js';

// Opening a book, switching panes and closing the app can all request a
// snapshot. Do not trim imported history simply by looking at a chapter.
const opened=new WeakMap();
export function loaded(book){
  for(const chapter of book.chapters)markCurrent(chapter);
}
function markCurrent(chapter){
  opened.set(chapter,{text:chapter.text,title:chapter.title});
}
export function snapshot(book,chapter,options,force,beforeEdit,uid){
  const {id,text,title}=chapter;
  const base=opened.get(chapter);
  if(!beforeEdit&&base&&base.text===text&&base.title===title)return false;
  const list=book.versions;
  let last;
  for(let i=list.length-1;i>=0;i--)if(list[i].chapterId===id){last=list[i];break;}
  if(last&&last.text===text&&last.title===title)return false;
  const at=Date.now();
  if(!force&&last&&at-last.at<60000)return false;
  const version={id:uid(),chapterId:id,title:title||'',text,at};
  const limit=options['history.maxMB'];
  // Don't evict all recoverable versions for one that cannot fit by itself.
  if(!book.cloud&&limit&&historyBytes([version])>limit*1e6)return null;
  opened.delete(chapter);
  list.push(version);
  // Local preferences must not delete a collaborator's snapshots.
  if(!book.cloud)book.versions=selectHistory(list,options['history.perChapter'],options['history.maxMB']);
  return true;
}

export function restoreVersion(book,chapter,version,options,uid){
  const added=snapshot(book,chapter,options,true,true,uid);
  if(added===null)return null;
  chapter.text=version.text;
  chapter.title=version.title;
  // A restored version is a baseline, not a new edit. This also preserves
  // the pre-restore copy for users retaining just one version per chapter.
  markCurrent(chapter);
  return added;
}
