import {Annotation,StateEffect,StateField} from '@codemirror/state';
import {Decoration,EditorView,WidgetType} from '@codemirror/view';

export const agentEdit=Annotation.define();
export const suggest=StateEffect.define();

class Draft extends WidgetType{
  constructor(value){super();this.value=value;}
  eq(other){return this.value===other.value;}
  toDOM(){
    const span=document.createElement('span');
    span.className='agent-ghost';
    span.title=this.value.person.name;
    span.setAttribute('aria-hidden','true');
    span.append(Presence.avatar(this.value.person),document.createTextNode(this.value.text));
    return span;
  }
}
export const agentPreview=StateField.define({
  create:()=>Decoration.none,
  update(marks,tr){
    if(tr.docChanged)return Decoration.none;
    const effect=tr.effects.find(e=>e.is(suggest));
    if(!effect)return marks;
    const value=effect.value;
    if(!value)return Decoration.none;
    const ranges=[Decoration.widget({widget:new Draft(value),side:1}).range(value.to)];
    if(value.to>value.from)ranges.push(Decoration.mark({class:'agent-out'}).range(value.from,value.to));
    return Decoration.set(ranges,true);
  },
  provide:field=>EditorView.decorations.from(field)
});
