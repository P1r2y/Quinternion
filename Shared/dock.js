'use strict';
window.Dock = (() => {
  const { uid, esc, icon, button, textButton, clamp } = N;
  const views = {
    write: ['正文', 'pen'],
    outline: ['大纲', 'list'],
    people: ['人物', 'person'],
    queue: ['队列', 'queue'],
    calendar: ['日历', 'calendar'],
    maps: ['地图', 'map'],
    graph: ['关系', 'graph'],
    images: ['图床','image'],
  };
  let root,
    active = 'write',
    scope = null,
    panes = new Map(),
    initialized = false,
    maximized = null,
    dragView = null,
    drop = null;
  const host = () => document.getElementById('view');
  const group = (view = 'write') => ({ type: 'group', id: uid(), active: view });
  function groups(n = root) {
    return n?.type === 'group' ? [n] : n ? [...groups(n.a), ...groups(n.b)] : [];
  }
  function find(id) {
    return groups().find((g) => g.active === id);
  }
  function hasLegacyPages(node) {
    if (!node) return false;
    return Array.isArray(node.tabs) || (node.type === 'split' && (hasLegacyPages(node.a) || hasLegacyPages(node.b)));
  }
  function normalize(input) {
    const seen = new Set();
    function walk(n, depth = 0) {
      if (!n || depth > 12) return null;
      if (n.type === 'group') {
        // Older layouts stored a stack of tabs. Restore only the visible view.
        const old = Array.isArray(n.tabs) ? n.tabs : [];
        const view = [n.active, ...old].find((id) => Object.hasOwn(views, id) && !seen.has(id));
        if (!view) return null;
        seen.add(view);
        return group(view);
      }
      if (n.type !== 'split') return null;
      const a = walk(n.a, depth + 1),
        b = walk(n.b, depth + 1);
      if (!a || !b) return a || b;
      return {
        type: 'split',
        id: uid(),
        axis: n.axis === 'y' ? 'y' : 'x',
        ratio: clamp(Number(n.ratio) || 0.5, 0.15, 0.85),
        a,
        b,
      };
    }
    return walk(input) || group();
  }
  function replace(n, id, next) {
    if (n.id === id) return next;
    if (n.type === 'split') {
      n.a = replace(n.a, id, next);
      n.b = replace(n.b, id, next);
    }
    return n;
  }
  function detach(id, n = root) {
    if (n.type === 'group') return n.active === id ? null : n;
    n.a = detach(id, n.a);
    n.b = detach(id, n.b);
    return n.a && n.b ? n : n.a || n.b;
  }
  function persist() {
    if (!initialized) return;
    App.state.prefs.layout = { root: structuredClone(root), active };
    App.changed('prefs');
  }
  function skeleton(n) {
    if (n.type === 'split')
      return `<div class="dock-split axis-${n.axis}" data-split="${n.id}"><div class="dock-branch" style="flex:${n.ratio}">${skeleton(n.a)}</div><div class="dock-resizer" role="separator" aria-label="调整" tabindex="0" data-resize-split="${n.id}"></div><div class="dock-branch" style="flex:${1 - n.ratio}">${skeleton(n.b)}</div></div>`;
    return `<section class="dock-group" data-group="${n.id}"></section>`;
  }
  function makePane(id) {
    const pane = document.createElement('div');
    pane.className = 'dock-pane';
    pane.dataset.pane = id;
    pane.innerHTML = `<div class="pane-bar">
      <span class="pane-title" data-role="view-title" draggable="true">${views[id][0]}</span>
      <span class="badge" data-role="view-count"></span>
      <div class="view-tools" data-role="view-tools"></div>
      <div class="dock-controls">${button('聚焦', 'dock-max', 'focus')}${button('关闭', 'dock-close', 'close')}</div>
    </div><section class="view pane-content"></section>`;
    panes.set(id, pane);
    if(document.getElementById('opening').hidden)UI.enterPane(pane);
    return pane;
  }
  function release(id) {
    const pane = panes.get(id);
    if (!pane) return;
    App.unmount(id);
    pane.remove();
    panes.delete(id);
    if (namedPane === pane) namedPane = null;
  }
  function build() {
    const slots = groups();
    const used = new Set(slots.map((g) => g.active));
    for (const id of panes.keys()) if (!used.has(id)) release(id);
    if (!used.has(active)) active = slots[0].active;
    host().classList.remove('maximized');
    host().classList.toggle('split-workspace', slots.length > 1);
    document.getElementById('app').classList.remove('focus');
    maximized = null;
    host().innerHTML = skeleton(root) + '<div class="dock-drop" hidden></div>';
    const missing = [];
    for (const g of slots) {
      const target = host().querySelector(`[data-group="${g.id}"]`);
      if (!panes.has(g.active)) missing.push(g.active);
      target.append(panes.get(g.active) || makePane(g.active));
    }
    for (const id of missing) App.renderPane(id);
    activate(active, false);
    requestAnimationFrame(() => App.resizeWriting());
  }
  let namedPane;
  function assignIds(id) {
    const pane = panes.get(id);
    if (namedPane === pane) return;
    namedPane
      ?.querySelectorAll('.pane-bar [data-role],.pane-bar>[data-role]')
      .forEach((el) => el.removeAttribute('id'));
    pane?.querySelectorAll('.pane-bar>[data-role]').forEach((el) => (el.id = el.dataset.role));
    namedPane = pane;
  }
  function withView(id, fn) {
    const old = scope;
    scope = id;
    assignIds(id);
    try {
      return fn();
    } finally {
      scope = old;
      assignIds(scope || active);
    }
  }
  function activate(id, save = true) {
    const g = find(id);
    if (!g) return;
    const previous = active;
    if (maximized && maximized !== g.id) maximize(active, false);
    UI.closeMenu();
    active = id;
    for (const el of host().querySelectorAll('[data-group]'))
      el.classList.toggle('focused', el.dataset.group === g.id);
    assignIds(id);
    App.activateView(id, previous);
    if (save && previous !== id) persist();
  }
  function open(id) {
    if (!Object.hasOwn(views, id)) return;
    if (find(id)) {
      activate(id);
      if (id === 'calendar') App.renderPane(id);
      return;
    }
    const slot = find(active) || groups()[0];
    const container = panes.get(slot.active).parentElement;
    release(slot.active);
    slot.active = id;
    const pane = makePane(id);
    container.append(pane);
    active = id;
    App.renderPane(id);
    activate(id, false);
    persist();
    if (Presence.active) Presence.renderMembers();
  }
  function close(id) {
    if (root.type !== 'split' || !find(id)) return;
    root = detach(id);
    build();
    persist();
  }
  function split(id, axis = 'x', before = false, targetId) {
    if (!Object.hasOwn(views, id)) return;
    const target = targetId ? groups().find((g) => g.id === targetId) : find(active);
    if (!target || target.active === id) return;
    if (find(id)) root = detach(id);
    const added = group(id);
    const node = {
      type: 'split',
      id: uid(),
      axis,
      ratio: 0.5,
      a: before ? added : target,
      b: before ? target : added,
    };
    root = replace(root, target.id, node);
    active = id;
    build();
    persist();
  }
  function swap(id, targetId) {
    const target = groups().find((g) => g.id === targetId),
      source = find(id);
    if (!target || !source || source === target) return;
    [source.active, target.active] = [target.active, source.active];
    active = id;
    build();
    persist();
  }
  function maximize(id = active, force) {
    const g = find(id);
    if (!g) return;
    maximized = force === false ? null : force === true ? g.id : maximized === g.id ? null : g.id;
    host().classList.toggle('maximized', !!maximized);
    host()
      .querySelectorAll('.dock-group')
      .forEach((e) => e.classList.toggle('maximized', e.dataset.group === maximized));
    requestAnimationFrame(() => App.resizeWriting());
  }
  function picker(axis) {
    App.modal(
      axis === 'x' ? '分栏' : '分行',
      Object.entries(views)
        .filter(([id]) => id !== active)
        .map(
          ([id, [label, ico]]) =>
            `<button class="list-option" data-split-view="${id}">${icon(ico)}<span>${label}</span></button>`
        )
        .join('')
    );
    document.querySelector('.modal').addEventListener('click', (e) => {
      const b = e.target.closest('[data-split-view]');
      if (b) {
        App.closeModal();
        split(b.dataset.splitView, axis);
      }
    });
  }
  function layouts() {
    const saved = Array.isArray(App.state.prefs.layouts) ? App.state.prefs.layouts : [];
    App.modal(
      '布局',
      `<input class="modal-search" id="layout-name" placeholder="名称" aria-label="名称"><div>${saved.map((l, i) => `<div class="list-option"><button class="layout-option" data-layout-load="${i}">${icon('layout')}<span>${esc(l.name || '未命名')}</span></button>${button('删除', 'layout-delete', 'trash', `data-layout-index="${i}"`)}</div>`).join('')}</div>`,
      textButton('保存', 'layout-save', 'plus')
    );
    document.querySelector('[data-action="layout-save"]').onclick = () => {
      App.state.prefs.layouts ||= [];
      App.state.prefs.layouts.push({
        name: document.getElementById('layout-name').value,
        root: structuredClone(root),
        active,
      });
      App.changed('prefs');
      App.closeModal();
      App.toast('已保存');
    };
    document.querySelector('.modal').addEventListener('click', (e) => {
      const b = e.target.closest('[data-layout-load]');
      if (b) {
        const l = saved[+b.dataset.layoutLoad];
        root = normalize(l.root);
        active = find(l.active) ? l.active : groups()[0].active;
        App.closeModal();
        build();
        persist();
      }
      const del = e.target.closest('[data-layout-index]');
      if (del) {
        saved.splice(+del.dataset.layoutIndex, 1);
        App.changed('prefs');
        layouts();
      }
    });
  }
  function findNode(id, n = root) {
    if (n.id === id) return n;
    return n.type === 'split' ? findNode(id, n.a) || findNode(id, n.b) : null;
  }
  function bind() {
    document.addEventListener(
      'pointerdown',
      (e) => {
        const pane = e.target.closest('[data-pane]');
        if (pane && pane.dataset.pane !== active) activate(pane.dataset.pane);
        const h = e.target.closest('[data-resize-split]');
        if (!h) return;
        e.preventDefault();
        const n = findNode(h.dataset.resizeSplit),
          parent = h.parentElement,
          rect = parent.getBoundingClientRect(),
          first = parent.firstElementChild,
          last = parent.lastElementChild;
        h.setPointerCapture(e.pointerId);
        host().classList.add('resizing');
        const move = (ev) => {
          n.ratio = clamp(
            n.axis === 'x' ? (ev.clientX - rect.left) / rect.width : (ev.clientY - rect.top) / rect.height,
            0.15,
            0.85
          );
          first.style.flex = n.ratio;
          last.style.flex = 1 - n.ratio;
        };
        const done = () => {
          h.removeEventListener('pointermove', move);
          h.removeEventListener('pointerup', done);
          h.removeEventListener('pointercancel', done);
          host().classList.remove('resizing');
          App.resizeWriting();
          persist();
        };
        h.addEventListener('pointermove', move);
        h.addEventListener('pointerup', done);
        h.addEventListener('pointercancel', done);
      },
      true
    );
    host().addEventListener('click', (e) => {
      const button = e.target.closest('[data-action="dock-max"],[data-action="dock-close"]');
      if (!button) return;
      const id = button.closest('[data-pane]').dataset.pane;
      if (button.dataset.action === 'dock-close') close(id);
      else {
        activate(id);
        maximize(id);
      }
    });
    host().addEventListener('contextmenu', (e) => {
      if (!e.target.closest('.pane-bar') || e.target.closest('input,select,button')) return;
      const id = e.target.closest('[data-pane]').dataset.pane;
      activate(id);
      const items = [
        { label: '分栏', icon: 'columns', run: () => picker('x') },
        { label: '分行', icon: 'rows', run: () => picker('y') },
      ];
      if (root.type === 'split')
        items.push({ label: '聚焦', icon: 'focus', run: () => maximize(id) }, null, {
          label: '关闭',
          icon: 'close',
          run: () => close(id),
        });
      UI.context(e, items);
    });
    host().addEventListener('dblclick', (e) => {
      const title = e.target.closest('.pane-title');
      if (title) maximize(title.closest('[data-pane]').dataset.pane);
      const h = e.target.closest('[data-resize-split]');
      if (h) {
        const n = findNode(h.dataset.resizeSplit);
        n.ratio = 0.5;
        h.previousElementSibling.style.flex = 0.5;
        h.nextElementSibling.style.flex = 0.5;
        App.resizeWriting();
        persist();
      }
    });
    host().addEventListener('keydown', (e) => {
      const h = e.target.closest('[data-resize-split]');
      if (!h || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const n = findNode(h.dataset.resizeSplit);
      n.ratio = clamp(n.ratio + (['ArrowRight', 'ArrowDown'].includes(e.key) ? 0.025 : -0.025), 0.15, 0.85);
      h.previousElementSibling.style.flex = n.ratio;
      h.nextElementSibling.style.flex = 1 - n.ratio;
      App.resizeWriting();
      persist();
    });
    host().addEventListener('dragstart', (e) => {
      const handle = e.target.closest('.pane-title');
      if (!handle) return;
      dragView = handle.closest('[data-pane]').dataset.pane;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-quinternion-view', dragView);
      e.dataTransfer.setData('text/plain', dragView);
      host().classList.add('docking');
      e.stopPropagation();
    });
    host().addEventListener('dragover', (e) => {
      if (!dragView) return;
      e.preventDefault();
      e.stopPropagation();
      const g = e.target.closest('.dock-group');
      if (!g) return;
      const r = g.getBoundingClientRect(),
        x = (e.clientX - r.left) / r.width,
        y = (e.clientY - r.top) / r.height;
      const side =
        x < 0.23 ? 'left' : x > 0.77 ? 'right' : y < 0.25 ? 'top' : y > 0.75 ? 'bottom' : 'center';
      drop = { group: g.dataset.group, side };
      const indicator = host().querySelector('.dock-drop'),
        outer = host().getBoundingClientRect();
      let left = r.left - outer.left,
        top = r.top - outer.top,
        w = r.width,
        h = r.height;
      if (side === 'left') w /= 2;
      if (side === 'right') {
        w /= 2;
        left += w;
      }
      if (side === 'top') h /= 2;
      if (side === 'bottom') {
        h /= 2;
        top += h;
      }
      Object.assign(indicator.style, {
        left: left + 5 + 'px',
        top: top + 5 + 'px',
        width: w - 10 + 'px',
        height: h - 10 + 'px',
      });
      indicator.hidden = false;
    });
    host().addEventListener('drop', (e) => {
      if (!dragView) return;
      e.preventDefault();
      e.stopPropagation();
      const id = dragView,
        d = drop;
      endDrag();
      if (!d) return;
      if (d.side === 'center') swap(id, d.group);
      else
        split(
          id,
          ['left', 'right'].includes(d.side) ? 'x' : 'y',
          ['left', 'top'].includes(d.side),
          d.group
        );
    });
    host().addEventListener('dragend', endDrag);
    document.addEventListener('focusin', (e) => {
      const p = e.target.closest('[data-pane]');
      if (p && p.dataset.pane !== active) activate(p.dataset.pane);
    });
    window.addEventListener('resize', () => App.resizeWriting());
    window.addEventListener('blur', () =>
      setTimeout(() => {
        const p = document.activeElement?.closest('[data-pane]');
        if (p && p.dataset.pane !== active) activate(p.dataset.pane);
      }, 0)
    );
  }
  function endDrag() {
    dragView = null;
    drop = null;
    host().classList.remove('docking');
    const el = host().querySelector('.dock-drop');
    if (el) el.hidden = true;
  }
  function reset() {
    for (const id of panes.keys()) release(id);
    root = normalize(App.state.prefs.layout?.root);
    active = find(App.state.prefs.layout?.active) ? App.state.prefs.layout.active : groups()[0].active;
    build();
  }
  function init() {
    const saved = App.state.prefs.layout;
    root = normalize(saved?.root);
    active = find(saved?.active) ? saved.active : groups()[0].active;
    document.getElementById('workspace-tools').innerHTML =
      button('分栏', 'dock-columns', 'columns') +
      button('分行', 'dock-rows', 'rows') +
      button('布局', 'dock-layout', 'layout');
    Object.assign(App.actions, {
      'dock-columns': () => picker('x'),
      'dock-rows': () => picker('y'),
      'dock-layout': layouts,
    });
    bind();
    initialized = true;
    build();
    if (saved?.root && hasLegacyPages(saved.root)) persist();
  }
  return {
    init,
    reset,
    open,
    close,
    split,
    maximize,
    withView,
    normalize,
    groups,
    get active() {
      return scope || active;
    },
    get content() {
      return panes.get(scope || active)?.querySelector('.pane-content');
    },
    get tools() {
      return panes.get(scope || active)?.querySelector('[data-role="view-tools"]');
    },
    get title() {
      return panes.get(scope || active)?.querySelector('[data-role="view-title"]');
    },
    get count() {
      return panes.get(scope || active)?.querySelector('[data-role="view-count"]');
    },
    visible(id) {
      return panes.has(id) && !panes.get(id).hidden;
    },
    get mounted() {
      return [...panes.keys()];
    },
    get ready() {
      return initialized;
    },
  };
})();
