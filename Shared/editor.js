import './controls.js';
import {chapterList} from './chapter-list.js';
window.chapterList=chapterList;
import {UserSettings} from './user-settings.js';
window.UserSettings=UserSettings;
import {Preferences} from './preferences.js';
import {Settings} from './settings.js';
window.Preferences=Preferences;
window.Settings=Settings;
import {Agent} from './agent.js';
window.Agent=Agent;
import {agentEdit,agentPreview,suggest} from './agent-marks.js';
import {isolateHistory} from '@codemirror/commands';
import { Scaling } from './scaling.js';
window.Scaling=Scaling;
import { Archives } from './archives.js';
window.Archives=Archives;
import { Structure } from './structure.js';
import { Composer } from './composer.js';
import { localField } from './fragments.js';
import { overview } from './minimap.js';
import { Shelf } from './shelf.js';
window.Shelf=Shelf;
window.Composer=Composer;
window.Structure=Structure;
import { revisionNumber } from './edit-marks.js';
import { textEdit } from './client-changes.js';
import { Preview } from './preview.js';
import { pinsFor, equal } from './team-model.js';
import { Presence } from './presence.js';
import { validate } from '../server/validate.mjs';
import { validateTerrain, parseMapFile, MAX_HTML } from './terrain-format.js';
import { mountTerrain } from './terrain.js';
import { Collaboration } from './collaboration.js';
import * as StoryModel from './story-index.js';
window.StoryModel=StoryModel;
import { EditorState, Transaction } from '@codemirror/state';
import { EditorView, keymap, placeholder, Decoration } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, undo, redo } from '@codemirror/commands';
import { find, replace, clearFind, refreshFind, searchMarks, replaceHistory, dispatchEditor } from './writer-search.js';

window.pinsFor = pinsFor;
window.sameValue = equal;
window.Preview = Preview;
window.Presence = Presence;
window.validateWork = state => validate(state, undefined, validateTerrain);
window.Terrain = { mount:mountTerrain, parse:parseMapFile, limit:MAX_HTML };
window.Collaboration = Collaboration;
window.Writer = (() => {
  const sessions = new WeakMap(),
    counts = new WeakMap();
  let editor = null,
    current = null,
    onChange = null,
    onBlur = null;
  const recent = new Map();
  let positions = [],
    savePositionTimer = 0,
    selectionTimer = 0;
  try {
    const data = JSON.parse(localStorage.getItem('quinternion-positions'));
    if (Array.isArray(data))
      positions = data.filter((item) => item && typeof item.key === 'string').slice(-48);
  } catch {}
  const words = N.count;
  const keyFor = (chapter) => (App.state.cloud?.id || App.state.id) + '/' + chapter.id;
  function rememberPosition() {
    clearTimeout(savePositionTimer);
    if (!editor || !current || restoring || Preview.shown) return;
    const { anchor, head } = editor.state.selection.main;
    const key = keyFor(current);
    const scroller = editor.scrollDOM;
    const top = scroller.scrollTop;
    let position = 0,
      offset = 0;
    // A wrapped document's estimated total height changes as lines are
    // measured. The first visible character remains stable through reflow.
    if (top > 0 && scroller.clientHeight) {
      const bounds = scroller.getBoundingClientRect();
      position =
        editor.posAtCoords({ x: bounds.left + 15, y: bounds.top + 15 }, false) ?? editor.viewport.from;
      const box = editor.coordsAtPos(position);
      if (box) offset = box.top - bounds.top;
    }
    positions = positions.filter((item) => item.key !== key).slice(-47);
    positions.push({ key, anchor, head, position, offset, length: editor.state.doc.length });
    try {
      localStorage.setItem('quinternion-positions', JSON.stringify(positions));
    } catch {}
  }
  function later() {
    clearTimeout(savePositionTimer);
    savePositionTimer = setTimeout(rememberPosition, 550);
  }
  function session(chapter) {
    let s = sessions.get(chapter);
    if (!s) {
      const text = chapter.text || '';
      const old = counts.get(chapter);
      s = { state: null, text, words: old?.text === text ? old.words : words(text), hasBang:text.includes('!') };
      counts.delete(chapter);
      sessions.set(chapter, s);
      Object.defineProperty(chapter, 'text', {
        enumerable: true,
        configurable: true,
        get() {
          return (s.text ??= s.state.doc.toString());
        },
        set(value) {
          if (current === chapter && editor) {
            Composer.close();
            if(Preview.shown)Preview.set(false);
          }
          s.text = String(value ?? '').replace(/\r\n?/g, '\n');
          s.scroll = null;
          s.words = words(s.text);
          s.hasBang = s.text.includes('!');
          s.state = null;
          if (current === chapter && editor) {
            clearFind();
            s.state = EditorState.create({ doc: s.text, extensions: extensions() });
            editor.setState(s.state);
          }
        },
      });
    }
    if (!s.state) {
      const place = positions.find((item) => item.key === keyFor(chapter));
      const safe =
        place &&
        place.length === s.text.length &&
        [place.anchor, place.head].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= place.length);
      const selection = safe ? { anchor: place.anchor, head: place.head } : undefined;
      s.state = EditorState.create({ doc: s.text, selection, extensions: extensions() });
      s.place =
        safe &&
        Number.isInteger(place.position) &&
        place.position > 0 &&
        place.position <= s.text.length &&
        Number.isFinite(place.offset)
          ? place
          : null;
    }
    recent.delete(chapter);
    recent.set(chapter, s);
    // Evict only detached sessions. Keep the manuscript text and word count.
    let size = 0;
    for (const entry of recent.values()) size += entry.state?.doc.length || 0;
    while (recent.size > 20 || (recent.size > 1 && size > 10000000)) {
      const oldest = recent.keys().next().value;
      if (oldest === current || oldest === chapter) break;
      const prior = recent.get(oldest);
      if (prior.state) {
        size -= prior.state.doc.length;
        prior.text ??= prior.state.doc.toString();
        prior.state = null;
        prior.scroll = null;
      }
      recent.delete(oldest);
    }
    return s;
  }
  // An edit inside a tag can change whether the entire tag counts as prose.
  // A hosted tag spans at most 327 UTF-16 units. Merge nearby edits before
  // counting so the same tag isn't charged twice in a multi-cursor edit.
  function countChanges(s,update){
    let added=0,removed=0,part;
    const before=update.startState.doc,after=update.state.doc;
    if(!s.hasBang)update.changes.iterChanges((_a,_b,_x,_y,inserted)=>{
      if(!s.hasBang&&inserted.toString().includes('!'))s.hasBang=true;
    });
    function finish(){
      if(!part)return;
      const {a,b,x,y}=part;
      const left=before.sliceString(a,b),right=after.sliceString(x,y);
      const diff=N.delta(N.prose(left),N.prose(right));
      added+=diff.added;removed+=diff.removed;
    }
    update.changes.iterChanges((a,b,x,y,inserted)=>{
      const text=inserted.toString();
      if(!s.hasBang){
        added+=words(text);removed+=words(before.sliceString(a,b));return;
      }
      if(!part||part.b<a-332){
        finish();
        part={a:Math.max(0,a-332),x:Math.max(0,x-332)};
      }
      part.b=Math.min(before.length,b+332);
      part.y=Math.min(after.length,y+332);
    });
    finish();
    s.words+=added-removed;
    return {added,removed};
  }
  function selectionStatus() {
    const label = document.getElementById('selection-count');
    if (!label) return;
    const range = editor?.state.selection.main;
    label.hidden = !range || range.empty || Preview.shown || App.ui.view !== 'write';
    if (!label.hidden) {
      const total =
        range.from === 0 && range.to === editor.state.doc.length
          ? count(current)
          : words(editor.state.doc.sliceString(range.from, range.to));
      label.textContent = '选中 ' + total.toLocaleString();
    }
  }
  // Extension definitions are immutable. Allocate theme, keymap and plugins once;
  // every chapter still has an independent EditorState, history and selection.
  const activeLine=Decoration.line({class:'cm-activeLine'});
  let sharedExtensions;
  function extensions() {
    return sharedExtensions ??= [
      localField,
      overview,
      searchMarks,
      replaceHistory,
      EditorView.decorations.compute(['selection','doc'],state=>{
        const caret=state.selection.main;
        if(!caret.empty)return Decoration.none;
        return Decoration.set([activeLine.range(state.doc.lineAt(caret.head).from)]);
      }),
      Presence.editMarks,
      agentPreview,
      history({ minDepth: 60 }),
      EditorView.lineWrapping,
      placeholder('正文'),
      EditorView.contentAttributes.of({ id: 'editor', 'aria-label': '正文', spellcheck: 'false' }),
      keymap.of([
        {key:'Mod-b',run:()=>Composer.wrap('**','**')},
        {key:'Mod-i',run:()=>Composer.wrap('*','*')},
        {key:'Mod-Shift-m',run:()=>{Composer.assistant('LaTeX');return true;}},
        {key:'Mod-Shift-Enter',run:()=>{Preview.local();return true;}},
        {
          key: 'Tab',
          run: (v) => {
            v.dispatch(v.state.replaceSelection('　　'));
            return true;
          },
        },
        ...defaultKeymap,
        ...historyKeymap,
      ]),
      EditorView.updateListener.of((update) => {
        if (!current) return;
        const s = sessions.get(current);
        s.state = update.state;
        Composer.track(update);
        Preview.track(update);
        if (update.docChanged || update.selectionSet) {
          later();
          cancelAnimationFrame(selectionTimer);
          selectionTimer = requestAnimationFrame(selectionStatus);
        }
        if (update.docChanged) {
          Preview.changed();
          const {added,removed}=countChanges(s,update);
          s.text = null;
          const isRemote = update.transactions.some((tr) => tr.annotation(Transaction.remote));
          if (isRemote || update.transactions.some(tr=>tr.annotation(agentEdit))) {
            App.changed('chapters');
            App.status();
            App.refreshMatches(false);
          } else {
            onChange?.({ added, removed });
          }
        }
      }),
      EditorView.domEventHandlers({
        paste(e){
          const file=[...e.clipboardData?.files||[]].find(f=>f.type.startsWith('image/'));
          if(!file)return false;
          e.preventDefault();Composer.file(file);return true;
        },
        drop(e,v){
          const file=[...e.dataTransfer?.files||[]].find(f=>f.type.startsWith('image/'));
          if(!file)return false;
          e.preventDefault();Composer.file(file,v.posAtCoords({x:e.clientX,y:e.clientY},false));return true;
        },
        compositionend() {
          requestAnimationFrame(() => Presence.markEditor());
        },
        blur() {
          onBlur?.();
        },
      }),
      EditorView.theme({
        '&': { height: '100%', backgroundColor: 'transparent' },
        '&.cm-focused': { outline: 'none' },
        '.cm-scroller': {
          overflow: 'auto',
          fontFamily: 'var(--content-font)',
          fontSize: 'var(--font)',
          lineHeight: 'var(--leading)',
          letterSpacing: '.025em',
        },
        '.cm-content': { padding: '0', caretColor: 'var(--accent)' },
        '.cm-line': { padding: '0' },
        '.cm-placeholder': { color: 'var(--muted)', opacity: '.45' },
      }),
    ];
  }
  // Capture before changing the title or sidebar, while layout is still clean.
  let prepared = null, restoring = null;
  function beforeSwitch() {
    retain();
    prepared=editor?.state;
    queueMicrotask(()=>{prepared=null;});
  }
  function retain() {
    clearTimeout(savePositionTimer);
    cancelAnimationFrame(selectionTimer);
    if (!editor || !current) return;
    rememberPosition();
    const s = sessions.get(current);
    s.state = editor.state;
    // The source viewport stays laid out while the preview is visible.
    // setState paints the target viewport during its next measure. A second
    // switch in the same frame must not save the transient top of the page.
    if(!restoring)s.scroll = editor.scrollSnapshot();
    restoring = null;
    clearFind();
  }
  function restore(s) {
    if(s.scroll||s.place){
      const mark=restoring={};
      const target=s.scroll||EditorView.scrollIntoView(s.place.position,{y:'start',yMargin:s.place.offset});
      editor.dispatch({effects:target});
      editor.requestMeasure({
        key:restore,
        read:()=>mark,
        write:measured=>{if(restoring===measured)restoring=null;},
      });
    }else editor.scrollDOM.scrollTop = 0;
    selectionStatus();
    if (Presence.active) Presence.markEditor();
  }
  function mount(host, chapter, callbacks) {
    const same = editor?.dom.parentElement === host;
    if (!same) destroy();
    if (same && chapter !== current && prepared !== editor.state) retain();
    prepared=null;
    onChange = callbacks.change;
    onBlur = callbacks.blur;
    if (same && chapter === current) return;
    current = chapter;
    const s = session(chapter);
    if (same) editor.setState(s.state);
    else {
      editor = new EditorView({ state: s.state, parent: host, dispatchTransactions:dispatchEditor });
      editor.scrollDOM.addEventListener('scroll', later, { passive: true });
    }
    restore(s);
  }
  function destroy() {
    Composer.close();
    Preview.cancel();
    if (editor) {
      retain();
      editor.scrollDOM.removeEventListener('scroll', later);
      editor.destroy();
    }
    editor = null;
    current = null;
    onChange = null;
    onBlur = null;
    selectionStatus();
  }
  function count(chapter) {
    if (!chapter) return 0;
    const s = sessions.get(chapter);
    if (s) return s.words;
    const old = counts.get(chapter);
    if (old?.text === chapter.text) return old.words;
    const n = words(chapter.text || '');
    counts.set(chapter, { text: chapter.text, words: n });
    return n;
  }
  function jumpTo(from, to) {
    if (!editor) return;
    const size = editor.state.doc.length;
    from = Math.min(size, Math.max(0, from));
    to = Math.min(size, Math.max(from, to));
    editor.dispatch({
      selection: { anchor: from, head: to },
      effects: EditorView.scrollIntoView(from, { y: 'center' }),
    });
    editor.focus();
  }
  function anchor(x, y) {
    if (!editor) return null;
    const pos = editor.posAtCoords({ x, y }, false) ?? editor.viewport.from;
    const box = editor.coordsAtPos(pos);
    return box ? { pos, top: box.top } : null;
  }
  function restoreAnchor(value) {
    if (!editor || !value) return;
    editor.requestMeasure({
      read: (v) => v.coordsAtPos(Math.min(value.pos, v.state.doc.length)),
      write: (box) => {
        if (box && editor) editor.scrollDOM.scrollTop += box.top - value.top;
      },
    });
  }
  function receive(chapter, changes, updates) {
    const s = session(chapter);
    const remote = (state, step, revision) =>
      state.update({
        changes: step,
        annotations: [
          Transaction.remote.of(true),
          Transaction.addToHistory.of(false),
          revisionNumber.of(revision),
        ],
      });
    if (editor && current === chapter && updates?.length) {
      let state = s.state;
      const transactions = [];
      for (const step of updates) {
          const tr = remote(state, step.change, step.revision);
        transactions.push(tr);
        state = tr.state;
      }
      editor.update(transactions);
      return;
    }
    const tr = remote(s.state, changes, undefined);
    if (editor && current === chapter) {
      editor.dispatch(tr);
      return;
    }
    countChanges(s,tr);
    s.state = tr.state;
    s.text = null;
    App.changed('chapters');
    App.status();
  }
  return {
    textEdit,
    previewAgent(value){
      if(!editor||editor.composing)return;
      if(value&&(value.chapter!==current||value.to>editor.state.doc.length||Preview.shown))return;
      editor.dispatch({effects:suggest.of(value)});
    },
    applyAgent(chapter,change,person){
      if(editor&&current===chapter){
        if(Preview.shown)Preview.set(false);
        editor.dispatch({changes:change,annotations:[agentEdit.of(person.id),isolateHistory.of('full')],
          effects:EditorView.scrollIntoView(change.from,{y:'nearest'})});
      }else{
        // Preserve the detached editor's undo stack and mapped selection.
        // Never mount a background chapter or disturb the active viewport.
        const cached=sessions.get(chapter);
        if(cached?.state){
          const tr=cached.state.update({changes:change,annotations:[agentEdit.of(person.id),isolateHistory.of('full')]});
          countChanges(cached,tr);
          cached.state=tr.state;cached.text=null;
          if(cached.scroll)cached.scroll=cached.scroll.map(tr.changes);
          if(cached.place)cached.place={...cached.place,position:tr.changes.mapPos(cached.place.position)};
        }else chapter.text=chapter.text.slice(0,change.from)+change.insert+chapter.text.slice(change.to);
        App.changed('chapters');
      }
    },
    beforeSwitch,
    mount,
    destroy,
    count,
    find,
    replace,
    receive,
    jumpTo,
    clearFind,
    refreshFind,
    selectionStatus,
    rememberPosition,
    anchor,
    restoreAnchor,
    resize: () => editor?.requestMeasure(),
    showOverview(value){
      const map=editor?.plugin(overview);
      if(map&&map.enabled!==value){map.enabled=value;map.show();}
    },
    focus: () => { if(editor && !editor.hasFocus)editor.focus(); },
    undo: () => editor && undo(editor),
    redo: () => editor && redo(editor),
    get composing() {
      return !!(editor?.composing || editor?.plugin(Presence.editMarks)?.composition);
    },
    get view() {
      return editor;
    },
    get chapter() {
      return current;
    },
    get length() {
      return editor?.state.doc.length || 0;
    },
  };
})();
