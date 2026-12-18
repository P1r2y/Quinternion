import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { capture, pinsFor, apply } from '../Shared/team-model.js';
import { textEdit } from '../Shared/client-changes.js';
import { validate } from '../server/validate.mjs';
import { checkBook } from '../server/wire.mjs';
import { expression } from '../Shared/widgets.js';

function fresh() {
  const window = { validateWork: validate };
  const source = readFileSync(new URL('../Shared/store.js', import.meta.url), 'utf8');
  runInNewContext(source, { window, N: { uid: randomUUID } });
  return structuredClone(window.Store.fresh());
}

test('a new workspace has no manuscript content or maps', () => {
  const book = validate(fresh());
  assert.equal(book.title, '');
  assert.equal(book.chapters.length, 1);
  assert.equal(book.chapters[0].text, '');
  assert.equal(book.chapters[0].title, '');
  assert.equal(book.boards[0].nodes.length, 0);
  for (const key of ['people', 'story', 'queue', 'maps', 'versions', 'trash']) {
    assert.deepEqual(book[key], []);
  }
  assert.equal(book.cloud, undefined);
  checkBook(capture(book));
});

test('pins follow image content and the original image stays local', () => {
  const book = fresh();
  const pin = { id: 'p', x: 5, y: 10, name: 'A', body: '', links: [] };
  const src = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
  const map = { id: 'm', kind: 'image', name: 'Map', src, pins: [pin] };
  book.maps.push(map);
  const shared = checkBook(capture(validate(book), false, null, null, true));
  assert.ok(!JSON.stringify(shared).includes(src));
  assert.deepEqual(pinsFor({ ...map, name: 'Other', pins: [] }, shared), [pin]);
  assert.deepEqual(pinsFor({ ...map, src: src + 'AA', pins: [] }, shared), []);
});

test('an unsupported map cannot enter an imported backup', () => {
  const book = fresh();
  book.maps.push({ id: 'm', kind: 'unknown', pins: [] });
  assert.throws(() => validate(book));
});

test('independent edits survive a multi-revision catch-up', () => {
  const key = 'chapters/c';
  const row = text => ({ id: 'c', text });
  const base = { [key]: row('AstoneZ') };
  const ops = [{ key, before: row('stone'), after: row('st-one') }];
  const batches = [[{ key, from: 0, to: 0, insert: 'A' }], [{ key, from: 6, to: 6, insert: 'Z' }]];
  const { result, conflicts } = apply(base, ops, batches);
  assert.deepEqual(conflicts, []);
  assert.equal(result[key].text, 'Ast-oneZ');
  assert.equal(base[key].text, 'AstoneZ');
});

test('an overlapping replacement is reported as a conflict', () => {
  const key = 'chapters/c';
  const row = text => ({ id: 'c', text });
  const ops = [{ key, before: row('abc'), after: row('axc') }];
  const { conflicts } = apply({ [key]: row('ayc') }, ops);
  assert.deepEqual(conflicts, [{ key, field: 'text' }]);
});

test('text patches never split a surrogate pair', () => {
  const edit = textEdit('a📕b', 'a📘b');
  assert.deepEqual(edit, { from: 1, to: 3, insert: '📘' });
});

test('widget expressions resolve named inputs and reject unknown functions', () => {
  const values = new Map([['hours', 3]]);
  assert.equal(expression('hours*5')(values), 15);
  assert.equal(expression('if(hours>2,hours^2,0)')(values), 9);
  assert.throws(() => expression('unknown(1)'));
});
