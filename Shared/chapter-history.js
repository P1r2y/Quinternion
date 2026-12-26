import {selectHistory} from './backup-format.js';

// Opening a book, switching panes and closing the app can all request a
// snapshot. Do not trim imported history simply by looking at a chapter.
const opened=new WeakMap();
export function loaded(book){
  for(const chapter of book.chapters)opened.set(chapter,{text:chapter.text,title:chapter.title});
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
  opened.delete(chapter);
  list.push({id:uid(),chapterId:id,title,text,at});
  // Local preferences must not delete a collaborator's snapshots.
  if(!book.cloud)book.versions=selectHistory(list,options['history.perChapter'],options['history.maxMB']);
  return true;
}
