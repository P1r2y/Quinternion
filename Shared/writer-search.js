import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import { StateEffect, Transaction } from '@codemirror/state';
import { invertedEffects, isolateHistory } from '@codemirror/commands';
import { revealRange } from './fragments.js';

// Store one offset per block instead of one object for every occurrence.
// The last search is valid for exactly one immutable CodeMirror document.
const stride = 128;
let cache = null;
const repaint = StateEffect.define();
// CodeMirror cannot infer a caret inside a replacement that spans the entire
// manuscript from the inverse offsets. Keep two tiny endpoints in history,
// never a second copy of the manuscript. Discard them on remote rebases.
const restore = StateEffect.define({map: (value, changes)=>changes.empty?value:undefined});
export const replaceHistory = invertedEffects.of(tr=>{
  const saved=tr.effects.find(effect=>effect.is(restore));
  if(saved)return [saved];
  if(!tr.isUserEvent('input.replace.all'))return [];
  const original=tr.startState.selection.main;
  return [restore.of({undo:original.from,redo:tr.newSelection.main.head})];
});
export function dispatchEditor(transactions,view){
  const last=transactions.at(-1);
  if(!last)return;
  const selection=last.newSelection.main;
  const saved=last.effects.find(effect=>effect.is(restore));
  const at=saved?.value[last.isUserEvent('redo')?'redo':'undo'];
  if(at!=null||selection.from>selection.to){
    const anchor=Math.max(0,Math.min(last.newDoc.length,at??selection.head));
    const correct=last.state.update({selection:{anchor},annotations:Transaction.addToHistory.of(false),
      effects:EditorView.scrollIntoView(anchor,{y:'nearest'})});
    view.update([...transactions,correct]);
  }else view.update(transactions);
}
function indexFor(view, query) {
  const doc = view.state.doc;
  if (cache?.doc === doc && cache.query === query) return cache;
  const current = Writer.chapter.text;
  const text = current.length === doc.length ? current : doc.toString();
  const blocks = [];
  let count = 0;
  for (let at = text.indexOf(query); at !== -1; at = text.indexOf(query, at + query.length)) {
    if (count % stride === 0) blocks.push(at);
    count++;
  }
  cache = { doc, query, text, blocks, count };
  return cache;
}
function lowerBound(list, target) {
  let low = 0,
    high = list.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (list[mid] < target) low = mid + 1;
    else high = mid;
  }
  return low;
}
function locate(index, position, backward) {
  const { blocks, text, query, count } = index;
  if (!count) return null;
  let block = Math.max(0, lowerBound(blocks, position) - 1);
  if (backward && position <= blocks[0]) {
    block = blocks.length - 1;
    position = text.length + 1;
  }
  let at = blocks[block],
    ordinal = block * stride;
  while (at !== -1 && at < position) {
    const next = text.indexOf(query, at + query.length);
    if (backward && (next === -1 || next >= position)) break;
    at = next;
    ordinal++;
  }
  return at === -1 ? { from: blocks[0], ordinal: 0 } : { from: at, ordinal };
}
function highlights(view) {
  if (
    !cache ||
    cache.doc !== view.state.doc ||
    !cache.count ||
    document.getElementById('find-box')?.hidden !== false
  )
    return Decoration.none;
  const { text, query } = cache;
  const result = [];
  let last = -1;
  for (const range of view.visibleRanges) {
    let at = locate(cache, Math.max(0, range.from - query.length + 1), false)?.from;
    if (at == null || at + query.length <= range.from) continue;
    for (; at !== -1 && at < range.to; at = text.indexOf(query, at + query.length)) {
      if (at <= last) continue;
      const selected =
        view.state.selection.main.from === at && view.state.selection.main.to === at + query.length;
      result.push(
        Decoration.mark({ class: selected ? 'hit-current' : 'hit-other' }).range(at, at + query.length)
      );
      last = at;
    }
  }
  return Decoration.set(result);
}
export const searchMarks = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = highlights(view);
    }
    update(update) {
      if (!cache && !this.decorations.size) return;
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        update.transactions.some((t) => t.effects.some((e) => e.is(repaint)))
      ) {
        this.decorations = highlights(update.view);
      }
    }
  },
  { decorations: (value) => value.decorations }
);

function display(position, total) {
  const count = document.getElementById('find-count');
  if (count && !count.closest('[hidden]')) count.textContent = total ? position + ' / ' + total : '0';
}
export function clearFind() {
  if (!cache) return;
  cache = null;
  if (Writer.view) Writer.view.dispatch({ effects: repaint.of(null) });
}
export function refreshFind(query) {
  const view = Writer.view;
  if (!view || !query) return;
  const index = indexFor(view, query);
  const selection = view.state.selection.main;
  const match = locate(index, selection.from, false);
  const selected = match?.from === selection.from && selection.to - selection.from === query.length;
  view.dispatch({ effects: repaint.of(null) });
  display(selected ? match.ordinal + 1 : 0, index.count);
}
export function find(query, back = false, focus = true, include = false) {
  const view = Writer.view;
  if (!query || !view) {
    clearFind();
    display(0, 0);
    return 0;
  }
  const index = indexFor(view, query);
  const selection = view.state.selection.main;
  const match = locate(index, back || include ? selection.from : selection.to, back);
  if (match) {
    const to = match.from + query.length;
    view.dispatch({
      selection: { anchor: match.from, head: to },
      effects: [...revealRange(view.state,match.from,to),repaint.of(null),EditorView.scrollIntoView(match.from,{y:'center'})],
    });
    if (focus && !view.hasFocus) view.focus();
  } else view.dispatch({ effects: repaint.of(null) });
  display(match ? match.ordinal + 1 : 0, index.count);
  return index.count;
}
export function replace(query, text, all) {
  const view = Writer.view;
  if (!view || !query) return;
  const selection = view.state.selection.main,
    doc = view.state.doc;
  if (!all && doc.sliceString(selection.from, selection.to) !== query) {
    find(query, false, false);
    return;
  }
  if (all) {
    const index = indexFor(view, query);
    if (!index.count) return;
    const changes = [];
    // A very common character can produce hundreds of thousands of edits.
    if (index.count > 2048) {
      changes.push({ from: 0, to: doc.length, insert: index.text.replaceAll(query, () => text) });
    } else {
      for (
        let pos = index.text.indexOf(query);
        pos !== -1;
        pos = index.text.indexOf(query, pos + query.length)
      ) {
        changes.push({ from: pos, to: pos + query.length, insert: text });
      }
    }
    // Mapping an old search selection through a whole-document change can
    // select the replacement itself. End at one explicit, valid caret.
    const first=index.blocks[0];
    view.dispatch({ changes, selection:{anchor:first+text.length}, annotations:isolateHistory.of('full'), userEvent: 'input.replace.all' });
    refreshFind(query);
    return;
  } else {
    view.dispatch({
      changes: { from: selection.from, to: selection.to, insert: text },
      selection: { anchor: selection.from + text.length },
      annotations:isolateHistory.of('full'),
      userEvent: 'input.replace',
    });
  }
  find(query, false, false);
}
