export function validate(s, previous, validateTerrain) {
  if (!s || s.version !== 1 || typeof s.id !== 'string') throw Error('备份格式无效');
  for (const k of ['chapters', 'people', 'queue', 'story', 'boards', 'maps', 'trash', 'versions'])
    if (!Array.isArray(s[k])) throw Error('备份不完整');
  if (!s.stats || typeof s.stats !== 'object' || Array.isArray(s.stats)) throw Error('记录无效');
  const kinds = ['chapters', 'people', 'queue', 'story', 'boards', 'maps'];
  const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
  const validLinks = (x) =>
    x === undefined || (Array.isArray(x) && x.every((l) => l && kinds.includes(l.kind) && validId(l.id)));
  const ids = new Set();
  for (const k of kinds)
    for (const x of s[k]) {
      if (!x || !validId(x.id) || ids.has(x.id)) throw Error('编号无效');
      ids.add(x.id);
      for (const f of ['title', 'name', 'text', 'summary', 'body', 'date'])
        if (x[f] !== undefined && typeof x[f] !== 'string') throw Error('文字无效');
      if (!validLinks(x.links)) throw Error('关联无效');
      if (
        x.fields !== undefined &&
        (!Array.isArray(x.fields) ||
          x.fields.some((f) => !f || typeof f.key !== 'string' || typeof f.value !== 'string'))
      )
        throw Error('字段无效');
    }
  const parents = new Map(s.chapters.map((c) => [c.id, c.parentId]));
  const verified = new Set();
  for (const chapter of s.chapters) {
    if (verified.has(chapter.id)) continue;
    const path = new Set();
    let id = chapter.id;
    while (id && !verified.has(id)) {
      if (path.has(id)) throw Error('目录循环');
      if (!parents.has(id)) throw Error('目录缺失');
      path.add(id);
      id = parents.get(id);
    }
    for (const key of path) verified.add(key);
  }
  for (const b of s.boards) {
    if (previous?.['boards/' + b.id] === b) continue;
    if (!Array.isArray(b.nodes) || !Array.isArray(b.edges)) throw Error('画布无效');
    if (b.view && (![b.view.x, b.view.y, b.view.k].every(Number.isFinite) || b.view.k <= 0))
      throw Error('视图无效');
    const ns = new Set();
    for (const n of b.nodes) {
      if (
        !validId(n.id) ||
        ns.has(n.id) ||
        !['rect', 'circle', 'diamond', 'text'].includes(n.shape) ||
        ![n.x, n.y, n.w, n.h].every(Number.isFinite) ||
        n.w < 20 ||
        n.h < 20 ||
        typeof n.text !== 'string' ||
        (n.color && !/^#[\da-fA-F]{6}$/.test(n.color))
      )
        throw Error('图形无效');
      ns.add(n.id);
    }
    const es = new Set();
    for (const e of b.edges) {
      if (
        !validId(e.id) ||
        es.has(e.id) ||
        !ns.has(e.from) ||
        !ns.has(e.to) ||
        e.from === e.to ||
        typeof e.text !== 'string' ||
        (e.bend !== undefined && (!Number.isFinite(e.bend) || Math.abs(e.bend) > 1000)) ||
        ['fromPort', 'toPort'].some(
          (key) => e[key] !== undefined && (!Number.isInteger(e[key]) || e[key] < 0 || e[key] > 3)
        )
      )
        throw Error('连线无效');
      es.add(e.id);
    }
  }
  for (const m of s.maps) {
    if (!Array.isArray(m.pins)) throw Error('地图无效');
    if (m.kind === 'terrain' && validateTerrain) validateTerrain(m.src,m.appearance);
    else if (m.kind !== 'image') throw Error('地图无效');
    else if (typeof m.src !== 'string' || !/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,/.test(m.src))
      throw Error('图片无效');
    for (const p of m.pins)
      if (!validId(p.id) || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !validLinks(p.links))
        throw Error('坐标无效');
  }
  for (const p of s.people)
    if (p.image && !/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,/.test(p.image))
      throw Error('图片无效');
  for (const v of Object.values(s.stats))
    if (!v || !['added', 'removed', 'seconds'].every((k) => Number.isFinite(v[k]) && v[k] >= 0))
      throw Error('统计无效');
  // These collections are also keyed by id in both client databases.
  for(const items of [s.trash,s.versions]){
    const seen=new Set();
    for(const item of items){
      if(!validId(item?.id)||seen.has(item.id))throw Error('编号无效');
      seen.add(item.id);
    }
  }
  for (const t of s.trash) {
    if (previous?.['trash/' + t.id] === t) continue;
    if (!validId(t.id) || !kinds.includes(t.kind) || !Array.isArray(t.items)) throw Error('回收无效');
    const probe = {
      ...s,
      trash: [],
      versions: [],
      chapters: [],
      people: [],
      queue: [],
      story: [],
      boards: [],
      maps: [],
    };
    probe[t.kind] = t.items.map((i) => ({ ...i, ...(t.kind === 'chapters' ? { parentId: null } : {}) }));
    validate(probe, undefined, validateTerrain);
  }
  for (const v of s.versions)
    if (
      !validId(v.id) ||
      !validId(v.chapterId) ||
      typeof v.text !== 'string' ||
      typeof v.title !== 'string' ||
      !Number.isFinite(v.at)
    )
      throw Error('版本无效');
  return s;
}
