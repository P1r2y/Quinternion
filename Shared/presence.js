import {avatarTools,mountAvatar} from './avatar-crop.js';
import { EditorView } from '@codemirror/view';
import { editMarks, refreshMarks } from './edit-marks.js';

import {
  assignColors, authorColors, defaultColor, foreground, onlineCard, readCard, validColor,
} from './author-colors.js';
let assigned = '';
const anonymous = { id: 'remote', name: '协作者', color: '#727780', avatar: '' };
function color(id) {
  if (id == null || id === anonymous.id) return anonymous.color;
  if (id === 'local' || id === session?.device)
    return assigned || self.color || defaultColor(session?.device || 'local');
  const member = members.get(id);
  return validColor(member?.color) ? member.color : defaultColor(id);
}
function swatchStyle(el, value) {
  el.style.setProperty('--person', value);
  el.style.setProperty('--person-ink', foreground(value));
}
const names = {
  chapters: '正文',
  boards: '关系',
  pins: '地图',
  queue: '队列',
  people: '人物',
  story: '日历',
  title: '作品',
};
const profileKey = 'quinternion-profile';
const allowed = /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$/;
let self;
function readProfile(){
  try{self=JSON.parse(localStorage.getItem(profileKey));}catch{self=null;}
  if(!self?.name)self={name:localStorage.getItem('team-name')||'作者',avatar:''};
  self.color=validColor(self.color)?self.color.toLowerCase():'';
}
readProfile();
let session,
  post,
  cursor = '',
  members = new Map(),
  pending,
  due = 0,
  expiry,
  inFlight = false,
  needProfile = false,
  editing,
  lastSent = 0;
const heartbeat = 14000;
const editLifetime = 6000;

function resolveColors() {
  const local = { id: session?.device || 'local', preferred: self.color };
  assignColors([local, ...members.values()]);
  const conflict = self.color && !local.fixed && local.color !== assigned;
  assigned = local.color;
  if (conflict) App.toast('颜色已占用，已自动分配');
}

function avatar(person, cls = '') {
  const el = document.createElement('span');
  el.className = 'face ' + cls;
  swatchStyle(el, validColor(person.color) ? person.color : color(person.id));
  if (person === anonymous) el.innerHTML = N.icon('person');
  else if (allowed.test(person.avatar)) {
    const image = document.createElement('img');
    image.src = person.avatar;
    image.alt = '';
    el.append(image);
  } else el.textContent = Array.from(person.name.trim())[0] || '作';
  el.title = person.name;
  return el;
}
function markEditor() {
  const view = window.Writer?.view;
  if (view && !view.composing) view.dispatch({ effects: refreshMarks.of(null) });
}
function author(id) {
  if (id == null) return anonymous;
  if (id === 'local') return { ...self, id: session?.device || 'local', color: color('local') };
  return members.get(id);
}
// A confirmed revision disambiguates simultaneous edits at the same offset.
// With legacy peers only an unambiguous live range can identify the author.
function matchAuthor(chapter, from, to, revision) {
  let found, exact, ambiguous = false;
  for (const member of members.values()) {
    const spot = member.editing;
    if (spot?.kind !== 'chapters' || spot.id !== chapter || spot.part) continue;
    if (revision && spot.revisions?.includes(revision)) {
      if (exact) return null;
      exact = member.id;
      continue;
    }
    if (revision && spot.revisions) continue;
    if (spot.from > to || spot.to < from) continue;
    if (found) ambiguous = true;
    found = member.id;
  }
  return exact || (ambiguous ? null : found);
}
function locate(m) {
  const spot = m.editing;
  if (!spot) return;
  if (spot.kind === 'pins') {
    Maps.locate(spot.id);
    return;
  }
  if (spot.kind === 'boards') {
    App.jump(spot.kind, spot.id);
    requestAnimationFrame(() => Graph.locate(spot.part));
    return;
  }
  if (spot.kind === 'title') {
    document.getElementById('work-title').focus();
    return;
  }
  App.jump(spot.kind, spot.id);
  if (spot.kind === 'chapters' && !spot.part)
    requestAnimationFrame(() => {
      const view = Writer.view;
      if (view && Writer.chapter?.id === spot.id)
        view.dispatch({
          effects: EditorView.scrollIntoView(Math.min(spot.to, view.state.doc.length), { y: 'center' }),
        });
    });
}
function signal(ms) {
  const el = document.createElement('span');
  el.className = 'peer-signal';
  const valid = Number.isInteger(ms) && ms >= 0 && ms < 60000;
  const level = !valid ? 0 : ms < 100 ? 4 : ms < 220 ? 3 : ms < 450 ? 2 : 1;
  el.textContent = valid ? ms + ' ms' : '—';
  el.title = valid ? '到服务器的往返延迟' : '未收到延迟';
  for (let i = 1; i <= 4; i++) {
    const bar = document.createElement('i');
    bar.style.height = (i * 3) + 'px';
    if (i <= level) bar.className = 'lit';
    el.append(bar);
  }
  return el;
}
function renderStatus() {
  const warning = session?.failures > 0;
  const profile = document.getElementById('profile-button');
  if (profile) profile.classList.toggle('unlisted', warning);
  const row = document.getElementById('cloud-members');
  if (!row) return;
  const status = row.firstElementChild || row.appendChild(document.createElement('span'));
  if (!session) {
    row.replaceChildren(status);
    status.textContent = row.dataset.online === 'true' ? '仅同步' : '协作未连接';
    return;
  }
  if (warning) status.textContent = '协作重试中 · ' + session.error;
  else if (!session.registered || !session.received) status.textContent = '协作连接中';
  else status.textContent = '在线 ' + (members.size + 1);
  if (session.simple && !warning) status.textContent += ' · 简化头像';
  const people = [...members.values()];
  if (session.registered) people.unshift(author('local'));
  // Keep focus and scroll stable while heartbeats update a long roster.
  const stale = new Map([...row.querySelectorAll('[data-member]')].map(el=>[el.dataset.member,el]));
  for (const peer of people) {
    const mine = peer.id === session.device;
    const ms = mine ? session.latency : peer.latency;
    const el = stale.get(peer.id) || document.createElement('div');
    stale.delete(peer.id);
    el.dataset.member = peer.id;
    const signature = [peer.tag, peer.name, peer.color, !!peer.editing, ms].join('|');
    if (el.dataset.state !== signature || (mine && el.photo !== peer.avatar)) {
      el.dataset.state = signature;
      if (mine) el.photo = peer.avatar;
      const name = document.createElement('span');
      name.textContent = peer.name;
      const state = document.createElement('small');
      state.textContent = mine ? '我' : peer.editing ? '编辑中' : '在线';
      el.replaceChildren(avatar(peer), name, state, signal(ms));
      if (!mine && peer.editing) {
        el.setAttribute('role','button');
        el.tabIndex=0;
        el.onclick=()=>{const m=members.get(peer.id);if(m?.editing){App.closeModal();locate(m);}};
        el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();el.click();}};
      } else {
        el.removeAttribute('role');el.removeAttribute('tabindex');
        el.onclick=el.onkeydown=null;
      }
      if (!el.isConnected) row.append(el);
    }
  }
  for(const el of stale.values())el.remove();
}
let stackSlots = 1;
function renderStack(host) {
  const peers = new Map([...host.children].map(node => [node.dataset.peer, node]));
  const visible = members.size <= stackSlots ? members.size : stackSlots - 1;
  let count = 0;
  for (const m of members.values()) {
    if (count++ >= visible) break;
    const button = peers.get(m.id) || document.createElement('button');
    peers.delete(m.id);
    button.className = 'peer-button' + (m.editing ? ' editing' : '');
    button.dataset.peer = m.id;
    if (button.dataset.tag !== m.tag || button.dataset.color !== color(m.id)) {
      button.dataset.color = color(m.id);
      button.style.setProperty('--person', color(m.id));
      button.replaceChildren(avatar(m));
      button.dataset.tag = m.tag;
    }
    button.title = m.name + (m.editing ? ' · 正在编辑' + names[m.editing.kind] : ' · 在线') +
      (Number.isInteger(m.latency) ? ' · ' + m.latency + ' ms' : '');
    button.setAttribute('aria-label', button.title);
    button.onclick = () => locate(m);
    if (!button.isConnected) host.append(button);
  }
  if (visible < members.size) {
    const more = peers.get(undefined) || document.createElement('button');
    peers.delete(undefined);
    more.className = 'peer-more';
    more.textContent = '+' + (members.size-visible);
    more.title = '在线 ' + (members.size+1);
    more.setAttribute('aria-label',more.title);
    more.onclick = () => Collaboration.openDialog();
    if (host.lastElementChild !== more) host.append(more);
  }
  for (const button of peers.values()) button.remove();
}
function renderMembers() {
  renderStatus();
  const host = document.getElementById('peer-stack');
  if (!host) return;
  const local = document.getElementById('profile-button');
  if (
    local.title !== self.name ||
    local.dataset.device !== (session?.device || 'local') ||
    local.dataset.photo !== self.avatar ||
    local.dataset.color !== color('local')
  ) {
    local.replaceChildren(avatar(author('local')));
    local.dataset.color = color('local');
    local.title = self.name;
    local.dataset.device = session?.device || 'local';
    local.dataset.photo = self.avatar;
  }
  if (host.dataset.count !== String(members.size)) {
    host.dataset.count = members.size;
    host.style.setProperty('--peers',members.size);
  }
  renderStack(host);
  const active = [];
  for (const m of members.values())
    if (m.editing) active.push(m.name + ' · ' + names[m.editing.kind]);
  const label = document.getElementById('peer-activity');
  label.textContent = active.length ? '编辑中  ' + active.join('、') : '';
  label.hidden = !active.length;
  markEditor();
  window.Graph?.peers?.();
  window.Maps?.peers?.();
  document.querySelectorAll('.peer-item').forEach((x) => x.remove());
  document.querySelectorAll('.edited-by').forEach((x) => x.classList.remove('edited-by'));
  const byRow = new Map();
  for (const m of members.values()) {
    const info = m.editing;
    if (!info) continue;
    const selector = {
      chapters: 'data-chapter',
      people: 'data-person',
      queue: 'data-queue-row',
      story: 'data-story-tag',
    }[info.kind];
    if (!selector) continue;
    const row = document.querySelector('[' + selector + '="' + CSS.escape(info.id) + '"]');
    if (row) {
      if (!byRow.has(row)) byRow.set(row, []);
      byRow.get(row).push(m);
    }
  }
  for (const [row, people] of byRow) {
    const m=people[0];
    row.classList.add('edited-by');
    row.style.setProperty('--person', color(m.id));
    const face=avatar(m, 'peer-item');
    if (people.length>1) {
      face.textContent=people.length;
      face.title=people.map(p=>p.name).join('、');
      face.setAttribute('aria-label',face.title);
    }
    row.append(face);
  }
}
// Agent edits use a distinct peer identity. The host still commits through
// the normal revision queue, and sends only the same public cursor metadata.
let assistant,assistantBody,assistantTimer,agentPosting=Promise.resolve();
function reportAgent(actor,data){
  const route=post,owner=session;
  if(!route||!owner)return;
  // Registration, revision acknowledgements and leave must reach the roster in order.
  agentPosting=agentPosting.then(async()=>{
    if(owner!==session&&!data.leave)return;
    try{
      const r=await route({device:actor.id,...data});
      if(r?.needProfile&&!data.leave&&session===owner&&assistant?.id===actor.id)
        await route({device:actor.id,...data,profile:onlineCard(actor,actor.id)});
    }catch{
      if(owner!==session||data.leave||assistant?.id!==actor.id)return;
      members.delete(actor.id);assistant=assistantBody=null;
      renderMembers();App.toast('Agent 未能加入成员列表');
    }
  });
}
function leaveAgent(){
  clearTimeout(assistantTimer);
  if(!assistant)return;
  const device=assistant.id;
  assistant=assistantBody=null;
  members.delete(device);
  if(session)reportAgent({id:device},{leave:true});
  renderMembers();
}
function updateAgent(card){
  if(!assistant||assistant.id!==card.id||
    (assistant.name===card.name&&assistant.avatar===card.avatar&&assistant.preferred===card.color))return;
  Object.assign(assistant,card,{preferred:card.color,tag:card.id+card.name});
  resolveColors();
  renderMembers();
  if(!session)return;
  const spot=assistant.editing;
  const revisions=assistantBody?.revisions||[];
  const editing=spot?.kind==='chapters'&&!spot.part
    ? {...spot,part:'text'+revisions.map(n=>'_'+n.toString(36)).join('')} : spot;
  reportAgent(assistant,{profile:onlineCard(card,card.id),editing});
}
function agentNote(card,spot){
  if(assistant&&assistant.id!==card.id)leaveAgent();
  const known=assistant&&assistant.name===card.name&&assistant.avatar===card.avatar&&assistant.preferred===card.color;
  const actor={...card,tag:known?assistant.tag:card.id+card.name,preferred:card.color,card:{modern:true},
    editing:spot,end:Date.now()+editLifetime};
  assistant=actor;
  members.set(actor.id,actor);
  resolveColors();renderMembers();
  clearTimeout(assistantTimer);assistantTimer=setTimeout(leaveAgent,editLifetime+800);
  if(!session)return;
  if(spot?.kind==='chapters'&&!spot.part){
    assistantBody={agent:actor.id,spot,at:Date.now(),revisions:assistantBody?.spot.id===spot.id?assistantBody.revisions:[]};
  }
  const profile=known?undefined:onlineCard(card,actor.id);
  const body=spot?.kind==='chapters'&&!spot.part;
  const part=body?'text'+assistantBody.revisions.map(n=>'_'+n.toString(36)).join(''):spot.part;
  reportAgent(actor,{profile,editing:{...spot,part}});
}
function receive(roster) {
  if (!session || !roster) return;
  cursor = roster.cursor;
  session.received = true;
  if (roster.needProfile) {
    session.registered = false;
    needProfile = true;
    schedule();
  } else if (roster.needProfile === false) {
    session.registered = true;
  }
  if (!roster.members) {
    renderStatus();
    return;
  }
  const next = new Map();
  let colorsChanged = false;
  for (const m of roster.members) {
    if(m.id===assistant?.id){assistant.tag=m.tag;continue;}
    if (m.id === session.device) continue;
    const old = members.get(m.id);
    const card = old && old.tag === m.tag ? old.card : readCard(m.avatar);
    if (!old || old.preferred !== card.preferred) colorsChanged = true;
    const spot = m.editing;
    if (spot?.kind === 'chapters' && /^text(_[0-9a-z]{1,11}){0,5}$/.test(spot.part)) {
      spot.revisions = spot.part.split('_').slice(1).map((n) => parseInt(n, 36));
      spot.part = '';
    }
    next.set(m.id, {
      ...m,
      card,
      avatar: card.avatar,
      preferred: card.preferred,
      fixed: old?.fixed,
      color: old?.color,
      end: Date.now() + (m.editing?.ttl || 0),
    });
  }
  if(assistant)next.set(assistant.id,assistant);
  if (members.size !== next.size) colorsChanged = true;
  members = next;
  if (colorsChanged) resolveColors();
  expire();
}
function expire() {
  clearTimeout(expiry);
  let soonest = Infinity;
  for (const m of members.values()) {
    if (m.editing && m.end <= Date.now()) m.editing = null;
    if (m.editing) soonest = Math.min(soonest, m.end);
  }
  if (isFinite(soonest)) expiry = setTimeout(expire, Math.max(10, soonest - Date.now() + 15));
  renderMembers();
}
async function publish() {
  if (!session || inFlight) return;
  const current = session;
  const card = needProfile ? self : null;
  needProfile = false;
  inFlight = true;
  lastSent = Date.now();
  const spot = editing && lastSent - current.activityAt < editLifetime ? { ...editing } : undefined;
  editing = undefined;
  if (spot?.kind === 'chapters' && !spot.part && [...members.values()].every((m) => m.card.modern)) {
    spot.part = 'text' + confirmed.map((n) => '_' + n.toString(36)).join('');
  }
  try {
    let profile;
    if (card) {
      // A rejected image must not prevent registering a name and position.
      if (current.simple === 2) profile = { name: card.name, avatar: '' };
      else profile = onlineCard(current.simple ? { ...card, avatar: '' } : card, current.device);
    }
    const start = performance.now();
    const first = current.latency == null;
    const reply = await post({ profile, editing: spot, latency:current.latency });
    if (current !== session) return;
    const sample = Math.max(1, performance.now() - start);
    current.latency = Math.round(first ? sample : current.latency * 0.65 + sample * 0.35);
    current.report = first && reply.metrics;
    current.failures = 0;
    current.retryAt = 0;
    current.registered = !reply.needProfile;
    if (reply.needProfile) {
      needProfile = true;
      editing ??= current.latest;
      if (profile) current.retryAt = Date.now() + 1500;
    }
  } catch (error) {
    if (current !== session) return;
    current.error = String(error?.message || error).slice(0, 48);
    current.failures = Math.min(6, current.failures + 1);
    current.retryAt = Date.now() + Math.min(12000, 700 * 2 ** (current.failures - 1));
    if (card === self && (/无效数据|超出服务容量|invalid data|server limit/i.test(current.error) || current.failures >= 3)) {
      current.simple = current.simple || !card.avatar ? 2 : 1;
    }
    if (card) needProfile = true;
    editing ??= current.latest;
  } finally {
    if (current === session) {
      inFlight = false;
      schedule(current.failures || editing || needProfile ? 0 : current.report ? 400 : heartbeat);
      renderStatus();
    }
  }
}
function schedule(delay = 0) {
  if (!session || inFlight) return;
  const now = Date.now();
  const at = Math.max(now + delay, lastSent + 140, session.retryAt);
  if (pending && due <= at) return;
  clearTimeout(pending);
  due = at;
  pending = setTimeout(() => {
    pending = null;
    publish();
  }, at - now);
}
function refresh() {
  if (!session) return;
  cursor = '';
  session.retryAt = 0;
  needProfile = true;
  editing ??= session.latest;
  schedule();
}
let streak = null;
let lastBody = null;
let confirmed = [];
// The existing transient chapter position carries up to five acknowledged
// revisions. Never attach authors, colors or UI metadata to book changes.
function authorForFlight(changes){
  const owner=assistantBody||lastBody;
  if(!owner||Date.now()-owner.at>editLifetime)return null;
  const key='chapters/'+owner.spot.id;
  return changes.some(op=>op.key===key&&typeof op.insert==='string'&&(op.from!==op.to||op.insert))?owner:null;
}
function acknowledge(revision,changes,owner=authorForFlight(changes)){
  if(!session||!owner||Date.now()-owner.at>editLifetime)return;
  if(owner.agent){
    if(assistant?.id!==owner.agent)return;
    owner.revisions.push(revision);
    if(owner.revisions.length>5)owner.revisions.shift();
    const part='text'+owner.revisions.map(n=>'_'+n.toString(36)).join('');
    reportAgent(assistant,{editing:{...owner.spot,part}});
    return;
  }
  if([...members.values()].some(m=>!m.card.modern))return;
  confirmed=[...confirmed.slice(-4),revision];
  if(!lastBody||lastBody.spot.id===owner.spot.id){
    editing={...(lastBody?.spot||owner.spot)};
    schedule();
  }
}
function note(kind, id, part = '', from = 0, to = 0) {
  if(kind==='chapters'&&!part)assistantBody=null;
  if (!session || !id) return;
  if (kind === 'chapters' && !part && to > from) {
    if (streak?.id === id && streak.to === from && Date.now() - streak.at < 1100)
      from = Math.max(streak.from, to - 512);
    streak = { id, from, to, at: Date.now() };
  } else streak = null;
  editing = { kind, id, part, from, to };
  session.latest = editing;
  session.activityAt = Date.now();
  const body = kind === 'chapters' && !part;
  if (!body || lastBody?.spot.id !== id || Date.now() - lastBody.at > 6000) confirmed = [];
  lastBody = body ? { spot: { ...editing }, at: Date.now() } : null;
  // Announce the first keystroke before the manuscript save is debounced.
  schedule();
}
function stop() {
  leaveAgent();
  clearTimeout(pending);
  clearTimeout(expiry);
  pending = null;
  session = null;
  post = null;
  lastSent = 0;
  inFlight = false;
  needProfile = false;
  editing = undefined;
  streak = null;
  lastBody = null;
  confirmed = [];
  cursor = '';
  assigned = '';
  members.clear();
  renderMembers();
}
function start(connection, sender) {
  if (session?.device === connection.device) return;
  stop();
  session = { ...connection, retryAt: 0, failures: 0, simple: 0, registered: false, received: false };
  post = sender;
  resolveColors();
  renderMembers();
  needProfile = true;
  schedule();
}
function init() {
  document.getElementById('profile-button').onclick = profileDialog;
  const stack = document.getElementById('peer-stack');
  new ResizeObserver(([entry]) => {
    if (!entry.contentRect.width) return;
    const stride = parseFloat(getComputedStyle(stack).getPropertyValue('--peer-step'));
    const slots = Math.max(1, Math.floor((entry.contentRect.width+0.5)/stride));
    if (slots !== stackSlots) {
      stackSlots = slots;
      renderStack(stack);
    }
  }).observe(stack);
  window.addEventListener('online', refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastSent > heartbeat) refresh();
  });
  renderMembers();
}
const flags = new WeakMap();
function place(host, peers, findTarget) {
  if (!host) return;
  let set = flags.get(host);
  if (!set) {
    set = new Map();
    flags.set(host, set);
  }
  if (!peers.length && !set.size) return;
  const bounds = host.getBoundingClientRect(),
    seen = new Set();
  for (const m of peers) {
    const target = findTarget(m);
    if (!target) continue;
    seen.add(m.id);
    const rect = target.getBoundingClientRect();
    let tag = set.get(m.id);
    if (!tag || tag.dataset.tag !== m.tag || tag.dataset.color !== color(m.id)) {
      tag?.remove();
      tag = document.createElement('span');
      tag.dataset.tag = m.tag;
      tag.dataset.color = color(m.id);
      tag.className = 'peer-flag';
      tag.style.setProperty('--person', color(m.id));
      tag.append(avatar(m, 'face-inline'));
      host.append(tag);
      set.set(m.id, tag);
    }
    tag.style.transform =
      'translate(' + (rect.left - bounds.left) + 'px,' + (rect.bottom - bounds.top) + 'px)';
    tag.style.width = Math.max(12, rect.width) + 'px';
  }
  for (const [id, el] of set)
    if (!seen.has(id)) {
      el.remove();
      set.delete(id);
    }
}
export const Presence = {
  readProfile,
  agentNote,leaveAgent,updateAgent,authorForFlight,
  editAgent:(person,save)=>profileDialog({person,save}),
  place,
  init,
  start,
  stop,
  receive,
  note,
  acknowledge,
  refresh,
  renderStatus,
  markEditor,
  renderMembers,
  editMarks,
  author,
  matchAuthor,
  avatar,
  color,
  get peers() {
    return [...members.values()].filter((p) => p.editing);
  },
  get awareness() {
    return session
      ? { cursor, known: Object.fromEntries([...members].map(([id, m]) => [id, m.tag])) }
      : undefined;
  },
  get active() {
    return !!session;
  },
};

function profileDialog(options) {
  const agent=options?.person,person=agent||self;
  const present=agent?App.detailModal:App.modal;
  const nickname='<label>昵称<input id="profile-name" maxlength="'+(agent?16:24)+'" autocomplete="off"></label>';
  const identity=agent?'<div class="profile-identity">'+nickname+
    '<label>ID<input id="agent-profile-id" maxlength="16" autocomplete="off" spellcheck="false"></label></div>':nickname;
  present(
    agent?'Agent 资料':'个人资料',
    '<div id="profile-form"><div class="profile-preview"></div>'+identity+'<div class="color-row"><span>颜色</span><div id="author-colors" role="group" aria-label="颜色"></div></div>'+avatarTools+'<output role="status"></output></div>',
    '<button class="button" data-action="modal-close">取消</button><button class="button primary" id="profile-save">保存</button>'
  );
  const $ = (id) => document.getElementById(id),
    form = $('profile-form'),
    name = $('profile-name'),
    preview = form.querySelector('.profile-preview'),
    status = form.querySelector('output');
  name.value = person.name;
  const handle=$('agent-profile-id');
  if(handle)handle.value=person.handle;
  const choices = $('author-colors');
  let chosen = person.color||'';
  const custom = document.createElement('input');
  custom.type = 'color';
  custom.id = 'custom-author-color';
  custom.title = '自选';
  custom.setAttribute('aria-label', '自选');
  const labels = ['蓝', '青', '紫红', '橙', '紫', '绿', '红', '海蓝'];
  const occupied = (value) =>
    (agent&&value&&self.color===value?self:null)||
    [...members.values()].find((peer) => peer.id!==agent?.id && value && peer.fixed && peer.color === value);
  const show = () => {
    const shade = chosen || (agent?defaultColor(agent.id):color('local'));
    preview.style.setProperty('--person', shade);
    if (!cropper.cropped) preview.replaceChildren(avatar({ name: name.value, avatar: cropper.current, color: shade }));
    custom.value = shade;
    for (const btn of choices.querySelectorAll('button')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.color === chosen));
    }
    custom.classList.toggle('selected', !!chosen && !authorColors.includes(chosen));
    Controls.sync(custom);
  };
  for (const [index, shade] of ['', ...authorColors].entries()) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.color = shade;
    btn.className = 'author-color';
    btn.title = index ? labels[index - 1] : '自动';
    btn.setAttribute('aria-label', btn.title);
    if (shade) btn.style.setProperty('--swatch', shade);
    else btn.textContent = '自动';
    const taken = occupied(shade);
    if (taken) {
      btn.disabled = true;
      btn.title = taken.name + ' 正在使用';
    }
    btn.onclick = () => {
      chosen = shade;
      status.textContent = '';
      show();
    };
    choices.append(btn);
  }
  custom.oninput = () => {
    chosen = custom.value;
    show();
    status.textContent = occupied(chosen) ? '颜色已占用' : '';
  };
  choices.append(custom);
  Controls.mount(choices);
  const cropper=mountAvatar({form,preview,status,initial:person.avatar,renderDefault:show});
  name.oninput = show;
  show();
  $('profile-save').onclick = () => {
    if(cropper.busy)return;
    if (!name.value.trim()) {
      status.textContent = '请输入昵称';
      name.focus();
      return;
    }
    if(handle&&!/^[a-zA-Z0-9_]{1,16}$/.test(handle.value.trim())){
      status.textContent='ID 仅限英文字母、数字和下划线';
      handle.focus();return;
    }
    if (occupied(chosen)) {
      status.textContent = '颜色已占用，请换一种';
      return;
    }
    const next = {
      color: chosen,
      name: name.value.trim(),
      avatar: cropper.value(),
    };
    try {
      if(agent){
        options.save({...next,handle:handle.value.trim()});
        App.closeModal();
        return;
      }
      localStorage.setItem(profileKey, JSON.stringify(next));
      window.UserSettings?.changed(false,true);
    } catch {
      status.textContent = '保存失败';
      return;
    }
    self = next;
    resolveColors();
    if (session) session.simple = 0;
    refresh();
    renderMembers();
    App.closeModal();
  };
}
