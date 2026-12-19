import {agentEdit} from './agent-marks.js';
import { Annotation, StateEffect, Transaction } from '@codemirror/state';
import { Decoration, ViewPlugin } from '@codemirror/view';

export const revisionNumber = Annotation.define();
export const refreshMarks = StateEffect.define();
const lifetime = 6000;
const fade = 500;
const maxEdits = 48;
const maxExcerpt = 48;
let serial = 0;

function excerpt(doc, from, to) {
  if (from === to) return null;
  const sample = doc.sliceString(from, Math.min(to, from + 2 * maxExcerpt));
  const chars = Array.from(sample);
  const short = chars.slice(0, maxExcerpt).join('');
  return {
    text: short.replaceAll('\n', '↵').replaceAll('\t', '⇥'),
    count: chars.length > maxExcerpt || sample.length < to - from ? null : chars.length,
  };
}
function mergeDeletion(left, right) {
  const length = left.count && right.count ? left.count + right.count : null;
  return {
    text: Array.from(left.text + right.text)
      .slice(0, maxExcerpt)
      .join(''),
    count: length && length <= maxExcerpt ? length : null,
  };
}

function authorOf(edit) {
  return Presence.author(edit.owner) || edit.person;
}
function addEdit(edits, owner, from, to, removed, backspace, now, revision) {
  const last = edits.at(-1);
  const sameBurst = owner && last && last.owner === owner && now - last.at < 1400;
  if (sameBurst && !removed && last.to === from && last.from < last.to) {
    last.to = to;
    last.at = now;
    return;
  }
  if (sameBurst && removed && from === to && last.removed && last.from === from && last.to === from) {
    last.removed = backspace ? mergeDeletion(removed, last.removed) : mergeDeletion(last.removed, removed);
    last.at = now;
    return;
  }
  edits.push({ key: ++serial, owner, person: Presence.author(owner), from, to, removed, at: now, revision });
  if (edits.length > maxEdits) edits.shift();
}

// Map existing underlines through subsequent edits. Text inserted by someone
// else in the middle gets its own mark, instead of inheriting the first one.
function remap(edits, changes) {
  const mapped = [];
  for (const entry of edits) {
    if (entry.from === entry.to) {
      const pos = changes.mapPos(entry.from, 1);
      mapped.push({ ...entry, from: pos, to: pos });
      continue;
    }
    let left = entry.from;
    function segment(end) {
      if (end <= left) return;
      const from = changes.mapPos(left, 1),
        to = changes.mapPos(end, -1);
      if (to > from)
        mapped.push({
          ...entry,
          from,
          to,
          key: left === entry.from ? entry.key : ++serial,
          removed: left === entry.from ? entry.removed : null,
        });
    }
    if (changes.touchesRange(entry.from, entry.to)) {
      changes.iterChangedRanges((a, b) => {
        if (b <= left || a >= entry.to) return;
        segment(a);
        left = Math.max(left, b);
      });
    }
    segment(entry.to);
  }
  return mapped.slice(-maxEdits);
}

function record(edits, changes, before, now, remote = false, revision, assistant) {
  const mapped = remap(edits, changes);
  if (remote && !window.Collaboration?.active) return mapped;
  const chapter = Writer.chapter?.id;
  // Replace-all can contain thousands of separate edits. Keep at most the
  // last few visual hints without retaining the removed manuscript.
  const recent = [];
  changes.iterChanges((a, b, from, to, inserted) => {
    if (b - a === inserted.length && before.sliceString(a, b) === inserted.toString()) return;
    recent.push({ a, b, from, to });
    if (recent.length > maxEdits) recent.shift();
  });
  for (const { a, b, from, to } of recent) {
    const owner = assistant || (remote ? Presence.matchAuthor(chapter, from, to, revision) : 'local');
    const removed = excerpt(before, a, b);
    const prior = edits.at(-1);
    const backspace = prior?.from === b && a < b;
    addEdit(mapped, owner, from, to, removed, backspace, now, revision);
    if (!remote && !assistant && Presence.active) Presence.note('chapters', chapter, '', from, to);
  }
  return mapped;
}

function makeBubble(edit, person) {
  const tag = document.createElement('span');
  tag.className = 'edit-flag';
  tag.dataset.author = edit.owner || 'remote';
  tag.style.setProperty('--person', Presence.color(edit.owner));
  tag.setAttribute('role', 'img');
  const tip = document.createElement('span');
  tip.className = 'edit-popover';
  const label = document.createElement('strong');
  label.textContent = person.name;
  tip.append(label);
  let action = '添加';
  if (edit.removed) {
    action = edit.from === edit.to ? '删除' : '替换';
    tag.classList.add('has-cut');
    const count = edit.removed.count;
    const removed = document.createElement('s');
    removed.textContent = edit.removed.text + (count === null ? '…' : '');
    const verb = document.createElement('span');
    verb.textContent = action + (count ? ' ' + count + ' 字符' : '');
    tip.append(verb);
    if (edit.removed.text) tip.append(removed);
  }
  tag.setAttribute('aria-label', person.name + ' · ' + action);
  const face = Presence.avatar(person, 'face-inline');
  face.removeAttribute('title');
  tag.append(face, tip);
  return tag;
}

// Decorations only paint text. The margin and deletion carets are siblings
// of the scroller, so they cannot move the caret, wrap a line or enter a copy.
class EditLayer {
  constructor(view) {
    this.view = view;
    this.hydrate = true;
    // Input methods replace their provisional text repeatedly. Collect those
    // changes and paint just the final committed transformation.
    this.startComposition = () => {
      if (!this.composition) this.composition = { doc: view.state.doc };
    };
    this.endComposition = () => {
      const pending = this.composition;
      if (!pending) return;
      pending.finished = true;
      cancelAnimationFrame(this.imeFrame);
      this.imeFrame = requestAnimationFrame(() => {
        if (this.composition === pending) this.tick();
      });
    };
    view.contentDOM.addEventListener('compositionstart', this.startComposition, true);
    view.contentDOM.addEventListener('compositionend', this.endComposition, true);
    this.motion = matchMedia('(prefers-reduced-motion: no-preference)');
    this.lastScroll = 0;
    this.enter = false;
    this.edits = [];
    this.decorations = Decoration.none;
    this.overlay = document.createElement('div');
    this.overlay.className = 'edit-layer';
    this.items = new Map();
    view.dom.append(this.overlay);
    this.measure = { key: this, read: (v) => this.read(v), write: (layout) => this.paint(layout) };
    this.request = () => {
      if (this.edits.length && !this.closed) view.requestMeasure(this.measure);
    };
    this.scroll = () => {
      this.lastScroll = performance.now();
      this.request();
    };
    view.scrollDOM.addEventListener('scroll', this.scroll, { passive: true });
    this.tick = () => {
      if (this.closed) return;
      if (view.composing) {
        this.timer = setTimeout(this.tick, 160);
        return;
      }
      view.dispatch({ effects: refreshMarks.of(null), annotations: Transaction.addToHistory.of(false) });
    };
  }
  update(update) {
    const now = performance.now();
    if (update.docChanged) this.enter = true;
    let refresh = false;
    for (const tr of update.transactions) {
      const remote = tr.annotation(Transaction.remote);
      if (tr.docChanged) {
        this.hydrate = false;
        if (this.composition && !remote) {
          const pending = this.composition;
          pending.changes = pending.changes ? pending.changes.compose(tr.changes) : tr.changes;
        } else
          this.edits = record(
            this.edits,
            tr.changes,
            tr.startState.doc,
            now,
            remote,
            tr.annotation(revisionNumber),
            tr.annotation(agentEdit)
          );
      }
      if (tr.effects.some((effect) => effect.is(refreshMarks))) refresh = true;
    }
    if (this.composition?.finished && !update.view.composing) {
      const { changes, doc } = this.composition;
      this.composition = null;
      if (changes) {
        this.edits = record(this.edits, changes, doc, now);
        this.enter = true;
        refresh = true;
      }
    }
    // A collaborator can be followed from another view. Restore the live
    // line without inventing deleted text that was never in this editor.
    if (this.hydrate && refresh) {
      this.hydrate = false;
      for (const peer of Presence.peers) {
        const spot = peer.editing;
        if (
          spot.kind !== 'chapters' ||
          spot.id !== Writer.chapter?.id ||
          spot.part ||
          spot.to > update.state.doc.length
        )
          continue;
        const removed = spot.to === spot.from ? { text: '', count: null } : null;
        addEdit(
          this.edits,
          peer.id,
          spot.from,
          spot.to,
          removed,
          false,
          now - lifetime + Math.max(0, peer.end - Date.now())
        );
      }
    }
    if (!this.edits.length && !this.decorations.size && !this.items.size) return;
    if (!update.docChanged && !refresh && !update.viewportChanged && !update.geometryChanged) return;
    this.edits = this.edits.filter((edit) => now - edit.at < lifetime);
    if (update.view.composing) {
      this.decorations = this.decorations.map(update.changes);
      return;
    }
    clearTimeout(this.timer);
    const ranges = [];
    let next = Infinity;
    for (const edit of this.edits) {
      if (!edit.owner) {
        edit.owner = Presence.matchAuthor(Writer.chapter?.id, edit.from, edit.to, edit.revision);
        if (edit.owner) this.enter = true;
      }
      edit.person = authorOf(edit);
      const remaining = lifetime - (now - edit.at);
      edit.fading = remaining <= fade;
      next = Math.min(next, edit.fading ? remaining : remaining - fade);
      if (!edit.person || edit.from === edit.to) continue;
      const mark = Decoration.mark({
        class: 'edit-range' + (edit.owner === 'local' ? '' : ' remote') + (edit.fading ? ' fading' : ''),
        attributes: {
          'data-revision': String(edit.key),
          style: '--person:' + Presence.color(edit.owner),
          title: edit.person.name + ' · ' + (edit.removed ? '替换' : '添加'),
        },
      });
      for (const range of update.view.visibleRanges) {
        const start = Math.max(edit.from, range.from),
          end = Math.min(edit.to, range.to);
        if (start < end) ranges.push(mark.range(start, end));
      }
    }
    this.decorations = Decoration.set(ranges, true);
    if (Number.isFinite(next)) this.timer = setTimeout(this.tick, Math.max(16, next + 5));
    if (this.edits.length) this.request();
    else this.paint([]);
  }
  read(view) {
    if (this.closed || !view.dom.isConnected || !view.scrollDOM.clientHeight) return [];
    const area = this.overlay.getBoundingClientRect();
    const byKey = new Map(this.edits.map((edit) => [edit.key, edit]));
    const lineHeight = view.defaultLineHeight;
    const lines = [];
    const elements = [];
    const add = (rect, edit) => {
      if (!rect || !edit?.person) return;
      const y = (rect.top + rect.bottom) / 2 - area.top;
      if (y < 0 || y > area.height) return;
      let row = lines.find((row) => Math.abs(row.y - y) < lineHeight * 0.45);
      if (!row) {
        row = { y, authors: new Map() };
        lines.push(row);
      }
      const previous = row.authors.get(edit.owner);
      if (!previous || previous.at <= edit.at) row.authors.set(edit.owner, edit);
    };
    const pieces = new Map();
    for (const node of view.contentDOM.querySelectorAll('.edit-range[data-revision]')) {
      const edit = byKey.get(Number(node.dataset.revision));
      if (!edit?.person) continue;
      for (const rect of node.getClientRects()) {
        if (rect.bottom < area.top || rect.top > area.bottom || rect.width === 0) continue;
        add(rect, edit);
        const index = pieces.get(edit.key) || 0;
        pieces.set(edit.key, index + 1);
        elements.push({
          key: 'line-' + edit.key + '-' + index,
          type: 'line',
          x: rect.left - area.left,
          y: rect.bottom - area.top + 1,
          width: rect.width,
          edit,
        });
      }
    }
    for (const edit of this.edits) {
      if (!edit.person) continue;
      const pos = edit.from;
      if (edit.from === edit.to && pos >= view.viewport.from && pos <= view.viewport.to) {
        const box = view.coordsAtPos(pos);
        if (edit.from === edit.to && box) {
          add(box, edit);
          const y = box.bottom - area.top;
          if (y >= 0 && y <= area.height)
            elements.push({ key: 'cut-' + edit.key, type: 'cut', x: box.left - area.left, y, edit });
        }
      }
      // A blank line has no glyph rectangle but is still a real edit.
      if (edit.from < edit.to) {
        for (const block of view.viewportLineBlocks) {
          if (block.from === block.to && block.from >= edit.from && block.from <= edit.to)
            add(view.coordsAtPos(block.from), edit);
        }
      }
    }
    const gutter = area.right - view.scrollDOM.getBoundingClientRect().right;
    const diameter = gutter < 34 ? 15 : 18;
    const spacing = diameter === 15 ? 8 : 11;
    const slots = Math.max(1, 1 + Math.floor((gutter - diameter - 2) / spacing));
    const appearances = new Map();
    for (const row of lines) {
      // Unattributed updates are painted neutrally until the presence receipt
      // arrives. They are not an additional person alongside known authors.
      const group = [...row.authors.values()].filter(e => e.owner || row.authors.size===1)
        .sort((a, b) => b.at - a.at);
      const y = Math.max(11, Math.min(area.height - 11, row.y));

      for (let i = 0; i < Math.min(group.length, slots); i++) {
        const edit = group[i];
        const occurrence = appearances.get(edit.owner) || 0;
        appearances.set(edit.owner, occurrence + 1);
        elements.push({
          key: 'face-' + occurrence + '-' + edit.owner,
          type: 'face',
          edit,
          x: area.width - diameter - 2 - i * spacing,
          y: y - diameter / 2,
          diameter,
          first: !occurrence,
          below: y < 60,
          extra: i === 0 ? group.slice(slots).map((e) => e.person.name) : [],
        });
      }
    }
    return elements;
  }
  paint(layout) {
    if (this.closed) return;
    const animate = this.enter && this.motion.matches && performance.now() - this.lastScroll > 90;
    this.enter = false;
    const keep = new Set();
    let firstLine;
    for (const item of layout) {
      const { key, type, edit, x, y } = item;
      const person = edit.person;
      const signature =
        type === 'face'
          ? JSON.stringify([
              person.name,
              person.tag,
              edit.removed,
              item.extra,
              edit.from === edit.to,
              Presence.color(edit.owner),
            ])
          : type;
      let node = this.items.get(key);
      const isNew = !node;
      if (!node || node.dataset.signature !== signature) {
        const next = type === 'face' ? makeBubble(edit, person) : document.createElement('span');
        if (type !== 'face') {
          next.className = type === 'cut' ? 'edit-deletion' : 'edit-stroke';
          next.setAttribute('aria-hidden', 'true');
        } else if (item.extra.length) {
          const count = document.createElement('span');
          count.className = 'edit-count';
          count.textContent = '+' + item.extra.length;
          next.append(count);
          next.title = [person.name, ...item.extra].join('、');
          next.setAttribute('aria-label', next.title);
          next.querySelector('strong').textContent = next.title;
        }
        next.dataset.signature = signature;
        if (node) node.replaceWith(next);
        else this.overlay.append(next);
        node = next;
        this.items.set(key, node);
      }
      const shade = Presence.color(edit.owner);
      node.style.setProperty('--person', shade);
      node.classList.toggle('fading', edit.fading);
      node.classList.toggle('below', !!item.below);
      if (isNew && animate && (type !== 'face' || item.first)) {
        if (type === 'line') {
          firstLine ??= y;
          node.style.animationDelay = Math.min(82, Math.round(Math.abs(y-firstLine)*0.4)) + 'ms';
        }
        node.classList.add('arrive');
      }
      const nextPosition = 'translate(' + x + 'px,' + y + 'px)';
      if (type === 'line') {
        const width = item.width + 'px';
        if (animate && !isNew && node.style.width !== width) node.style.transitionDuration = '480ms,90ms';
        else node.style.transitionDuration = '480ms,0ms';
        node.style.width = width;
      } else if (type === 'face') {
        node.style.setProperty('--face-size', item.diameter + 'px');
        if (
          animate &&
          !isNew &&
          node.style.transform &&
          Math.abs((node.lastY ?? y) - y) < 70 &&
          Math.abs((node.lastY ?? y) - y) > 3
        ) {
          node.animate([{ transform: node.style.transform }, { transform: nextPosition }], {
            duration: 150,
            easing: 'cubic-bezier(.165,.84,.44,1)',
          });
        }
        node.lastY = y;
      }
      node.style.transform = nextPosition;
      keep.add(key);
    }
    for (const [key, node] of this.items)
      if (!keep.has(key)) {
        node.remove();
        this.items.delete(key);
      }
  }
  destroy() {
    this.closed = true;
    cancelAnimationFrame(this.imeFrame);
    this.view.contentDOM.removeEventListener('compositionstart', this.startComposition, true);
    this.view.contentDOM.removeEventListener('compositionend', this.endComposition, true);
    this.composition = null;
    clearTimeout(this.timer);
    this.view.scrollDOM.removeEventListener('scroll', this.scroll);
    this.overlay.remove();
    this.items.clear();
    this.edits.length = 0;
  }
}
export const editMarks = ViewPlugin.fromClass(EditLayer, { decorations: (layer) => layer.decorations });
