import { encodeChanges as encodeWireChanges } from '../server/wire.mjs';

// Use a single span for a saved editing burst. Retain complete code points
// at both ends even when two different emoji share a UTF-16 surrogate.
export function textEdit(before, after) {
  if (before === after) return { from: 0, to: 0, insert: '' };
  let from = 0,
    to = before.length,
    end = after.length;
  while (from < to && from < end && before.charCodeAt(from) === after.charCodeAt(from)) from++;
  const low = (s, i) => s.charCodeAt(i) >= 0xdc00 && s.charCodeAt(i) <= 0xdfff;
  if (from > 0 && low(before, from)) from--;
  while (to > from && end > from && before.charCodeAt(to - 1) === after.charCodeAt(end - 1)) {
    to--;
    end--;
  }
  if (low(before, to)) {
    to++;
    end++;
  }
  return { from, to, insert: after.slice(from, end) };
}

// Keep chapter deltas on code point boundaries without changing the wire
// format. Graphs, snapshots and all other records use the existing codec.
export function encodeChanges(ops, compact, current) {
  const changes = [];
  let start = 0;
  function appendUntil(end) {
    if (start < end) {
      for (const entry of encodeWireChanges(ops.slice(start, end), compact, current)) changes.push(entry);
    }
  }
  for (let i = 0; i < ops.length; i++) {
    const { key, before, after } = ops[i];
    if (!key.startsWith('chapters/') || typeof before?.text !== 'string' || typeof after?.text !== 'string')
      continue;
    appendUntil(i);
    const { text, ...fields } = after;
    changes.push({ key, fields, ...textEdit(before.text, text) });
    start = i + 1;
  }
  if (!start) return encodeWireChanges(ops, compact, current);
  appendUntil(ops.length);
  return changes;
}
