'use strict';
(() => {
  const callbacks = new Map();
  let serial = 0;
  function base64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
      reader.onerror = reader.onabort = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  async function copyBackup(at, bytes) {
    const blob = bytes instanceof Blob ? bytes : new Blob([bytes]);
    const chunk = 384 * 1024;
    for (let from = 0, part = 0; from < blob.size; from += chunk, part++) {
      const data = await base64(blob.slice(from, from + chunk));
      await invoke('backup_copy', {at, part, last:from + chunk >= blob.size, data});
    }
  }
  function invoke(command, value) {
    if (command === 'work_archive') return new Promise((resolve,reject)=>{
      const worker=new Worker('phone-backup.js'+(Locale.en?'?en':''));
      worker.onmessage=async ({data})=>{
        worker.terminate();
        if (data.error) { reject(Error(data.error)); return; }
        // IndexedDB has already committed the backup. A failed secondary
        // copy must not turn that successful transaction into a failure.
        if (data.bytes && value.action === 'save') await copyBackup(data.result, data.bytes).catch(()=>{});
        resolve(data.result);
      };
      worker.onerror=()=>{worker.terminate();reject(Error('本地备份失败'));};
      worker.postMessage(value);
    });
    if (command === 'system_fonts') return Promise.resolve(['sans-serif','serif','monospace']);
    return new Promise((resolve, reject) => {
      const id = ++serial;
      callbacks.set(id, {resolve, reject, command});
      try {
        QuinternionAndroid.invoke(id, command, JSON.stringify(value));
      } catch (error) {
        callbacks.delete(id);
        reject(error);
      }
    });
  }
  window.phoneReply = (id, ok, length) => {
    const pair = callbacks.get(id);
    callbacks.delete(id);
    if (!pair) return;
    try {
      const parts = [];
      let offset = 0;
      do {
        const part = QuinternionAndroid.read(id, offset);
        if (!part && offset < length) throw Error('传输中断');
        parts.push(part);
        offset += part.length;
      } while (offset < length);
      const message = parts.join('');
      if (ok) pair.resolve(['agent_settings','agent_files'].includes(pair.command) ? JSON.parse(message) : message);
      else pair.reject(Error(['agent_settings','agent_files'].includes(pair.command) ? message : Locale.message(message)));
    } catch (error) { pair.reject(error); }
  };

  // Use the existing incremental record/acknowledgment format. IndexedDB is
  // private to this app's persistent local origin. No server is needed to save.
  const kinds = ['chapters','people','queue','story','boards','maps','trash','versions'];
  let db;
  const request = (r) => new Promise((resolve,reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  function complete(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || Error('保存未完成'));
    });
  }
  async function load() {
    // Retain the published database name and origin across app upgrades.
    const open = indexedDB.open('quinternion-mobile', 1);
    open.onupgradeneeded = () => {
      for (const name of ['meta','rows','shadow','internal']) open.result.createObjectStore(name);
    };
    db = await request(open);
    db.onversionchange = () => db.close();
    const tx = db.transaction(['internal','meta','rows','shadow']);
    const [revision, meta, rows, shadow] = await Promise.all([
      request(tx.objectStore('internal').get('revision')),
      request(tx.objectStore('meta').getAll()),
      request(tx.objectStore('rows').getAll()),
      request(tx.objectStore('shadow').getAll()),
    ]);
    if (!revision) return {revision:0,state:null};
    const state = Object.fromEntries(meta);
    for (const kind of kinds) state[kind] = [];
    rows.sort((a,b) => a.position-b.position);
    const chapterPositions=[];
    for (const row of rows) {
      state[row.kind].push(row.value);
      if(row.kind==='chapters')chapterPositions.push(row.position);
    }
    if (state.cloud) state.cloud.base = Object.fromEntries(shadow);
    return {revision,state,chapterPositions};
  }
  async function save(patch) {
    // Freeze the outgoing patch before awaiting a previous disk revision.
    const data = structuredClone(patch);
    const tx = db.transaction(['internal','meta','rows','shadow'], 'readwrite', {durability:'strict'});
    const done = complete(tx);
    try {
      const internal = tx.objectStore('internal'), meta = tx.objectStore('meta');
      const rows = tx.objectStore('rows'), shadow = tx.objectStore('shadow');
      const revision = await request(internal.get('revision')) || 0;
      if (revision !== data.revision) throw Error('作品版本不同');
      for (const [key,value] of Object.entries(data.meta)) meta.put([key,value],key);
      if (data.meta.cloud === null) shadow.clear();
      for (const [key,value] of Object.entries(data.shadow || {})) {
        if (value === null) shadow.delete(key);
        else shadow.put([key,value],key);
      }
      for (const row of data.upserts) {
        const key = [row.kind,row.id];
        if (row.kind === 'chapters' && Object.hasOwn(data.chapterEdits || {},row.id)) {
          const {from,to,insert} = data.chapterEdits[row.id];
          const text = (await request(rows.get(key)))?.value.text;
          if (typeof text !== 'string' || from < 0 || from > to || to > text.length)
            throw Error('章节版本不同');
          row.value.text = text.slice(0,from) + insert + text.slice(to);
        }
        rows.put(row,key);
      }
      for (const row of data.deletes) rows.delete([row.kind,row.id]);
      for (const key of data.copyShadow || []) {
        const row = await request(rows.get(key.split('/')));
        if (!row) throw Error('找不到对应章节');
        shadow.put([key,row.value],key);
      }
      internal.put(revision + 1,'revision');
      await done;
      return {revision:revision+1};
    } catch (error) {
      try { tx.abort(); } catch {}
      await done.catch(()=>{});
      throw error;
    }
  }
  async function recovery(value) {
    const tx = db.transaction('internal','readwrite');
    tx.objectStore('internal').put(value,'before-import');
    await complete(tx);
  }
  window.__TAURI__ = {core:{invoke}};
  window.desktop = {
    incremental:true, load, save, recovery, onClose:()=>{}, closed:()=>{},
    export:async (file) => (await invoke('save',file)) === 'true',
    folder:()=>App.actions.backup(), window:()=>{},
  };
})();
