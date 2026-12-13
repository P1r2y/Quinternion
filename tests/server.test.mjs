import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { replay } from '../server/wire.mjs';

const fixture = () => ({
  title: '', 'chapters/@': ['c'], 'chapters/c': { id: 'c', title: '', text: '' },
  'people/@': [], 'queue/@': [], 'story/@': [], 'boards/@': [], 'trash/@': [], 'versions/@': [],
});
const secret = () => randomBytes(32).toString('hex');

// Every scenario owns its listener, database and credentials. A restart keeps only the data.
async function service(t, activeBooks = 8) {
  const archive = fileURLToPath(new URL('../clear_/test/', import.meta.url));
  mkdirSync(archive, { recursive: true });
  const directory = mkdtempSync(join(archive, 'sync-'));
  const adminCode = secret(), defaultCode = secret();
  let base, child, closed;
  async function stop() {
    if (!child) return;
    const timer = setTimeout(() => child.kill(), 5000);
    try {
      if (child.connected) child.send({ type: 'stop' });
      const [code] = await closed;
      assert.equal(code, 0, 'sync server exited cleanly');
    } finally {
      clearTimeout(timer);
      child = null;
    }
  }
  async function start() {
    child = fork(new URL('../server/server.mjs', import.meta.url), [], {
      cwd: directory, execArgv: [], windowsHide: true, stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      env: {
        ...process.env,
        QUINTERNION_BIND: '127.0.0.1', QUINTERNION_PORT: '0', QUINTERNION_DATA: directory,
        QUINTERNION_CONTAINER: '0', QUINTERNION_ACTIVE_BOOKS: String(activeBooks),
        QUINTERNION_MAX_MEMBERS: '8', QUINTERNION_TOKEN: defaultCode, QUINTERNION_ADMIN_TOKEN: adminCode,
      },
    });
    closed = once(child, 'exit');
    const [message] = await Promise.race([
      once(child, 'message', { signal: AbortSignal.timeout(10000) }), closed,
    ]);
    assert.equal(message?.type, 'ready');
    base = 'http://127.0.0.1:' + message.port;
  }
  async function post(path, token, body, expected = 200) {
    const response = await fetch(base + path, {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    const payload = await response.json();
    assert.equal(response.status, expected, path + ' ' + (body.action || ''));
    return payload;
  }
  t.after(stop);
  await start();
  const admin = (action, fields = {}, status) => post('/admin/api', adminCode, { action, ...fields }, status);
  const client = (path, code) => (method, body = {}, status) => post(path + '/v1/' + method, code, body, status);
  async function book(team = 'default', book = 'main') {
    const { path } = await admin('status', { team, book });
    const { code } = await admin('code', { team, book });
    return { path, code, api: client(path, code) };
  }
  return { admin, book, client, directory, post, restart: async () => { await stop(); await start(); } };
}

test('teams and books keep independent addresses, codes and data', async t => {
  const { admin, book, client, post } = await service(t);
  const root = await book();
  assert.equal(root.path, '');
  await post('/admin/api', root.code, { action: 'status' }, 401);
  assert.equal((await root.api('info')).project, null);
  const { project } = await root.api('init', { book: fixture() });
  await root.api('init', { book: fixture() }, 409);
  assert.deepEqual((await client('/default', root.code)('info')).project, project);

  await admin('create', { name: 'north' });
  await admin('create', { name: 'south' });
  await admin('create', { name: 'north' }, 409);
  await admin('addBook', { team: 'north', name: 'novel' });
  const north = await book('north'), south = await book('south'), other = await book('north', 'novel');
  assert.deepEqual([north.path, south.path, other.path], ['/north', '/south', '/north/novel']);
  await client(north.path, root.code)('info', {}, 401);
  await client(south.path, north.code)('info', {}, 401);
  await client(other.path, north.code)('info', {}, 401);
  await north.api('init', { book: { ...fixture(), title: 'North' } });
  assert.equal((await south.api('info')).project, null);
  assert.equal((await other.api('info')).project, null);
  await other.api('init', { book: { ...fixture(), title: 'Novel' } });
  assert.equal((await client('/north/main', north.code)('info')).title, 'North');
  await admin('pauseBook', { team: 'north', book: 'novel' });
  await other.api('info', {}, 423);
  assert.equal((await north.api('info')).title, 'North');
  await admin('resumeBook', { team: 'north', book: 'novel' });
  assert.equal((await other.api('info')).title, 'Novel');
});

test('two writers can retry, catch up and continue without a duplicate edit', async t => {
  const { book, restart } = await service(t);
  const { api } = await book();
  const initial = fixture();
  const { project } = await api('init', { book: initial });
  const a = randomUUID(), b = randomUUID();
  const edit = { ...project, device: a, request: randomUUID(), delta: true, changes: [['c', 'c', 0, 0, 'A📕']] };
  const first = await api('sync', edit);
  assert.equal(first.accepted, true);
  assert.equal(first.revision, project.revision + 1);
  const pending = { ...project, device: b, request: randomUUID(), delta: true, changes: [['c', 'c', 0, 0, 'B']] };
  const stale = await api('sync', pending);
  assert.equal(stale.accepted, false);
  assert.equal(replay(initial, stale.batches)['chapters/c'].text, 'A📕');
  const next = await api('sync', { ...pending, revision: first.revision, changes: [['c', 'c', 3, 3, 'B']] });
  assert.equal(next.accepted, true);
  await restart();
  const retried = await api('sync', edit);
  assert.equal(retried.accepted, true);
  assert.equal(retried.revision, next.revision);
  const snapshot = await api('sync', { id: project.id, revision: 0, device: b, changes: [] });
  assert.equal(snapshot.book['chapters/c'].text, 'A📕B');
});

test('presence and temporary device pauses apply only to the selected book', async t => {
  const { admin, book } = await service(t);
  await admin('addBook', { name: 'notes' });
  const main = await book(), notes = await book('default', 'notes');
  const a = randomUUID(), b = randomUUID();
  const { project } = await main.api('init', { book: fixture() });
  const { project: second } = await notes.api('init', { book: fixture() });
  const profile = { name: 'Reader', avatar: '' };
  await main.api('presence', { id: project.id, device: a, profile, latency: 15 });
  await notes.api('presence', { id: second.id, device: a, profile: { ...profile, name: 'Editor' } });
  const watch = { device: b, awareness: {}, compact: true };
  const roster = await main.api('watch', { ...project, ...watch });
  assert.deepEqual(roster.roster.members.map(x => x.name), ['Reader']);
  const status = await admin('status');
  assert.equal(status.devices[0].latency, 15);
  assert.equal(status.devices[0].id, a);
  await admin('pause', { id: a });
  await main.api('sync', { ...project, device: a, changes: [] }, 423);
  const other = await notes.api('watch', { ...second, ...watch });
  assert.deepEqual(other.roster.members.map(x => x.name), ['Editor']);
  assert.equal((await admin('status')).devices[0].paused, true);
  await admin('resume', { id: a });
  await main.api('presence', { id: project.id, device: a, profile });
  await main.api('presence', { id: project.id, device: a, leave: true });
  assert.equal((await admin('status')).devices.length, 0);
});

test('a team pause survives restart and a book backup preserves the earlier revision', async t => {
  const { admin, book, restart, directory } = await service(t);
  const team = 'north', fields = { team, book: 'new-book' };
  await admin('create', { name: team });
  await admin('addBook', { team, name: fields.book });
  const main = await book(team), other = await book(team, fields.book), root = await book();
  const { project } = await other.api('init', { book: { ...fixture(), title: 'Before' } });
  const { filename } = await admin('backup', fields);
  await other.api('sync', { ...project, device: randomUUID(), request: randomUUID(), changes: [{ key: 'title', value: 'After' }] });
  await admin('pauseTeam', { team });
  await restart();
  await main.api('info', {}, 423);
  await other.api('info', {}, 423);
  assert.equal((await root.api('info')).project, null);
  await admin('resumeTeam', { team });
  assert.equal((await other.api('info')).title, 'After');

  const file = join(directory, 'teams', team, fields.book, 'backups', filename);
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(JSON.parse(copy.prepare("SELECT value FROM records WHERE key='title'").get().value), 'Before');
  } finally { copy.close(); }
});

test('cache pressure releases idle books and preserves active sessions', async t => {
  const { admin, book } = await service(t, 1);
  await admin('create', { name: 'other' });
  const first = await book(), second = await book('other');
  const { project } = await first.api('init', { book: { ...fixture(), title: 'Retained' } });
  const device = randomUUID();
  await first.api('presence', { id: project.id, device, profile: { name: 'Reader', avatar: '' } });
  await second.api('info', {}, 429);
  await first.api('presence', { id: project.id, device, leave: true });
  assert.equal((await second.api('info')).project, null);
  assert.equal((await first.api('info')).title, 'Retained');
});
