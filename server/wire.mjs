import { validate } from './validate.mjs';

export const groups = ['chapters', 'people', 'queue', 'story', 'boards', 'trash', 'versions'];
const idPattern = /^[a-zA-Z0-9_-]{1,80}$/;
const forbidden = new Set(['__proto__', 'prototype', 'constructor', 'maps', 'team', 'prefs']);

function checkFields(value, depth = 0) {
  if (depth > 32) throw Error('嵌套过深');
  if (!value || typeof value !== 'object') return;
  if (value.kind === 'maps') throw Error('地图仅在本机保存');
  for (const key of Object.keys(value)) {
    if (forbidden.has(key)) throw Error('字段无效');
    checkFields(value[key], depth + 1);
  }
}

// Each shared record has a stable key. An order record belongs to each collection.
export function checkBook(flat, previous) {
  if (!flat || typeof flat.title !== 'string') throw Error('作品名称无效');
  const state = { version: 1, id: 'shared', maps: [], stats: {} };
  const expected = new Set(['title']);
  for (const group of groups) {
    const key = group + '/@';
    const order = flat[key];
    if (!Array.isArray(order) || new Set(order).size !== order.length) throw Error('目录无效');
    expected.add(key);
    state[group] = order.map((id) => {
      if (typeof id !== 'string' || !idPattern.test(id)) throw Error('编号无效');
      const record = group + '/' + id;
      expected.add(record);
      if (flat[record]?.id !== id) throw Error('缺少记录');
      return flat[record];
    });
  }
  for (const key of Object.keys(flat)) {
    if (/^stats\/\d{4}-\d\d-\d\d$/.test(key)) state.stats[key.slice(6)] = flat[key];
    else if (key.startsWith('pins/')) {
      const pin = flat[key];
      if (
        !pin ||
        !idPattern.test(pin.id) ||
        key !== 'pins/' + pin.id ||
        !idPattern.test(pin.atlas) ||
        !Number.isFinite(pin.x) ||
        !Number.isFinite(pin.y) ||
        typeof pin.name !== 'string' ||
        typeof pin.body !== 'string' ||
        Object.keys(pin).some((k) => !['id', 'name', 'body', 'x', 'y', 'atlas', 'links'].includes(k)) ||
        !Array.isArray(pin.links) ||
        pin.links.some((link) => !link || !idPattern.test(link.id) || !groups.includes(link.kind))
      )
        throw Error('标记无效');
    } else if (!expected.has(key)) throw Error('共享范围无效');
    if (previous?.[key] !== flat[key]) checkFields(flat[key]);
  }
  for (const chapter of state.chapters) {
    if (typeof chapter.text !== 'string') throw Error('正文无效');
  }
  validate(state, previous);
  return flat;
}

// A change to one object in a large board should not retransmit its neighbors.
// Keep the order implicit unless IDs were added, removed or reordered.
function rowDelta(before, after) {
  const old = new Map(before.map((row) => [row.id, row]));
  const put = [];
  let reordered = before.length !== after.length;
  for (const [index, row] of after.entries()) {
    const previous = old.get(row.id);
    if (!previous || JSON.stringify(row) !== JSON.stringify(previous)) put.push(row);
    if (before[index]?.id !== row.id) reordered = true;
  }
  if (!put.length && !reordered) return;
  return reordered ? { put, order: after.map((row) => row.id) } : { put };
}

function updateRows(before, delta) {
  if (!delta) return before;
  if (!Array.isArray(delta.put) || (delta.order !== undefined && !Array.isArray(delta.order))) {
    throw Error('图形变更无效');
  }
  const rows = new Map(before.map((row) => [row.id, row]));
  const order = delta.order ?? [...rows.keys()];
  const touched = new Set();
  for (const row of delta.put) {
    if (touched.has(row.id)) throw Error('图形重复');
    touched.add(row.id);
    rows.set(row.id, row);
  }
  const result = order.map((id) => {
    if (!rows.has(id)) throw Error('缺少图形');
    touched.delete(id);
    return rows.get(id);
  });
  if (touched.size) throw Error('图形顺序无效');
  return result;
}

// Offsets are UTF-16 code units on both ends. JSON escapes lone surrogates.
export function encodeChanges(ops, compact = false, current = null) {
  return ops.map(({ key, before, after }) => {
    if (
      compact &&
      key.startsWith('versions/') &&
      typeof after?.text === 'string' &&
      current?.['chapters/' + after.chapterId]?.text === after.text
    ) {
      const { text, ...snapshot } = after;
      return { key, snapshot };
    }
    if (compact && key.startsWith('boards/') && before?.nodes && after?.nodes) {
      const { nodes, edges, ...fields } = after;
      return {
        key,
        graph: { fields, nodes: rowDelta(before.nodes, nodes), edges: rowDelta(before.edges, edges) },
      };
    }
    if (
      !key.startsWith('chapters/') ||
      typeof before?.text !== 'string' ||
      typeof after?.text !== 'string'
    ) {
      return { key, value: after };
    }
    const a = before.text,
      { text: b, ...fields } = after;
    let from = 0,
      to = a.length,
      end = b.length;
    while (from < to && from < end && a[from] === b[from]) from++;
    while (from < to && from < end && a[to - 1] === b[end - 1]) {
      to--;
      end--;
    }
    return { key, fields, from, to, insert: b.slice(from, end) };
  });
}
// A typing burst cannot alter the hierarchy or other records when all chapter
// metadata is unchanged. Validate only its offsets, text and daily counters.
export function expandText(book, changes) {
  return changes.map(op => {
    if (Array.isArray(op)) {
      if (op.length!==5 || typeof op[1]!=='string')throw Error('增量格式无效');
      if (op[0]==='s') return {key:'stats/'+op[1],value:{added:op[2],removed:op[3],seconds:op[4]}};
      if(op[0]!=='c'||typeof op[4]!=='string')throw Error('正文增量无效');
      op={key:'chapters/'+op[1],from:op[2],to:op[3],insert:op[4]};
    }
    if (typeof op.insert !== 'string' || Object.hasOwn(op,'fields') || !op.key.startsWith('chapters/'))return op;
    const {text,...fields}=book[op.key]||{};
    if (typeof text !== 'string')throw Error('章节不存在');
    return {...op,fields};
  });
}

export function sparsePatch(book, changes) {
  if (!changes.length || changes.length>8)return null;
  const prior=Object.create(null);
  for (const {key} of changes) {
    if (typeof key!=='string' || (!key.startsWith('chapters/') && !key.startsWith('stats/')))return null;
    prior[key]=book[key];
  }
  const next=patch(prior,changes);
  for (const {key} of changes) {
    const row=next[key];
    if (/^stats\/\d{4}-\d\d-\d\d$/.test(key) && row && Object.keys(row).length===3 &&
        ['added','removed','seconds'].every(k=>Number.isFinite(row[k])&&row[k]>=0))continue;
    if (key.startsWith('chapters/') && typeof prior[key]?.text==='string' && typeof row?.text==='string') {
      const {text:a,...before}=prior[key], {text:b,...after}=row;
      if (JSON.stringify(before)===JSON.stringify(after))continue;
    }
    return null;
  }
  return next;
}
export function checkedPatch(book,changes) {
  const delta=sparsePatch(book,changes);
  return delta ? {...book,...delta} : checkBook(patch(book,changes),book);
}
export function patch(book, changes) {
  return applyBatch({...book},changes);
}
// A reconnect may carry thousands of consecutive revisions. Keep the old
// baseline immutable and reuse just one scratch index for the whole replay.
export function replay(book,batches) {
  const copy={...book};
  for(const batch of batches)applyBatch(copy,batch);
  return checkBook(copy,book);
}
function applyBatch(result, changes) {
  if (!Array.isArray(changes)) throw Error('变更无效');
  const seen = new Set();
  const snapshots = [];
  for (const op of changes) {
    const { key } = op;
    if (typeof key !== 'string' || forbidden.has(key) || seen.has(key)) throw Error('记录无效');
    const [kind, id, ...rest] = key.split('/');
    if (
      key !== 'title' &&
      (rest.length ||
        !id ||
        (!groups.includes(kind) && kind !== 'pins' && kind !== 'stats') ||
        !(id === '@' || idPattern.test(id)))
    )
      throw Error('记录无效');
    if (Object.hasOwn(op, 'snapshot')) {
      if (
        kind !== 'versions' ||
        op.snapshot?.id !== id ||
        Object.keys(op).length !== 2 ||
        Object.hasOwn(op.snapshot, 'text') ||
        !idPattern.test(op.snapshot.chapterId)
      )
        throw Error('历史变更无效');
      snapshots.push(op);
      seen.add(key);
      continue;
    }
    if (Object.hasOwn(op, 'graph')) {
      const old = result[key];
      if (kind !== 'boards' || !old?.nodes || Object.keys(op).length !== 2) throw Error('画布变更无效');
      const { fields, nodes, edges } = op.graph;
      if (fields.id !== id) throw Error('画布编号无效');
      result[key] = { ...fields, nodes: updateRows(old.nodes, nodes), edges: updateRows(old.edges, edges) };
      seen.add(key);
      continue;
    }
    const fieldsAllowed = Object.hasOwn(op, 'value')
      ? ['key', 'value']
      : ['key', 'fields', 'from', 'to', 'insert'];
    if (Object.keys(op).some((field) => !fieldsAllowed.includes(field))) throw Error('更新字段无效');
    seen.add(key);
    if (Object.hasOwn(op, 'value')) {
      if (op.value === null) delete result[key];
      else result[key] = op.value;
      continue;
    }
    const { fields, from, to, insert } = op;
    const text = result[key]?.text;
    if (
      !key.startsWith('chapters/') ||
      typeof text !== 'string' ||
      typeof insert !== 'string' ||
      !Number.isSafeInteger(from) ||
      !Number.isSafeInteger(to) ||
      from < 0 ||
      from > to ||
      to > text.length
    ) {
      throw Error('正文变更无效');
    }
    result[key] = { ...fields, text: text.slice(0, from) + insert + text.slice(to) };
  }
  // Snapshots refer to the final text in this batch, even if the chapter
  // edit was encoded after its history entry.
  for (const { key, snapshot } of snapshots) {
    const chapter = result['chapters/' + snapshot.chapterId];
    if (typeof chapter?.text !== 'string') throw Error('历史正文缺失');
    result[key] = { ...snapshot, text: chapter.text };
  }
  return result;
}
