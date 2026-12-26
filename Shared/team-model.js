import { textEdit } from './client-changes.js';
import { groups } from '../server/wire.mjs';
const blocked = new Set(['__proto__', 'prototype', 'constructor']);
export function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]))
  );
}
function clean(value, localLinks = false) {
  if (Array.isArray(value)) return value.map((v) => clean(v, localLinks));
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (blocked.has(k)) throw Error('字段无效');
    out[k] =
      k === 'links' && Array.isArray(v) && !localLinks
        ? v.filter((x) => x?.kind !== 'maps').map((x) => clean(x))
        : clean(v, localLinks);
  }
  return out;
}
// The flat keys make a chapter edit independent of the person's card or the chapter order.
const mapKeys = new WeakMap();
// Match normalized map data independently of the local name and camera.
export function atlasKey(map) {
  const cached = mapKeys.get(map);
  if (cached?.src === map.src) return cached.key;
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < map.src.length; i++) {
    const code = map.src.charCodeAt(i);
    a = Math.imul(a ^ code, 16777619);
    b = Math.imul(b, 33) ^ code;
  }
  const key = (map.kind==='terrain'?'terrain-':'img-') + map.src.length + '-' + (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
  mapKeys.set(map, { src: map.src, key });
  return key;
}
export function capture(
  s,
  localLinks = false,
  base = null,
  scopes = null,
  sharePins = localLinks || s.cloud?.sharedPins
) {
  if (scopes && [...scopes].some(key=>key.startsWith('text/')))
    scopes=new Set([...scopes,'chapters']);
  if(scopes && [...scopes].some(key=>key.startsWith('story/')))
    scopes=new Set([...scopes,'story']);
  const full = !base || !scopes || scopes.has('all');
  const result = full ? {} : { ...base };
  if (full || scopes.has('title')) result.title = s.title;
  for (const kind of groups) {
    if (!full && !scopes.has(kind)) continue;
    const rows = kind === 'trash' ? s.trash.filter((t) => t.kind !== 'maps') : s[kind];
    const order = kind + '/@';
    if (!full) for (const id of base[order]) delete result[kind + '/' + id];
    result[order] = rows.map((r) => r.id);
    for (const row of rows) {
      const copy = clean(row, localLinks);
      if (kind === 'boards' && !localLinks) delete copy.view;
      result[kind + '/' + row.id] = copy;
    }
  }
  if (full || scopes.has('stats') || scopes.has('chapters')) {
    if (!full) for (const key of Object.keys(base)) if (key.startsWith('stats/')) delete result[key];
    for (const [date, entry] of Object.entries(s.stats)) result['stats/' + date] = clean(entry);
  }
  if (sharePins && (full || scopes.has('pins'))) {
    const atlases = new Set(s.maps.map(atlasKey));
    if (base)
      for (const [key, row] of Object.entries(base)) {
        if (!key.startsWith('pins/')) continue;
        if (atlases.has(row.atlas)) delete result[key];
        else result[key] = row;
      }
    for (const map of s.maps) {
      const atlas = atlasKey(map);
      for (const pin of map.pins) {
        const { id, x, y, name = '', body = '', links = [] } = pin;
        result['pins/' + id] = clean({ atlas, id, x, y, name, body, links }, localLinks);
      }
    }
  }
  return result;
}

// A source edit only touches its own text and the counters for that day.
// Other scopes, rebases and structural changes still use the full diff.
export function typingChanges(state,base,scopes,chapter) {
  const keys=new Set();
  for(const scope of scopes){
    if(!scope.startsWith('text/'))return null;
    const [,id,day]=scope.split('/');
    if(id!==chapter?.id || !base['chapters/'+id])return null;
    keys.add('chapters/'+id);keys.add('stats/'+day);
  }
  const changes=[];
  for(const key of keys){
    const before=base[key]??null;
    if(key.startsWith('chapters/')){
      if(before.text!==chapter.text)changes.push({key,before,after:{...before,text:chapter.text}});
    }else{
      const row=state.stats[key.slice(6)];
      if(row&&!equal(before,row))changes.push({key,before,after:{...row}});
    }
  }
  return changes;
}
// Existing events and holidays do not change the collection order. For inserts,
// deletions, mixed changes and conflict recovery we still capture the full group.
export function storyChanges(base,scopes,find){
  const result=[];
  for(const key of scopes){
    if(!key.startsWith('story/'))return null;
    const before=base[key],item=find(key.slice(6));
    if(!before||!item||item.id!==before.id)return null;
    const after=clean(item);
    if(!equal(before,after))result.push({key,before,after});
  }
  return result;
}
export function diff(base, next) {
  const ops = [];
  for (const key of new Set([...Object.keys(base), ...Object.keys(next)])) {
    const before = base[key] ?? null,
      after = next[key] ?? null;
    if (!equal(before, after)) ops.push({ key, before, after });
  }
  return ops;
}
// Rebase a local burst through successive server coordinates. Collapsing
// several distant edits into one span would falsely conflict in the gap.
function mergedText(base, host, client, key, batches) {
  let {from, to, insert}=textEdit(base,client);
  if (batches?.length>1 && key.startsWith('chapters/')) {
    let length=base.length, usable=true;
    for (const batch of batches) {
      const op=batch.find(edit=>edit.key===key);
      if (!op) continue;
      if (typeof op.insert!=='string') {usable=false;break;}
      const shift=op.insert.length-(op.to-op.from);
      length+=shift;
      if (op.from===op.to && !shift)continue;
      if (op.from===from && op.to===to && op.insert===insert) return host;
      if (to<=op.from)continue;
      if (op.to>from)return; // retain a genuinely overlapping edit in history
      from+=shift;
      to+=shift;
    }
    if (usable && length===host.length)
      return host.slice(0,from)+insert+host.slice(to);
    // Full record replacements do not carry enough coordinates.
    ({from,to}=textEdit(base,client));
  }
  const remote=textEdit(base,host);
  if (to<=remote.from)return host.slice(0,from)+insert+host.slice(to);
  if (remote.to<=from){
    const shift=host.length-base.length;
    return host.slice(0,from+shift)+insert+host.slice(to+shift);
  }
}
function mergeRows(before, remote, local, conflict) {
  if (![before, remote, local].every((rows) => Array.isArray(rows) && rows.every((row) => row?.id))) return;
  const oldRows = new Map(before.map((row) => [row.id, row]));
  const rows = new Map(remote.map((row) => [row.id, row]));
  for (const row of local) {
    const old = oldRows.get(row.id);
    oldRows.delete(row.id);
    if (equal(row, old)) continue;
    const changed = rows.get(row.id);
    if (!old || !changed) {
      if(old||changed&&!equal(changed,row))conflict();
      rows.set(row.id, row);
      continue;
    }
    const result = { ...changed };
    for (const key of new Set([...Object.keys(row), ...Object.keys(old)])) {
      if (equal(old[key], row[key])) continue;
      if(!equal(changed[key],old[key])&&!equal(changed[key],row[key]))conflict();
      if (Object.hasOwn(row, key)) result[key] = row[key];
      else delete result[key];
    }
    rows.set(row.id, result);
  }
  for(const [id,old] of oldRows){
    if(rows.has(id)&&!equal(rows.get(id),old))conflict();
    rows.delete(id);
  }
  return [...rows.values()];
}
// If an item survived a concurrent deletion, restoration must not discard
// the archived copy. Re-key only collisions and preserve links inside a branch.
export function restoreItems(state,entry,uid){
  const {kind,items}=entry;
  const used=new Set([...groups,'maps'].flatMap(k=>(state[k]||[]).map(x=>x.id)));
  const remap=new Map();
  for(const item of items)if(used.has(item.id))remap.set(item.id,uid());
  const rows=items.map(item=>({...item,id:remap.get(item.id)??item.id}));
  const valid=new Set([...state[kind],...rows].map(x=>x.id));
  for(const row of rows){
    if(kind==='chapters'&&row.parentId){
      row.parentId=remap.get(row.parentId)??row.parentId;
      if(!valid.has(row.parentId))row.parentId=null;
    }
    if(kind==='story'&&remap.has(row.timeline))row.timeline=remap.get(row.timeline);
    if(remap.size&&row.links)row.links=row.links.map(link=>
      link.kind===kind&&remap.has(link.id)?{...link,id:remap.get(link.id)}:link);
  }
  for(const row of rows)state[kind].push(row);
  return remap.size>0;
}
export function apply(base, ops, batches) {
  const result = { ...base },
    conflicts = [];
  for (const { key, before, after } of ops) {
    const current = result[key] ?? null;
    if (key.startsWith('stats/') && current && after) {
      const row = {};
      for (const field of ['added', 'removed', 'seconds']) {
        row[field] = Math.max(0, current[field] + after[field] - (before?.[field] || 0));
      }
      result[key] = row;
      continue;
    }
    if (equal(current, after)) continue;
    let value = after;
    if (!equal(current, before)) {
      if (key.endsWith('/@') && Array.isArray(after) && Array.isArray(current)) {
        value = [...new Set([...after, ...current])];
      } else if (before && after && current && typeof after === 'object' && !Array.isArray(after)) {
        value = { ...current };
        for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
          if (equal(before[field], after[field])) continue;
          let v = after[field];
          if (!equal(current[field], before[field]) && !equal(current[field], v)) {
            let nested=false;
            const joined =
              field === 'text' && [before[field], current[field], v].every((x) => typeof x === 'string')
                ? mergedText(before[field], current[field], v, key, batches)
                : mergeRows(before[field], current[field], v,()=>{nested=true;});
            if(nested)conflicts.push({key,field});
            if (joined !== undefined) v = joined;
            else {
              conflicts.push({ key, field });
            }
          }
          if (v === undefined) delete value[field];
          else value[field] = v;
        }
      } else if(before && (current===null || after===null) &&
          /^(chapters|people|queue|story|boards|pins)\//.test(key) && !key.endsWith('/@')){
        // A delete only covers the revision the deleting writer saw. Keep
        // the edited record live and the deleting writer's snapshot in trash.
        value=current??after;
        conflicts.push({key,field:'deletion'});
      } else {
        conflicts.push({ key });
      }
    }
    if (key.startsWith('boards/') && value?.nodes && value?.edges) {
      const ids = new Set(value.nodes.map((n) => n.id));
      value = { ...value, edges: value.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) };
    }
    if (value === null) delete result[key];
    else result[key] = value;
  }
  for (const kind of groups) {
    const prefix = kind + '/',
      orderKey = prefix + '@';
    const ids = Object.keys(result)
      .filter((k) => k.startsWith(prefix) && k !== orderKey)
      .map((k) => k.slice(prefix.length));
    const present = new Set(ids);
    result[orderKey] = [...new Set([...(result[orderKey] || []).filter((id) => present.has(id)), ...ids])];
  }
  // A concurrent deletion of an outline parent must not hide a surviving chapter.
  if (ops.some((op) => op.key.startsWith('chapters/'))) {
    const visited = new Set();
    for (const id of result['chapters/@']) {
      let cursor = id;
      const chain = new Set();
      while (cursor && !visited.has(cursor)) {
        const key = 'chapters/' + cursor,
          row = result[key];
        if (!row) break;
        chain.add(cursor);
        if (row.parentId && (!result['chapters/' + row.parentId] || chain.has(row.parentId))) {
          result[key] = { ...row, parentId: null };
          conflicts.push({ key, field: 'parentId' });
          break;
        }
        cursor = row.parentId;
      }
      for (const part of chain) visited.add(part);
    }
  }
  return { result, conflicts };
}
function keepMapLinks(incoming, previous) {
  if (Array.isArray(incoming)) {
    const byId = new Map(
      (Array.isArray(previous) ? previous : []).filter((v) => v?.id).map((v) => [v.id, v])
    );
    return incoming.map((v) => keepMapLinks(v, byId.get(v?.id)));
  }
  if (!incoming || typeof incoming !== 'object') return incoming;
  const out = { ...incoming };
  for (const key of Object.keys(out))
    if (typeof out[key] === 'object') out[key] = keepMapLinks(out[key], previous?.[key]);
  const links = previous?.links?.filter((l) => l.kind === 'maps') || [];
  if (links.length) out.links = [...(out.links || []).filter((l) => l.kind !== 'maps'), ...links];
  return out;
}
export function pinsFor(map, flat, preserve = true) {
  const key = atlasKey(map),
    old = new Map(map.pins.map((pin) => [pin.id, pin]));
  const pins = [];
  for (const [id, value] of Object.entries(flat)) {
    if (!id.startsWith('pins/') || value.atlas !== key) continue;
    const { atlas, ...pin } = value;
    pins.push(preserve ? keepMapLinks(pin, old.get(pin.id)) : structuredClone(pin));
  }
  return pins;
}
export function materialize(flat, local, preserve = true, changed = null) {
  const next = { ...local, title: flat.title, stats: {} };
  if (typeof next.title !== 'string') throw Error('作品无效');
  for (const kind of groups) {
    if (changed && !changed.has(kind)) continue;
    const previous = new Map(local[kind].map((r) => [r.id, r]));
    next[kind] = flat[kind + '/@'].map((id) => {
      const row = flat[kind + '/' + id];
      if (!row) throw Error('目录无效');
      const item = preserve ? keepMapLinks(row, previous.get(id)) : structuredClone(row);
      if (kind === 'boards' && !item.view) item.view = previous.get(id)?.view || { x: 70, y: 80, k: 1 };
      return item;
    });
  }
  if (!changed || changed.has('pins')) {
    next.maps = local.maps.map((map) => ({ ...map, pins: pinsFor(map, flat, preserve) }));
  }
  if (!changed || changed.has('trash')) next.trash.push(...local.trash.filter((t) => t.kind === 'maps'));
  for (const [key, v] of Object.entries(flat))
    if (key.startsWith('stats/')) next.stats[key.slice(6)] = structuredClone(v);
  // Incremental remote frames were validated against the previous database before installation.
  return changed ? next : Store.validate(next);
}
