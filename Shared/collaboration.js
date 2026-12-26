import { apply, capture, diff, equal, materialize, restoreItems, storyChanges, typingChanges } from './team-model.js';
import { checkBook, checkedPatch, expandText, patch, replay } from '../server/wire.mjs';
import { encodeChanges } from './client-changes.js';

import { addresses, guestLink, hostLink } from './lan.js';

const invoke = (command, args) => window.__TAURI__.core.invoke(command, args).catch(e=>{throw Error(Locale.message(e))});
const localOnly = new Set(['cloud', 'team', 'maps', 'prefs']);
const active = (r) => room === r && !r.stopped;
let room = null;
let link = null;
window.addEventListener('pagehide',()=>{link?.close().catch(()=>{});});
let connecting = false;
let promptId = 0;

async function request(auth, action, input = {}, compress = false) {
  if (auth?.lan) {
    if (!link) throw Error('请重新输入邀请');
    if (action==='images') throw Error('局域网不提供图床');
    return link.request(action,input);
  }
  const raw = await invoke('cloud_request', { auth, action, body: JSON.stringify(input), compress });
  const value = JSON.parse(raw);
  if (!value || typeof value !== 'object') throw Error('服务器响应无效');
  return value;
}
function connectionStamp(data) {
  if (!data?.id || !Number.isSafeInteger(data.revision) || data.revision < 1) throw Error('版本无效');
}
function writeCloud(value) {
  const previous=App.state.cloud?.id;
  App.state.cloud = value;
  if(previous!==value?.id)window.Shelf?.refresh();
  App.changed('cloud');
}
function install(flat, preserve = true, current = null, updates = null) {
  const keys = diff(current || capture(App.state, !preserve), flat);
  if (!keys.length) return;
  const kinds = new Set(keys.map((op) => op.key.split('/')[0]));
  const next = materialize(flat, App.state, preserve, current ? kinds : null);
  const r = room;
  if (r) r.installing = true;
  try {
    App.applyShared(next, kinds, updates);
    if (Presence.active) Presence.renderMembers();
  } finally {
    if (r) r.installing = false;
  }
}
function progress(r, status, detail = '') {
  if (!active(r)) return;
  r.status = status;
  r.detail = detail;
  renderStatus();
}
// A connection can be online while a locally saved revision still awaits
// its receipt. Delay the small badge to avoid flashing on short exchanges.
function pending(r, value) {
  if (!active(r)) return;
  r.pending = value;
  if (!value) {
    clearTimeout(r.badgeTimer);
    r.badgeTimer = 0;
    if (r.showPending) {
      r.showPending = false;
      renderStatus();
    }
  } else if (r.status === '离线') {
    r.showPending = true;
    renderStatus();
  } else if (!r.showPending && !r.badgeTimer) {
    r.badgeTimer = setTimeout(() => {
      r.badgeTimer = 0;
      if (active(r) && r.pending) {
        r.showPending = true;
        renderStatus();
      }
    }, 650);
  }
}
function renderStatus() {
  const button = document.getElementById('cloud-toggle');
  const status = room?.status || '协作';
  const lan = room && App.state.cloud?.auth?.lan;
  button.querySelector('span').textContent = lan && status==='在线' ? '局域网' : status;
  button.dataset.state = status;
  const waiting = !!room?.showPending;
  const badge = document.getElementById('pending-status');
  badge.hidden = !waiting;
  button.classList.toggle('has-pending', waiting);
  const hint = waiting ? '本机有改动待同步' : '';
  button.title = [room?.detail, hint].filter(Boolean).join(' · ') || (lan ? '局域网' : '协作');
  button.setAttribute('aria-label', [lan?'局域网':'',status,hint].filter(Boolean).join(' · '));
  const local = document.getElementById('local-status');
  if (local) local.hidden = !!room;
  const output = document.querySelector('#cloud-session output');
  if (output && room) {
    document.getElementById('cloud-members').dataset.online = String(status === '在线');
    Presence.renderStatus();
    output.textContent = [room.detail || status, room.pending ? '本机有改动待同步' : '']
      .filter(Boolean)
      .join(' · ');
    document.getElementById('cloud-revision').textContent = 'v' + App.state.cloud.revision;
  }
}

function ensurePresence(c, reply) {
  if (Presence.active || !(reply.presence || reply.roster)) return;
  const { auth, id, device } = c;
  // Keep registration independent of book compression and upload retries.
  Presence.start({ device }, (data) => request(auth, 'presence', { id, device, ...data }));
}
function rebase(server, known, working, batches) {
  const localChanges = diff(known, working);
  if (!localChanges.length) return server;
  const { result, conflicts } = apply(server, localChanges, batches);
  if(conflicts.some(c=>c.key==='title'))App.toast('作品标题同时被修改，云端原题为'+' '+server.title.slice(0,120));
  if(conflicts.some(c=>c.field==='deletion'))App.toast('删除时有协作者修改，已保留最新内容');
  // Chapter history only stores body text. Preserve the other writer's full
  // record once per overwritten object, including outlines and custom fields.
  const copies=new Set();
  for(const {key,field} of conflicts){
    if(!server[key]||!working[key]||!field||field==='deletion'||field==='parentId')continue;
    if(key.startsWith('chapters/')&&field==='text')continue;
    if(/^(chapters|people|queue|story|boards)\//.test(key))copies.add(key);
  }
  if(copies.size){
    const order=result['trash/@']=[...result['trash/@']];
    for(const key of copies){
      const id=N.uid();
      result['trash/'+id]={id,kind:key.split('/')[0],items:[server[key]],at:Date.now(),conflict:true};
      order.push(id);
    }
    App.toast('协作冲突的副本已保留在回收站');
  }
  // Keep both texts when overlapping replacements cannot be combined reliably.
  for (const { key, field } of conflicts) {
    if (!key.startsWith('chapters/') || field !== 'text' || !server[key] || !working[key]) continue;
    const local = working[key];
    const version = {
      id: N.uid(),
      chapterId: local.id,
      title: local.title || '',
      text: local.text,
      at: Date.now(),
    };
    result['versions/' + version.id] = version;
    result['versions/@'] = [...result['versions/@'], version.id];
    result[key] = { ...result[key], text: server[key].text };
    App.toast('重叠段落已保留在历史');
  }
  return result;
}

function incomingBook(c, reply) {
  connectionStamp(reply);
  if (reply.id !== c.id || reply.revision < c.revision) throw Error('云端版本不匹配');
  if (reply.book) return checkBook(reply.book);
  if (reply.batches) {
    if (reply.batches.length !== reply.revision - c.revision) throw Error('版本不连续');
    if (!reply.batches.length) return c.base;
    if (reply.batches.length === 1) {
      if(reply.delta)reply.batches[0]=expandText(c.base,reply.batches[0]);
      return checkedPatch(c.base,reply.batches[0]);
    }
    return replay(c.base,reply.batches);
  }
  if (reply.accepted && c.flight && reply.revision === c.revision + 1)
    return patch(c.base, c.flight.changes);
  throw Error('服务器响应不完整');
}

function edited(scope) {
  if (room && !room.installing && !localOnly.has(scope)) {
    room.dirty.add(scope);
    if (!room.pending) pending(room, true);
  }
}
// Replay the exact edits when the editor and server have the same base.
// A local rebase or a snapshot uses a single diff of the final text instead.
function chapterUpdates(reply, known, current, next, working) {
  const chapter = Writer.chapter;
  if (!chapter || !reply.batches || reply.batches.length>64 || reply.accepted) return null;
  const key = 'chapters/' + chapter.id;
  if (current[key]?.text !== known[key]?.text || working[key]?.text !== next[key]?.text) return null;
  const updates = [];
  for (const [index, batch] of reply.batches.entries()) {
    const op = batch.find((item) => item.key === key);
    if (!op) continue;
    if (typeof op.insert !== 'string') return null;
    if (op.from === op.to && !op.insert) continue;
    updates.push({
      change: { from: op.from, to: op.to, insert: op.insert },
      revision: reply.revision - reply.batches.length + index + 1,
    });
  }
  return updates;
}
async function exchange(r) {
  // Never send a candidate string as a finished chapter edit.
  while (active(r) && Writer.composing && !r.closing) await new Promise((done) => setTimeout(done, 30));
  await App.flush();
  if (!active(r)) return;
  let c = App.state.cloud;
  // The long poll may already contain the change. Only use it for exactly
  // the acknowledged baseline and never as an acknowledgement of our write.
  const retrying = !!c.flight;
  const notice = r.notice;
  r.notice = null;
  const pushed = !c.flight && notice?.revision === c.revision + 1 && notice.id === c.id;
  if (!c.flight && !pushed && r.dirty.size) {
    const edits = typingChanges(App.state,c.base,r.dirty,Writer.chapter)
      ?? storyChanges(c.base,r.dirty,StoryCalendar.find);
    const current = edits ? null : capture(App.state, false, c.base, r.dirty);
    const changes = encodeChanges(edits || diff(c.base, current), r.compact, current);
    r.dirty.clear();
    pending(r, changes.length > 0);
    if (changes.length) {
      r.flightAuthor=Presence.authorForFlight(changes);
      c = { ...c, flight: { request: crypto.randomUUID(), changes } };
      writeCloud(c);
      await App.flush();
    }
  }
  if (!active(r) || (!c.flight && !r.pull && !pushed)) return;
  r.pull = false;
  if (!pushed) progress(r, '同步');
  let flight=c.flight;
  if(flight && r.delta) {
    const changes=flight.changes.map(op=>{
      if(op.key.startsWith('stats/') && op.value && Object.keys(op.value).length===3 &&
          ['added','removed','seconds'].every(k=>Number.isFinite(op.value[k])))
        return ['s',op.key.slice(6),op.value.added,op.value.removed,op.value.seconds];
      if(!op.fields || typeof op.insert!=='string')return op;
      const prior=c.base[op.key];
      if(!prior)return op;
      const {text,...fields}=prior;
      if(!equal(fields,op.fields))return op;
      return ['c',op.key.slice(9),op.from,op.to,op.insert];
    });
    flight={request:flight.request,changes,delta:true};
  }
  if(flight)r.lastWrite=performance.now();
  const reply = pushed
    ? notice
    : await request(
        c.auth,
        'sync',
        {
          id: c.id,
          revision: c.revision,
          device: c.device,
          changes: [],
          compact: true,
          sharedPins: true,
          ...flight,
        },
        r.compact
      );
  if (!active(r)) return;
  r.compact = reply.compact === true;
  r.delta = reply.delta === true;
  if (!r.closing) ensurePresence(c, reply);
  const next = incomingBook(c, reply);
  if (reply.accepted && c.flight && !retrying && reply.revision === c.revision + 1)
    Presence.acknowledge(reply.revision, c.flight.changes,r.flightAuthor??null);
  if (c.flight && !reply.accepted && reply.revision === c.revision) throw Error('更新尚未保存');
  if (reply.revision !== c.revision || c.flight) {
    if (!reply.accepted || reply.batches || reply.book) {
      // Keep IME composition and pointer capture intact until the gesture ends.
      while (active(r) && App.busy && !r.closing) await new Promise((done) => setTimeout(done, 30));
      if (!active(r)) return;
      const known = reply.accepted && c.flight ? patch(c.base, c.flight.changes) : c.base;
      if (c.flight && !reply.accepted) {
        for (const edit of c.flight.changes) r.dirty.add(edit.key.split('/')[0]);
      }
      const current = r.dirty.size ? capture(App.state, false, known, r.dirty) : known;
      const working = current === known ? next : rebase(next, known, current, reply.accepted ? null : reply.batches);
      if (working !== next) checkBook(working, next);
      install(working, true, current, chapterUpdates(reply, known, current, next, working));
      for (const op of diff(next, working)) r.dirty.add(op.key.split('/')[0]);
      if (r.dirty.size) r.again = true;
    }
    writeCloud({ ...c, base: next, revision: reply.revision, flight: null });
    await App.flush();
  }
  if (retrying && r.dirty.size) r.again = true;
  if (reply.sharedPins && !App.state.cloud.sharedPins) {
    writeCloud({ ...App.state.cloud, sharedPins: true });
    r.dirty.add('pins');
    r.again = true;
  }
  r.failures = 0;
  window.Shelf?.retryChecks();
  pending(r, !!App.state.cloud.flight || r.dirty.size > 0);
  progress(r, '在线');
}
function offline(r, error) {
  if (!active(r)) return;
  const message = String(error?.message || error);
  Presence.stop();
  progress(r, '离线', message);
  pending(r, !!App.state.cloud.flight || r.dirty.size > 0);
  clearTimeout(r.retry);
  r.pull = true;
  r.failures = Math.min(5, r.failures + 1);
  r.retry = setTimeout(() => run(r), Math.min(30000, 1000 * 2 ** (r.failures - 1)));
}
async function watch(r) {
  if (!active(r) || r.watching || r.status !== '在线' || r.closing) return;
  const c = App.state.cloud;
  r.watching = true;
  try {
    const reply = await request(c.auth, 'watch', {
      id: c.id,
      revision: c.revision,
      device: c.device,
      compact: true,
      delta:true,
      sharedPins: true,
      awareness: Presence.awareness,
      pictureVersion:r.pictureVersion??0,
    });
    if (!active(r) || r.closing || r.status === '离线') return;
    ensurePresence(c, reply);
    Presence.receive(reply.roster);
    if(Number.isSafeInteger(reply.pictureVersion)&&r.pictureVersion!==reply.pictureVersion) {
      r.pictureVersion=reply.pictureVersion;
      window.Shelf?.refresh(reply.pictureVersion,reply.imageChecks===true);
    }else window.Shelf?.retryChecks();
    if (!Number.isSafeInteger(reply.revision)) throw Error('服务器响应无效');
    if (reply.revision > App.state.cloud.revision && !(reply.own && r.running)) {
      if (reply.batches) r.notice = reply;
      r.pull = true;
      run(r);
    }
  } catch (e) {
    if (active(r) && App.state.cloud.revision === c.revision && !r.running) offline(r, e);
  } finally {
    r.watching = false;
    if (active(r) && !r.running && r.status === '在线') watch(r);
  }
}
function run(r) {
  if (!active(r)) return Promise.resolve();
  clearTimeout(r.retry);
  clearTimeout(r.debounce);
  r.again = true;
  if (r.running) return r.running;
  r.running = (async () => {
    try {
      while (active(r) && r.again) {
        r.again = false;
        await exchange(r);
      }
    } catch (e) {
      offline(r, e);
    } finally {
      r.running = null;
      if (active(r) && r.status === '在线') watch(r);
    }
  })();
  return r.running;
}
function saved(scopes) {
  const r = room;
  if (!r || r.closing || r.stopped || [...scopes].every((scope) => localOnly.has(scope))) return;
  clearTimeout(r.debounce);
  if (r.status === '离线') {
    const c = App.state.cloud;
    const different = !!c.flight || diff(c.base, capture(App.state, false, c.base, r.dirty)).length > 0;
    if (!different) r.dirty.clear();
    pending(r, different);
  } else if (r.dirty.size) {
    r.debounce = setTimeout(() => run(r), Math.max(1,75-(performance.now()-(r.lastWrite||0))));
  }
}
function start(compact = false) {
  room = { status: '同步', pull: true, failures: 0, compact, dirty: new Set(['all']) };
  renderStatus();
  return run(room);
}
function stop(r) {
  r.stopped = true;
  clearTimeout(r.badgeTimer);
  clearTimeout(r.retry);
  clearTimeout(r.debounce);
  room = null;
  renderStatus();
}
async function shutdown() {
  const r = room;
  if (!r) return;
  if (r.shutdown) return r.shutdown;
  r.shutdown=finishSession(r);
  return r.shutdown;
}
async function finishSession(r) {
  r.closing = true;
  if (r.status !== '离线') {
    await Promise.race([run(r), new Promise((resolve) => setTimeout(resolve, 2500))]);
  }
  if (Presence.active) {
    const c = App.state.cloud;
    Presence.stop();
    const notify = request(c.auth, 'presence', { id: c.id, device: c.device, leave: true }).catch(() => {});
    await Promise.race([notify, new Promise((done) => setTimeout(done, 350))]);
  }
  stop(r);
  const closing=link;
  link=null;
  await closing?.close();
}
async function leave() {
  const r = room;
  if (!r || r.leaving) return;
  r.leaving=true;
  await shutdown();
  const c = App.state.cloud;
  const team = App.state.team || {};
  const { auth, ...stored } = c;
  if (auth?.lan==='host') {
    writeCloud(null);
    App.status();
    await App.flush();
    return;
  }
  const draft = capture(App.state, true);
  const parked = { ...stored, draft };
  const home = team.cloudHome;
  App.state.team = auth?.lan
    ? { ...team, cloudHome: null, lanDraft: parked }
    : { ...team, cloudHome: null, parked: { ...team.parked, [c.id]: parked } };
  if (home) install(home, false);
  writeCloud(null);
  App.status();
  App.changed('team');
  await App.flush();
}
async function resume() {
  const c = App.state.cloud;
  if (!c) return;
  connectionStamp(c);
  checkBook(c.base);
  if (c.auth?.lan==='host') {
    // A restarted host is local until the writer explicitly opens a new room.
    writeCloud(null);
    App.status();
    await App.flush();
  } else if (c.auth?.lan) {
    // The guest's draft and original work are persisted, never the room key.
    room={status:'离线',detail:'请重新输入邀请',dirty:new Set(['all']),failures:0};
    renderStatus();
  } else await start();
}
async function enter(auth, address, project, compact, sharedPins) {
  await App.flush();
  const team = App.state.team || {};
  const parked = { ...team.parked };
  const previous = auth?.lan ? (team.lanDraft?.id===project?.id ? team.lanDraft : null) : parked[project?.id];
  let c;
  if (!project) {
    const base = checkBook(capture(App.state, false, null, null, sharedPins));
    const created = await request(auth, 'init', { book: base }, compact);
    connectionStamp(created.project);
    c = { ...created.project, device: crypto.randomUUID(), base, flight: null };
  } else if (previous) {
    const { draft, ...record } = previous;
    checkBook(record.base);
    materialize(draft, App.state, false);
    const home = previous.original ? null : capture(App.state, true);
    if (!previous.original) install(draft, false);
    delete parked[project.id];
    App.state.team = { ...team, cloudHome: home, parked, ...(auth?.lan?{lanDraft:null}:{}) };
    c = record;
  } else {
    const device = crypto.randomUUID();
    const reply = await request(auth, 'sync', {
      id: project.id,
      device,
      revision: 0,
      changes: [],
      sharedPins: true,
    });
    connectionStamp(reply);
    if (reply.id !== project.id) throw Error('云端作品已更换');
    const base = checkBook(reply.book);
    materialize(base, App.state, false);
    App.state.team = { ...team, cloudHome: capture(App.state, true), ...(auth?.lan?{lanDraft:null}:{}) };
    install(base, false);
    c = { id: reply.id, revision: reply.revision, device, base, flight: null };
  }
  App.changed('team');
  writeCloud({ ...c, address, auth, sharedPins, original: c.original ?? !project });
  await App.flush();
  if (!auth?.lan) App.closeModal();
  await start(compact);
}
function sessionDialog() {
  const c = App.state.cloud;
  const lan = c.auth?.lan;
  const html =
    '<section id="cloud-session" class="cloud-form">' +
    '<div class="cloud-book"><strong>' +
    N.esc(App.state.title || '未命名') +
    '</strong><small id="cloud-revision"></small></div>' +
    (lan==='host' && link ? '<label>邀请<textarea rows="2" id="lan-invite" readonly spellcheck="false">'+N.esc(link.address+' '+link.code)+'</textarea></label>'+
      '<button type="button" class="button" id="lan-copy">复制邀请</button><small>仅分享给可信的同伴，保持房主应用在前台</small>' : '<div class="cloud-address">'+N.esc(c.address)+'</div>') +
    (lan==='guest' ? '<small>退出后返回本机作品，未同步时请先导出副本</small><button class="button" id="lan-export">导出副本</button>' : '') +
    '<output role="status"></output><div id="cloud-members"></div>' +
    '<div class="cloud-actions"><button class="button" id="cloud-leave">'+(lan==='host'?'关闭房间':'退出')+'</button>' +
    '<button class="button" id="cloud-sync">同步</button></div></section>';
  App.modal(lan?'局域网':'云端', html);
  const copy=document.getElementById('lan-copy');
  if(copy)copy.onclick=async()=>{
    const input=document.getElementById('lan-invite');
    input.select();
    try {await navigator.clipboard.writeText(input.value);}
    catch {if(!document.execCommand('copy'))return;}
    copy.textContent='已复制';
  };
  const exportDraft=document.getElementById('lan-export');
  if(exportDraft)exportDraft.onclick=()=>App.actions.backup();
  renderStatus();
  document.getElementById('cloud-sync').onclick = async () => {
    if (!room) return;
    Presence.refresh();
    room.pull = true;
    await run(room);
  };
  if (lan==='guest' && !link) {
    const reconnect=document.getElementById('cloud-sync');
    reconnect.textContent='重新连接';
    reconnect.onclick=()=>{
      if(connecting)return;
      App.modal('重新连接',lanForm(true));
      bindLan(++promptId,true);
    };
  }
  document.getElementById('cloud-leave').onclick = async (e) => {
    if(lan==='guest' && (room?.pending || room?.status==='离线') && !e.currentTarget.dataset.confirm){
      e.currentTarget.dataset.confirm='1';
      e.currentTarget.textContent='确认退出';
      return;
    }
    e.currentTarget.disabled = true;
    try {
      await leave();
      App.closeModal();
    } catch (error) {
      App.toast(String(error));
    }
  };
}
// A remote edit is acknowledged only once the host editor has applied and
// persisted the revision, including any concurrent local rebase.
async function hostSaved(revision) {
  const r=room;
  if(!r || r.closing || App.state.cloud?.auth?.lan!=='host')throw Error('房间已关闭');
  r.pull=true;
  await run(r);
  await App.flush();
  if(!active(r) || App.state.cloud.revision<revision)throw Error('保存未完成');
}

function lanForm(reconnect=false) {
  const host='<div class="lan-create"><strong>'+N.esc(App.state.title||'未命名')+'</strong>'+
    '<small>共享当前作品，包含历史和回收内容</small>'+
    '<div id="lan-network"></div><button class="button" type="button" id="lan-host" disabled>创建房间</button></div>';
  return '<form id="lan-connect" class="cloud-form">'+(reconnect?'':host)+
    '<label>加入房间<input required name="invite" placeholder="粘贴地址和房间码" autocomplete="off" autocapitalize="off" spellcheck="false"></label>'+
    '<small>使用同一局域网，房主需保持应用在前台</small>'+
    '<output role="status"></output><div class="cloud-actions"><button class="button" type="submit" id="lan-join">连接</button></div></form>';
}

function bindLan(id,reconnect=false) {
  const form=document.getElementById('lan-connect');
  const output=form.querySelector('output'), invite=form.elements.invite;
  const hostButton=document.getElementById('lan-host'), join=document.getElementById('lan-join');
  let verified,ip;
  const live=()=>UI.live(form) && promptId===id;
  const lock=value=>{
    connecting=value;
    invite.readOnly=value;
    join.disabled=value;
    if(hostButton)hostButton.disabled=value||!ip;
  };
  async function activate(candidate,project){
    link=candidate;
    const role=project?'guest':'host';
    try{
      if(reconnect){
        if(App.state.cloud?.id!==project?.id)throw Error('云端作品已更换');
        stop(room);
        await start(true);
      }else{
        await enter({lan:role},candidate.address,project,true,true);
      }
      if(live())sessionDialog();
    }catch(e){
      link=null;
      await candidate.close();
      throw e;
    }
  }
  if(!reconnect){
    const network=document.getElementById('lan-network');
    addresses().then(list=>{
      if(!live())return;
      if(!list.length){network.textContent='未找到局域网地址';return;}
      ip=list[0];
      if(list.length===1)network.textContent=ip;
      else{
        const select=document.createElement('select');
        select.setAttribute('aria-label','本机地址');
        for(const item of list)select.add(new Option(item,item));
        select.onchange=()=>{ip=select.value;};
        network.append(select);
        Controls.mount(network);
      }
      hostButton.disabled=connecting;
    }).catch(e=>{network.textContent=e.message;});
    hostButton.onclick=async()=>{
      if(connecting||room||!ip)return;
      lock(true);
      try{
        const host=await hostLink(ip,hostSaved);
        if(!live()){await host.close();return;}
        await activate(host,null);
      }catch(e){output.textContent=e.message;}
      finally{lock(false);}
    };
  }
  invite.oninput=()=>{verified=null;join.textContent='连接';output.textContent='';};
  form.onsubmit=async e=>{
    e.preventDefault();
    if(connecting||(!reconnect&&room))return;
    lock(true);
    try{
      if(verified){
        await activate(verified.guest,verified.project);
        return;
      }
      const fields=invite.value.trim().split(/\s+/);
      if(fields.length!==2)throw Error('请粘贴完整邀请');
      const guest=await guestLink(...fields);
      output.textContent='正在连接';
      const info=await guest.request('info',{});
      if(!live())return;
      if(info.protocol!==1)throw Error('服务版本不匹配');
      connectionStamp(info.project);
      if(reconnect && App.state.cloud.id!==info.project.id)throw Error('云端作品已更换');
      verified={guest,project:info.project};
      output.textContent='局域网 · '+(info.title||'未命名');
      join.textContent=reconnect?'重新连接':'加入';
    }catch(e){
      verified=null;
      output.textContent=e.message;
      join.textContent='连接';
    }finally{lock(false);}
  };
}

function bindConnectionTabs(cloud,id) {
  const body=cloud.closest('.modal-body');
  const cloudButton=document.getElementById('cloud-open');
  const lanButton=document.getElementById('lan-open');
  let lan;
  function select(useLan) {
    if(connecting || cloud.hidden===useLan)return;
    Controls.close();
    UI.resizeHeight(body,()=>{
      // Keep both forms in this dialog. Only enumerate adapters on first use.
      if(!lan){
        cloud.insertAdjacentHTML('afterend',lanForm());
        lan=document.getElementById('lan-connect');
        bindLan(id);
      }
      cloud.hidden=useLan;
      lan.hidden=!useLan;
      cloudButton.setAttribute('aria-pressed',String(!useLan));
      lanButton.setAttribute('aria-pressed',String(useLan));
      body.scrollTop=0;
    });
    (useLan?lanButton:cloudButton).focus({preventScroll:true});
  }
  cloudButton.onclick=()=>select(false);
  lanButton.onclick=()=>select(true);
  if(window.QuinternionAndroid)cloudButton.focus({preventScroll:true});
}

function openDialog() {
  if (room) {
    sessionDialog();
    return;
  }
  const id = ++promptId;
  const legacy = App.state.team?.client && App.state.team?.home;
  const html =
    '<div class="lan-tabs"><button type="button" id="cloud-open" aria-pressed="true">云端</button><button type="button" id="lan-open" aria-pressed="false">局域网</button></div>' +
    '<form id="cloud-connect" class="cloud-form">' +
    '<label>地址<input name="address" placeholder="https://…" aria-label="地址" required autocomplete="off" spellcheck="false"></label>' +
    '<label>连接码<input name="token" type="password" aria-label="连接码" autocomplete="off" required></label>' +
    '<output role="status"></output><div class="cloud-actions">' +
    (legacy ? '<button class="button" type="button" id="cloud-restore">本机</button>' : '') +
    '<button class="button" id="cloud-connect-btn" type="submit">连接</button></div></form>';
  App.modal('协作', html);
  const form = document.getElementById('cloud-connect');
  bindConnectionTabs(form,id);
  const button = form.querySelector('#cloud-connect-btn');
  if (legacy)
    form.querySelector('#cloud-restore').onclick = async () => {
      if (connecting) return;
      const team = App.state.team;
      const draft = capture(App.state, true);
      const previous = { ...team.client, draft };
      install(team.home, false);
      App.state.team = {
        ...team,
        home: null,
        client: null,
        shelves: { ...team.shelves, [previous.project]: previous },
      };
      App.changed('team');
      await App.flush();
      App.closeModal();
    };
  const address = form.elements.address,
    token = form.elements.token,
    output = form.querySelector('output');
  address.value = localStorage.getItem('cloud-address') || '';
  let verified = null;
  form.oninput = () => {
    verified = null;
    output.textContent = '';
    button.textContent = '连接';
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (connecting || room) return;
    connecting = true;
    button.disabled = true;
    try {
      if (!verified) {
        const url = address.value.trim(),
          secret = token.value.trim();
        const auth = await invoke('cloud_seal', { url, token: secret });
        const info = await request(auth, 'info');
        if (
          !UI.live(form) ||
          id !== promptId ||
          url !== address.value.trim() ||
          secret !== token.value.trim()
        )
          return;
        if (info.protocol !== 1) throw Error('服务版本不匹配');
        if (info.project) connectionStamp(info.project);
        verified = {
          auth,
          url,
          project: info.project,
          compact: info.compact === true,
          sharedPins: info.sharedPins === true,
        };
        output.textContent = info.project
          ? '云端 · ' + (info.title || '未命名')
          : '本机 · ' + (App.state.title || '未命名');
        button.textContent = info.project ? '加入' : '上传';
      } else {
        localStorage.setItem('cloud-address', verified.url);
        await enter(verified.auth, verified.url, verified.project, verified.compact, verified.sharedPins);
      }
    } catch (error) {
      verified = null;
      button.textContent = '连接';
      output.textContent = String(error.message || error);
    } finally {
      connecting = false;
      button.disabled = false;
    }
  };
}
export const Collaboration = {
  restoreItems,
  get imageScheme(){return room?.imageScheme;},
  async images(options) {
    const c = App.state.cloud;
    if (!room || !c) throw Error('请先连接云端');
    const activeRoom=room;
    // Include the last local edit (including the snapshot made on leaving
    // the chapter) in both the review and the server's confirmation check.
    if(options.op==='references'||options.op==='delete'){
      if(activeRoom.dirty.size||c.flight||activeRoom.running)await run(activeRoom);
      if(!active(activeRoom)||activeRoom.closing)throw Error('已切换作品');
      if(activeRoom.dirty.size||App.state.cloud?.flight)throw Error('更新尚未保存');
    }
    const result = await request(c.auth,'images',{...options,id:c.id,device:c.device});
    if(activeRoom===room && (options.op==='put'||options.op==='list'))
      activeRoom.imageScheme=result.imageScheme==='quinternion-image:'?result.imageScheme:undefined;
    if (activeRoom!==room||c.id !== App.state.cloud?.id) throw Error('已切换作品');
    return result;
  },
  openDialog,
  edited,
  saved,
  leave,
  shutdown,
  resume,
  get active() {
    return !!room;
  },
};
