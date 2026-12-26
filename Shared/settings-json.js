import {EditorState} from '@codemirror/state';
import {EditorView,keymap,lineNumbers,highlightActiveLine,highlightActiveLineGutter} from '@codemirror/view';
import {defaultKeymap,history,historyKeymap} from '@codemirror/commands';
import {parseSettings} from './setting-schema.js';

// Isolated state/history: editing preferences must never enter the novel's
// change, word-count, autosave or collaborative editing pipelines.
export function settingsEditor(host,source,mobile,report){
  let timer;
  const view=new EditorView({parent:host,state:EditorState.create({doc:source,extensions:[
    history(),lineNumbers(),highlightActiveLine(),highlightActiveLineGutter(),
    EditorView.contentAttributes.of({'aria-label':'setting.json',spellcheck:'false',autocapitalize:'off'}),
    keymap.of([...defaultKeymap,...historyKeymap]),
    EditorView.updateListener.of(u=>{
      if(!u.docChanged)return;
      clearTimeout(timer);timer=setTimeout(()=>validate(false),160);
    })
  ]})});
  const value=()=>view.state.doc.toString();
  function select(from,to){
    view.dispatch({selection:{anchor:from,head:to},effects:EditorView.scrollIntoView(from,{y:'center'})});
    view.focus();
  }
  function find(query,again=false){
    const doc=value().toLowerCase(),term=query.toLowerCase();
    if(!term)return;
    let from=doc.indexOf(term,again?view.state.selection.main.to:0);
    if(from<0&&again)from=doc.indexOf(term);
    if(from<0){report('未找到',false);return;}
    select(from,from+term.length);
  }
  function validate(focus){
    clearTimeout(timer);
    const text=value();
    try{
      const parsed=parseSettings(text,mobile);
      report('',false);
      return parsed;
    }catch(e){
      const bad=e instanceof SyntaxError;
      const position=bad?/position (\d+)/.exec(e.message)?.[1]:null;
      const offset=position!=null?Number(position):e.key?text.indexOf(JSON.stringify(e.key)):text.length;
      const at=Math.max(0,Math.min(text.length,offset));
      const line=view.state.doc.lineAt(at);
      report((Locale.en?'Line '+line.number:'第 '+line.number+' 行')+' · '+(bad?'JSON 格式有误':e.message),true);
      if(focus)select(line.from,line.to);
    }
  }
  validate(false);
  return {find,validate,value,focus:()=>view.focus(),get changed(){return value()!==source;},
    destroy(){clearTimeout(timer);view.destroy();}};
}
