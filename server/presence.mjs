// Used by the Node service and by the in-app LAN host.
const randomUUID=()=>globalThis.crypto.randomUUID();
const maxAge = 40_000;
const editAge = 6_000;
export function createPresence(capacity){
  const peers = new Map();
  const paused = new Map();
  function blocked(device) {
    const entry=paused.get(device);
    if (!entry) return false;
    if (entry.until > Date.now()) return true;
    paused.delete(device);
    return false;
  }
  function deviceList() {
    prune();
    const now = Date.now();
    const rows = Array.from(peers, ([id,entry])=>({
      id, name:entry.card?.name||'', pending:!entry.card, last:entry.last, latency:entry.latency,
      editing:entry.until>now && !!entry.editing,
    }));
    for(const [id,item] of paused)if(blocked(id))rows.push({id,...item,paused:true});
    return rows;
  }
  function pauseDevice(id, pause) {
    if(!pause)return paused.delete(id);
    const entry=peers.get(id);
    if(!entry)return false;
    for(const key of paused.keys())blocked(key);
    if(paused.size>=capacity*2)return false;
    paused.set(id,{name:entry.card?.name||'',last:entry.last,until:Date.now()+600000});
    peers.delete(id);
    stamp=randomUUID();
    return true;
  }
  let stamp = randomUUID();
  const displayName = device => peers.get(device)?.card?.name;

  function prune() {
    const cutoff = Date.now() - maxAge;
    for (const [id, entry] of peers) {
      if (entry.last < cutoff) {
        peers.delete(id);
        stamp = randomUUID();
      }
    }
  }
  function admit(device) {
    prune();
    return !blocked(device)&&(peers.has(device)||peers.size<capacity);
  }
  // The first sync normally precedes the profile. Share one temporary seat
  // across retries. Failed requests must not lock the next writer out.
  function claim(device) {
    if(!admit(device))return null;
    let entry=peers.get(device);
    if(!entry){
      entry={last:Date.now(),pending:0};
      peers.set(device,entry);
    }
    if(entry.pending!==undefined)entry.pending++;
    return accepted=>{
      if(peers.get(device)!==entry)return;
      if(accepted){
        entry.last=Date.now();
        delete entry.pending;
      }else if(entry.pending!==undefined&&--entry.pending===0)peers.delete(device);
    };
  }
  function resize(n){
    prune();
    capacity=n;
    if(peers.size<=n)return;
    for(const id of Array.from(peers.keys()).slice(n))peers.delete(id);
    stamp=randomUUID();
  }
  function activity(value) {
    if (!value) return null;
    const { kind, id, part, from, to } = value;
    if (
      !['chapters', 'boards', 'pins', 'people', 'story', 'queue', 'title'].includes(kind) ||
      ![id, part].every((v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{0,80}$/.test(v)) ||
      !Number.isSafeInteger(from) ||
      !Number.isSafeInteger(to) ||
      from < 0 ||
      to < from ||
      to > 200000000
    ) {
      throw Error('无效位置');
    }
    return { kind, id, part, from, to };
  }

  function announce({ device, profile, editing, leave, latency }) {
    prune();
    if (leave) {
      if (peers.delete(device)) stamp = randomUUID();
      return {};
    }
    const prior = peers.get(device);
    if (!prior?.card && !profile) return { needProfile: true };
    if (!prior && peers.size >= capacity) throw Error('人数超限');
    let card = prior?.card;
    if (profile) {
      const { name, avatar } = profile;
      if (
        typeof name !== 'string' ||
        !name.trim() ||
        name.length > 40 ||
        typeof avatar !== 'string' ||
        avatar.length > 36000 ||
        (avatar && !/^data:image\/(webp|png|jpeg);base64,[a-zA-Z0-9+/]+={0,2}$/.test(avatar))
      )
        throw Error('无效名片');
      card = { name, avatar, tag: randomUUID() };
    }
    const now = Date.now();
    const rtt = Number.isInteger(latency) && latency >= 0 && latency < 60000 ? latency : prior?.latency;
    peers.set(device, { card, editing: activity(editing), until: now + editAge, last: now, latency:rtt });
    stamp = randomUUID();
    return {metrics:true};
  }

  function roster(device, cursor, known) {
    prune();
    const now = Date.now();
    const own = peers.get(device);
    if (own) own.last = now;
    if (cursor === stamp) return { cursor, needProfile: !own?.card };
    const members = [];
    for (const [id, entry] of peers) {
      if (id === device || !entry.card) continue;
      const { name, avatar, tag } = entry.card;
      const member = { id, name, tag, latency:entry.latency };
      if (known?.[id] !== tag) member.avatar = avatar;
      if (entry.until > now && entry.editing) member.editing = { ...entry.editing, ttl: entry.until - now };
      members.push(member);
    }
    return { cursor: stamp, members, needProfile: !own?.card };
  }
  return {announce,roster,displayName,blocked,deviceList,pauseDevice,admit,claim,resize,reset(){peers.clear();stamp=randomUUID();}};
}
