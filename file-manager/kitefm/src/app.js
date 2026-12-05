const T = window.__TAURI__;
const { invoke, convertFileSrc } = T.core;
const appWin = T.window && T.window.getCurrentWindow ? T.window.getCurrentWindow() : null;
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TRASH_PATH = 'kitefm://trash';
const isTrashView = () => S.path === TRASH_PATH;

/* ---------- helpers ---------- */
const KINDS = {
  img: 'png jpg jpeg gif webp svg avif bmp ico', vid: 'mp4 mkv webm avi mov ogv',
  aud: 'mp3 flac ogg wav m4a opus', arc: 'zip tar gz xz zst 7z rar bz2 tgz iso cab arj lzh',
  code: 'rs js ts py c cpp h java json toml yaml yml sh html css md lua go',
  doc: 'pdf doc docx odt txt xls xlsx ods ppt pptx csv',
};
const kindOf = {};
for (const [k, v] of Object.entries(KINDS)) v.split(' ').forEach((e) => (kindOf[e] = k));
const THUMB = new Set('png jpg jpeg gif webp svg bmp'.split(' '));
const PREV_IMG = new Set('png jpg jpeg gif webp svg bmp avif ico'.split(' '));
const PREV_VID = new Set('mp4 webm mov ogv mkv avi'.split(' '));
const VIDEO_MIME = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg', mkv: 'video/x-matroska', avi: 'video/x-msvideo' };
const PREV_AUD = new Set('mp3 flac ogg wav m4a opus'.split(' '));
const extOf = (n) => { const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i + 1).toLowerCase() : ''; };
const parentOf = (p) => p.slice(0, p.lastIndexOf('/')) || '/';
const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1) || '/';
const ARCH = /\.(zip|7z|rar|tar|tar\.(gz|xz|bz2|zst)|tgz|txz|tbz2|tzst|gz|xz|bz2|zst|iso|cab|arj|lzh)$/i;
const isArch = (e) => !e.isDir && ARCH.test(e.name);
const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const dtf = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const fmtDate = (s) => (s ? dtf.format(s * 1000) : '');
const fmtSize = (n) => {
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < 3);
  return n.toFixed(n < 10 ? 1 : 0) + ' ' + u[i];
};
const errorText = (e) => {
  if (typeof e === 'string') return e;
  if (e && typeof e.message === 'string') return e.message;
  return String(e ?? 'Unknown error');
};
const errorHasTag = (e, tag) => {
  const message = errorText(e).replace(/^Error:\s*/i, '').trim();
  return message.startsWith(tag);
};
const errorAfterTag = (e, tag) => {
  const message = errorText(e).replace(/^Error:\s*/i, '').trim();
  return message.startsWith(tag) ? message.slice(tag.length) : message;
};
const friendly = (e) => {
  const m = errorText(e);
  if (/Permission denied/i.test(m)) return 'No permission to access this location';
  if (/No such file/i.test(m)) return 'This location no longer exists';
  return m;
};
let toastT;
function toast(msg, ms = 2800) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  t.classList.remove('in'); void t.offsetWidth; t.classList.add('in');
  clearTimeout(toastT); if (ms) toastT = setTimeout(() => (t.hidden = true), ms);
}
let busyN = 0;
const busy = (d) => { busyN = Math.max(0, busyN + d); $('#busy').classList.toggle('on', busyN > 0); };
const setTitle = (t) => { try { appWin && appWin.setTitle(t).catch(() => {}); } catch { /* ignore */ } };

/* ---------- themes ---------- */
const THEMES = [
  { id: 'system', name: 'System' },
  { id: 'dusk', name: 'Dusk', c: ['#0f1724', '#1a2539', '#ff7a2f'] },
  { id: 'daylight', name: 'Daylight', c: ['#f4f6fb', '#ffffff', '#d9560f'] },
  { id: 'midnight', name: 'Midnight', c: ['#000000', '#141418', '#4cc9f0'] },
  { id: 'nord', name: 'Nord', c: ['#2e3440', '#3b4252', '#88c0d0'] },
  { id: 'dracula', name: 'Dracula', c: ['#282a36', '#343746', '#bd93f9'] },
  { id: 'gruvbox', name: 'Gruvbox', c: ['#282828', '#3c3836', '#fe8019'] },
  { id: 'mocha', name: 'Mocha', c: ['#1e1e2e', '#313244', '#cba6f7'] },
  { id: 'rose', name: 'Rosé', c: ['#191724', '#26233a', '#eb6f92'] },
  { id: 'forest', name: 'Forest', c: ['#14201a', '#1c2c24', '#5fd38d'] },
  { id: 'sakura', name: 'Sakura', c: ['#fbf4f6', '#ffffff', '#d6457a'] },
];
function applyTheme(id) {
  S.theme = id;
  const eff = id === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'daylight' : 'dusk') : id;
  document.documentElement.dataset.theme = eff;
  persist();
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (S.theme === 'system') applyTheme('system'); });

/* ---------- state ---------- */
const saved = JSON.parse(localStorage.getItem('kitefm') || '{}');
// Tabs are persisted separately from the active file list. Each tab keeps its own
// path, back/forward stack, scroll position and selected items.
const cleanStoredPath = (value) => {
  const path = String(value || '').trim();
  return path ? (path.length > 1 ? path.replace(/\/+$/, '') || '/' : path) : '/';
};
let tabs = Array.isArray(saved.tabs) ? saved.tabs.slice(0, 20).filter((tab) => tab && typeof tab.id === 'string' && typeof tab.path === 'string').map((tab) => ({
  id: tab.id, path: cleanStoredPath(tab.path),
  hist: Array.isArray(tab.hist) && tab.hist.length ? tab.hist.map(cleanStoredPath) : [cleanStoredPath(tab.path)],
  hi: Number.isInteger(tab.hi) ? Math.max(0, Math.min(tab.hi, (tab.hist?.length || 1) - 1)) : 0,
  scrolls: tab.scrolls && typeof tab.scrolls === 'object' ? tab.scrolls : {},
  selected: Array.isArray(tab.selected) ? tab.selected.filter((p) => typeof p === 'string') : [],
  currentPath: typeof tab.currentPath === 'string' ? tab.currentPath : null,
  anchorPath: typeof tab.anchorPath === 'string' ? tab.anchorPath : null,
  scrollTop: Math.max(0, Number(tab.scrollTop) || 0),
})) : [];
let activeTabId = typeof saved.activeTabId === 'string' ? saved.activeTabId : null;
let tabCounter = 0;
// One-time UI defaults migration: existing installs get Grid once, then keep the user's choice.
const useGridDefault = Number(saved.uiDefaultsVersion || 0) < 2;
const S = {
  path: '', home: '', all: [], view: [], byPath: new Map(), sel: new Set(), anchor: -1, cur: -1, ver: 0,
  hist: [], hi: -1, hidden: !!saved.hidden, key: saved.key || 'name', dir: saved.dir || 1,
  mode: useGridDefault ? 'grid' : (saved.mode || 'grid'), theme: saved.theme || 'dusk', prefer: saved.prefer || '',
  density: saved.density || 'comfortable', thumbs: saved.thumbs !== false, last: saved.last || '',
  clip: null, searching: false, places: [], unmounted: [], unmountedError: '', trashCount: 0, trashError: '', tools: null, scrolls: {},
};
const persist = () => localStorage.setItem('kitefm', JSON.stringify({
  hidden: S.hidden, key: S.key, dir: S.dir, mode: S.mode, theme: S.theme, prefer: S.prefer,
  density: S.density, thumbs: S.thumbs, last: S.last, uiDefaultsVersion: 2,
  tabs: tabs.slice(0, 20), activeTabId,
}));
// Selection lookups should scale with selected items, not the whole directory.
const sels = () => (S.sel.size ? [...S.sel].map((p) => S.byPath.get(p)).filter(Boolean) : []);
applyTheme(S.theme);

function sortView(source = S.all) {
  const { key, dir } = S;
  S.view = source.slice().sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    let r = 0;
    if (!(a.isDir && b.isDir)) r = key === 'size' ? a.size - b.size : key === 'modified' ? a.modified - b.modified : 0;
    return (r || coll.compare(a.name, b.name)) * dir;
  });
  S.byPath = new Map(S.view.map((entry) => [entry.path, entry]));
}

/* ---------- virtualised rendering ---------- */
const list = $('#list'), holder = $('#holder'), spacer = $('#spacer'), mainEl = $('main');
const mq = document.createElement('div'); mq.id = 'marquee'; spacer.appendChild(mq);
const GRID_W = { compact: 118, comfortable: 140 };
const GRID_H = { compact: 112, comfortable: 132 };
let cols = 1, rowH = 36, rows = 0, raf = 0, rkey = '', editing = false, animateNextRender = false;

function layout() {
  const grid = S.mode === 'grid';
  document.body.classList.toggle('grid', grid);
  document.body.classList.toggle('compact-density', S.density === 'compact');
  document.body.classList.toggle('comfortable-density', S.density !== 'compact');
  const density = S.density === 'compact' ? 'compact' : 'comfortable';
  cols = grid ? Math.max(1, Math.floor((list.clientWidth - 20) / GRID_W[density])) : 1;
  rowH = grid ? GRID_H[density] : density === 'compact' ? 30 : 38;
  rows = Math.ceil(S.view.length / cols);
  spacer.style.height = rows * rowH + 'px';
  holder.style.gridTemplateColumns = `repeat(${cols},1fr)`;
  holder.style.gridAutoRows = rowH + 'px';
  S.ver++;
  render(); status();
}

function item(i) {
  const e = S.view[i];
  const ext = extOf(e.name);
  const kind = e.isDir ? '' : kindOf[ext] || '';
  const sym = e.isDir ? 'folder' : kind ? `f-${kind}` : 'file';
  const thumb = !isTrashView() && S.mode === 'grid' && S.thumbs && !e.isDir && THUMB.has(ext) && e.size > 0 && e.size < 8e6;
  const icon = `<svg class="ic${e.isDir ? ' dir' : ''}" data-k="${kind}"><use href="#${sym}"/></svg>`;
  // A thumbnail is the file's visual. Do not place the generic file icon
  // underneath it (transparent PNGs used to reveal the icon through the image).
  const ico = thumb
    ? `<span class="ico tn" draggable="true"><img src="${convertFileSrc(e.path)}" loading="lazy" decoding="async" draggable="false" alt=""></span>`
    : `<span class="ico" draggable="true">${icon}</span>`;
  const secondary = isTrashView() ? `<small title="${esc(e.originalPath || '')}">${esc(e.originalPath || 'Original location unavailable')}</small>` : S.searching ? `<small>${esc(parentOf(e.path))}</small>` : '';
  return `<div class="it${S.sel.has(e.path) ? ' sel' : ''}${i === S.cur ? ' cur' : ''}" data-i="${i}" data-path="${esc(e.path)}">${ico}` +
    `<span class="nm" draggable="true">${esc(e.name)}${secondary}</span>` +
    `<span class="sz">${e.isDir ? '' : fmtSize(e.size)}</span><span class="dt">${fmtDate(e.modified)}</span></div>`;
}

function render(syncClasses = true) {
  if (!S.view.length) {
    holder.style.transform = 'none';
    const emptyKey = `empty:${S.searching ? 'search' : 'folder'}`;
    // Keep the empty-state DOM stable: rebuilding it on every pointer/click
    // used to restart its fade animation and make the folder icon flicker.
    if (rkey !== emptyKey) {
      const emptyLabel = S.searching ? 'No matches' : isTrashView() ? 'Trash is empty' : 'This folder is empty';
      const emptyIcon = isTrashView() ? '#i-trash' : '#folder';
      holder.innerHTML = `<div class="empty" aria-live="polite"><svg class="ic dir" aria-hidden="true"><use href="${emptyIcon}"/></svg><p>${emptyLabel}</p>${isTrashView() && !S.searching ? '<small>Your removed files will appear here.</small>' : ''}</div>`;
      rkey = emptyKey;
    }
    return false;
  }
  const top = list.scrollTop;
  const r0 = Math.max(0, Math.floor(top / rowH) - 4);
  const r1 = Math.min(rows, Math.ceil((top + list.clientHeight) / rowH) + 4);
  const end = Math.min(S.view.length, r1 * cols);
  const key = `${S.ver}|${r0}|${end}`;
  if (key === rkey) {
    // Normal renders sync selection classes; the marquee frame path skips
    // this full-child pass because it already updates only changed tiles.
    if (syncClasses) {
      for (const el of holder.children) {
        const i = +el.dataset.i, e = S.view[i];
        if (!e) continue;
        el.classList.toggle('sel', S.sel.has(e.path));
        el.classList.toggle('cur', i === S.cur);
      }
    }
    return false;
  }
  rkey = key;
  holder.style.transform = `translateY(${r0 * rowH}px)`;
  let h = '';
  for (let i = r0 * cols; i < end; i++) h += item(i);
  holder.innerHTML = h;
  if (animateNextRender && !reduce) {
    animateNextRender = false;
    [...holder.children].forEach((el, n) => {
      if (!el.classList.contains('it')) return;
      el.classList.add('entering');
      el.style.animationDelay = `${Math.min(n * 18, 360)}ms`;
      el.addEventListener('animationend', () => { el.classList.remove('entering'); el.style.animationDelay = ''; }, { once: true });
    });
  } else animateNextRender = false;
  return true;
}
holder.addEventListener('error', (event) => {
  const img = event.target;
  if (img.tagName !== 'IMG' || !img.closest('.tn')) return;
  const tile = img.closest('.it');
  const entry = tile ? S.view[Number(tile.dataset.i)] : null;
  if (!entry) { img.remove(); return; }
  const ext = extOf(entry.name);
  const kind = kindOf[ext] || '';
  const sym = kind ? `f-${kind}` : 'file';
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('class', `ic${entry.isDir ? ' dir' : ''}`);
  if (kind) icon.dataset.k = kind;
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#${sym}`);
  icon.append(use);
  const box = img.parentElement;
  img.remove();
  box.classList.remove('tn');
  box.append(icon);
}, true);

let tabScrollPersistTimer = 0;
list.addEventListener('scroll', () => {
  const tab = suppressTabScrollSync ? null : activeTab();
  if (tab && S.path) { tab.scrollTop = list.scrollTop; tab.scrolls[S.path] = list.scrollTop; }
  if (!suppressTabScrollSync) {
    if (tabScrollPersistTimer) clearTimeout(tabScrollPersistTimer);
    tabScrollPersistTimer = setTimeout(() => { tabScrollPersistTimer = 0; persist(); }, 420);
  }
  if (drag && drag.active) { scheduleMarquee(); return; }
  if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); mainEl.classList.toggle('scrolled', list.scrollTop > 4); });
}, { passive: true });
new ResizeObserver(() => {
  // Cached marquee geometry is based on the current viewport and column count.
  // Cancel an active drag if the window/layout changes rather than applying
  // stale bounds or jumping the selection under the pointer.
  if (drag) { pendingCollapse = -1; stopMarquee(); }
  layout();
}).observe(list);

function ensureVisible(i) {
  const y = Math.floor(i / cols) * rowH;
  if (y < list.scrollTop) list.scrollTop = y;
  else if (y + rowH > list.scrollTop + list.clientHeight) list.scrollTop = y + rowH - list.clientHeight;
}

function status() {
  const n = S.view.length, sel = sels();
  $('#sl').textContent = isTrashView() ? `${n} item${n === 1 ? '' : 's'}${S.searching ? ' found' : ''} in Trash` : `${n} item${n === 1 ? '' : 's'}${S.searching ? ' found' : ''}`;
  const bytes = sel.reduce((a, e) => a + e.size, 0);
  $('#sr').textContent = sel.length ? `${sel.length} selected${bytes ? ', ' + fmtSize(bytes) : ''}` : '';
  actions(sel);
}

function actions(s = sels()) {
  const has = s.length > 0;
  const inTrash = isTrashView();
  for (const id of ['a-newf', 'a-newfile', 'a-cut', 'a-copy', 'a-paste', 'a-rename', 'a-trash', 'a-compress']) {
    const el = $('#' + id);
    if (el) el.hidden = inTrash;
  }
  $('#a-extract').hidden = inTrash || !(has && s.every(isArch));
  for (const id of ['a-restore', 'a-delete-permanent', 'a-empty-trash']) $('#' + id).hidden = !inTrash;
  $('#a-cut').disabled = $('#a-copy').disabled = $('#a-trash').disabled = !has || inTrash;
  $('#a-rename').disabled = s.length !== 1 || inTrash;
  $('#a-paste').disabled = !S.clip || inTrash;
  $('#a-compress').disabled = !has || S.searching || inTrash;
  $('#a-restore').disabled = !has;
  $('#a-delete-permanent').disabled = !has;
  $('#a-empty-trash').disabled = S.trashCount === 0;
}

function chrome() {
  $('#back').disabled = S.hi <= 0;
  $('#fwd').disabled = S.hi >= S.hist.length - 1;
  $('#up').disabled = S.path === '/' || isTrashView();
  $('#viewbtn use').setAttribute('href', S.mode === 'grid' ? '#i-list' : '#i-grid');
  const modifiedColumn = $('#cols span[data-k="modified"]');
  if (modifiedColumn) modifiedColumn.textContent = isTrashView() ? 'Deleted' : 'Modified';
  $$('#cols span').forEach((s) => {
    s.classList.toggle('on', s.dataset.k === S.key);
    s.dataset.d = S.dir > 0 ? '▲' : '▼';
  });
}

function crumbs() {
  if (isTrashView()) {
    $('#crumbs').innerHTML = '<a data-trash-root="1">Trash</a>';
    return;
  }
  let acc = '';
  const h = ['<a data-p="/">/</a>'];
  S.path.split('/').filter(Boolean).forEach((p, i, a) => {
    acc += '/' + p;
    h.push(`<a data-p="${esc(acc)}">${esc(p)}</a>`);
    if (i < a.length - 1) h.push('<i>›</i>');
  });
  $('#crumbs').innerHTML = h.join('');
}


/* ---------- folder tabs ---------- */
const activeTab = () => tabs.find((tab) => tab.id === activeTabId) || null;
const makeTab = (path) => ({
  id: `tab-${Date.now().toString(36)}-${++tabCounter}`,
  path: cleanStoredPath(path), hist: [cleanStoredPath(path)], hi: 0,
  scrolls: {}, selected: [], currentPath: null, anchorPath: null, scrollTop: 0,
});
function captureActiveTab() {
  const tab = activeTab();
  if (!tab || !S.path) return;
  S.scrolls[S.path] = list.scrollTop;
  tab.path = S.path;
  tab.hist = S.hist.slice();
  tab.hi = Math.max(0, S.hi);
  tab.scrolls = { ...S.scrolls };
  tab.selected = [...S.sel];
  tab.currentPath = S.cur >= 0 ? S.view[S.cur]?.path || null : null;
  tab.anchorPath = S.anchor >= 0 ? S.view[S.anchor]?.path || null : null;
  tab.scrollTop = list.scrollTop;
}
function syncActiveTab() {
  const tab = activeTab();
  if (!tab || !S.path) return;
  tab.path = S.path;
  tab.hist = S.hist.length ? S.hist.slice() : [S.path];
  tab.hi = Math.max(0, S.hi);
  tab.scrolls = { ...S.scrolls, [S.path]: list.scrollTop };
  tab.selected = [...S.sel];
  tab.currentPath = S.cur >= 0 ? S.view[S.cur]?.path || null : null;
  tab.anchorPath = S.anchor >= 0 ? S.view[S.anchor]?.path || null : null;
  tab.scrollTop = list.scrollTop;
  renderTabs();
  persist();
}
// Keep tab DOM nodes alive between renders. Replacing tabList.innerHTML on every
// activation restarted the .fm-tab entrance animation for every tab, making the
// entire strip appear to disappear and reappear on each folder switch.
const tabElements = new Map();
function createTabElement(tab) {
  const element = document.createElement('div');
  element.className = 'fm-tab';
  element.dataset.tab = tab.id;

  const main = document.createElement('button');
  main.className = 'fm-tab-main';
  main.type = 'button';
  main.setAttribute('role', 'tab');
  main.dataset.activateTab = tab.id;
  main.innerHTML = '<svg aria-hidden="true"><use href="#i-folder"/></svg><span class="fm-tab-name"></span>';

  const close = document.createElement('button');
  close.className = 'fm-tab-close';
  close.type = 'button';
  close.dataset.closeTab = tab.id;
  close.innerHTML = '<svg><use href="#i-x"/></svg>';

  element.append(main, close);
  tabElements.set(tab.id, element);
  return element;
}
function updateTabElement(element, tab, active) {
  const name = baseOf(tab.path) || '/';
  const main = element.querySelector('.fm-tab-main');
  const label = element.querySelector('.fm-tab-name');
  const close = element.querySelector('.fm-tab-close');

  if (element.title !== tab.path) element.title = tab.path;
  if (label.textContent !== name) label.textContent = name;
  if (element.classList.contains('active') !== active) element.classList.toggle('active', active);
  if (main.getAttribute('aria-selected') !== String(active)) main.setAttribute('aria-selected', String(active));
  const closeTitle = `Close ${name} tab`;
  if (close.title !== closeTitle) close.title = closeTitle;
  if (close.getAttribute('aria-label') !== closeTitle) close.setAttribute('aria-label', closeTitle);
}
function renderTabs() {
  const host = $('#tabList');
  if (!host) return;

  const wanted = new Set(tabs.map((tab) => tab.id));
  for (const [id, element] of tabElements) {
    if (!wanted.has(id)) {
      element.remove();
      tabElements.delete(id);
    }
  }

  // Reconcile in place. Existing nodes are neither recreated nor re-animated;
  // only newly opened tabs get the one-time .fm-tab entrance animation.
  let cursor = host.firstElementChild;
  for (const tab of tabs) {
    const element = tabElements.get(tab.id) || createTabElement(tab);
    updateTabElement(element, tab, tab.id === activeTabId);
    if (element !== cursor) host.insertBefore(element, cursor);
    cursor = element.nextElementSibling;
  }

  const add = $('#newTab');
  add.disabled = tabs.length >= 20;
  add.title = tabs.length >= 20 ? 'Maximum 20 tabs' : 'New tab (Ctrl+T)';
}
let tabSwitchSeq = 0;
let pendingTabId = null;
let tabScrollRestoreSeq = 0;
let suppressTabScrollSync = false;
async function activateTab(id, capture = true) {
  const target = tabs.find((tab) => tab.id === id);
  if (!target) return false;
  if (target.id === activeTabId) {
    // Clicking the currently active tab cancels an in-flight switch to another tab.
    if (pendingTabId) { ++tabSwitchSeq; ++navigationSeq; pendingTabId = null; suppressTabScrollSync = false; ++tabScrollRestoreSeq; }
    return true;
  }
  if (capture) captureActiveTab();
  const seq = ++tabSwitchSeq;
  pendingTabId = target.id;
  const ok = await go(target.path, false, { force: true, skipTabCapture: true, skipTabSync: true, restoreTab: target });
  if (!ok || seq !== tabSwitchSeq || !tabs.some((tab) => tab.id === target.id)) {
    if (seq === tabSwitchSeq && pendingTabId === target.id) { pendingTabId = null; suppressTabScrollSync = false; ++tabScrollRestoreSeq; }
    return false;
  }
  activeTabId = target.id;
  pendingTabId = null;
  syncActiveTab();
  chrome();
  list.focus();
  return true;
}
async function createTab(path = S.path || S.home || '/') {
  if (tabs.length >= 20) { toast('KiteFM supports up to 20 tabs', 2500); return false; }
  captureActiveTab();
  const tab = makeTab(path);
  tabs.push(tab);
  renderTabs();
  persist();
  return activateTab(tab.id, false);
}
async function closeTab(id = activeTabId) {
  if (tabs.length <= 1) { toast('Keep at least one folder tab open', 2200); return; }
  const index = tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return;
  const wasActive = id === activeTabId;
  if (wasActive) captureActiveTab();
  tabs.splice(index, 1);
  if (!wasActive) { renderTabs(); persist(); return; }
  const next = tabs[Math.min(index, tabs.length - 1)];
  renderTabs();
  await activateTab(next.id, false);
}
function cycleTab(direction) {
  if (tabs.length < 2) return;
  const index = tabs.findIndex((tab) => tab.id === activeTabId);
  const next = (index + direction + tabs.length) % tabs.length;
  activateTab(tabs[next].id);
}
$('#tabList').addEventListener('click', (event) => {
  const close = event.target.closest('[data-close-tab]');
  if (close) { event.stopPropagation(); closeTab(close.dataset.closeTab); return; }
  const activate = event.target.closest('[data-activate-tab]');
  if (activate) activateTab(activate.dataset.activateTab);
});
$('#tabList').addEventListener('auxclick', (event) => {
  if (event.button !== 1) return;
  const tab = event.target.closest('.fm-tab');
  if (tab) { event.preventDefault(); closeTab(tab.dataset.tab); }
});
$('#newTab').addEventListener('click', () => createTab());

/* ---------- navigation ---------- */
// Navigation, live reloads and search requests must not invalidate one another.
// Previously they all shared S.token: a notify/fs-changed reload could cancel a
// folder open while list_dir was still in flight, making folders appear unresponsive.
let navigationSeq = 0;
let reloadSeq = 0;
let searchSeq = 0;
let lastItemClick = { path: '', at: 0 };
const navigationRequests = new Map();
const normalizeUiPath = (value) => {
  const path = String(value || '').trim();
  if (!path) return '';
  return path.length > 1 ? path.replace(/\/+$/, '') || '/' : path;
};
function mapTrashEntries(items) {
  return (Array.isArray(items) ? items : []).map((item) => ({
    name: item.name,
    path: `kitefm-trash://${encodeURIComponent(item.id)}`,
    isDir: !!item.isDir,
    isLink: false,
    hidden: false,
    size: Number(item.size) || 0,
    modified: Number(item.timeDeleted) || 0,
    trashId: item.id,
    originalPath: item.originalPath || '',
  }));
}
async function loadPathEntries(path, showHidden = S.hidden) {
  if (path === TRASH_PATH) {
    const items = await invoke('list_trash');
    S.trashCount = items.length;
    const badge = $('#trashCount'); if (badge) badge.textContent = String(S.trashCount);
    return mapTrashEntries(items);
  }
  return invoke('list_dir', { path, showHidden });
}
async function go(path, push = true, opts = {}) {
  path = normalizeUiPath(path);
  if (!path) return false;

  if (path === S.path && !S.searching && !opts.force && !opts.select && navigationRequests.size === 0) return true;
  if (!opts.skipTabCapture && pendingTabId) { pendingTabId = null; ++tabSwitchSeq; suppressTabScrollSync = false; ++tabScrollRestoreSeq; }
  const pending = navigationRequests.get(path);
  if (!opts.restoreTab && pending && pending.seq === navigationSeq) return pending.promise;
  if (!opts.skipTabCapture) captureActiveTab();

  const seq = ++navigationSeq;
  ++reloadSeq; // Any old reload belongs to the previous visible directory.
  ++searchSeq; // Search results from the previous navigation must be discarded.
  lastItemClick = { path: '', at: 0 };

  const request = (async () => {
    let slow = setTimeout(() => { busy(1); slow = null; }, 120);
    try {
      const all = await loadPathEntries(path, S.hidden);
      if (seq !== navigationSeq) return false;
      if (S.path) S.scrolls[S.path] = list.scrollTop;
      S.path = path; S.last = path; S.all = all; S.searching = false;
      animateNextRender = !opts.restoreTab;
      $('#search').value = '';
      if (opts.restoreTab) {
        S.hist = Array.isArray(opts.restoreTab.hist) && opts.restoreTab.hist.length ? opts.restoreTab.hist.slice() : [path];
        S.hi = Math.max(0, Math.min(Number(opts.restoreTab.hi) || 0, S.hist.length - 1));
        S.scrolls = { ...(opts.restoreTab.scrolls || {}) };
      } else if (push) {
        S.hist = S.hist.slice(0, S.hi + 1);
        S.hist.push(path);
        S.hi = S.hist.length - 1;
      } else if (Number.isInteger(opts.historyIndex)) {
        S.hi = Math.max(0, Math.min(opts.historyIndex, S.hist.length - 1));
      }
      S.sel.clear(); S.cur = -1; S.anchor = -1;
      sortView();
      if (opts.restoreTab) {
        const valid = new Set(S.view.map((entry) => entry.path));
        for (const selectedPath of (opts.restoreTab.selected || [])) if (valid.has(selectedPath)) S.sel.add(selectedPath);
        S.cur = opts.restoreTab.currentPath ? S.view.findIndex((entry) => entry.path === opts.restoreTab.currentPath) : -1;
        S.anchor = opts.restoreTab.anchorPath ? S.view.findIndex((entry) => entry.path === opts.restoreTab.anchorPath) : -1;
      }
      if (opts.select) {
        const idx = S.view.findIndex((e) => e.path === opts.select[0]);
        if (idx >= 0) { S.sel.add(opts.select[0]); S.cur = idx; S.anchor = idx; }
      }
      layout();
      const restoreScroll = opts.restoreTab ? Math.max(0, Number(opts.restoreTab.scrollTop) || 0) : (push ? 0 : (S.scrolls[path] || 0));
      if (opts.restoreTab) {
        suppressTabScrollSync = true;
        const restoreSeq = ++tabScrollRestoreSeq;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (restoreSeq === tabScrollRestoreSeq) suppressTabScrollSync = false;
        }));
      }
      list.scrollTop = restoreScroll;
      if (S.cur >= 0) ensureVisible(S.cur);
      render(); crumbs(); chrome(); markSide();
      if (!opts.skipTabSync) syncActiveTab();
      document.body.classList.toggle('trash-view', path === TRASH_PATH);
      $('#trashBanner').hidden = path !== TRASH_PATH;
      setTitle(`${path === TRASH_PATH ? 'Trash' : baseOf(path)} - KiteFM`);
      // The Trash is a virtual system view, not a filesystem directory.
      // Watch only real directories so the watcher never receives virtual URIs.
      if (path !== TRASH_PATH) invoke('watch_dir', { path }).catch((error) => console.warn('KiteFM: directory watch unavailable:', error));
      if (path === TRASH_PATH) {
        const countLabel = `${all.length} item${all.length === 1 ? '' : 's'}`;
        $('#trashBannerCount').textContent = countLabel;
      }
      if (!reduce && !opts.restoreTab && typeof spacer.animate === 'function') spacer.animate(
        [{ opacity: .72, transform: 'translate3d(0,8px,0)' }, { opacity: 1, transform: 'translate3d(0,0,0)' }],
        { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' }
      );
      return true;
    } catch (e) {
      if (seq === navigationSeq) toast(friendly(e), 4000);
      return false;
    } finally {
      if (slow === null) busy(-1); else clearTimeout(slow);
    }
  })();
  navigationRequests.set(path, { promise: request, seq });
  try { return await request; }
  finally {
    const current = navigationRequests.get(path);
    if (current && current.promise === request) navigationRequests.delete(path);
  }
}

const sameList = (a, b) => {
  if (a.length !== b.length) return false;
  const previous = new Map(a.map((entry) => [entry.path, entry]));
  return b.every((entry) => {
    const old = previous.get(entry.path);
    return !!old && old.size === entry.size && old.modified === entry.modified &&
      old.isDir === entry.isDir && old.isLink === entry.isLink && old.hidden === entry.hidden &&
      old.trashId === entry.trashId && old.originalPath === entry.originalPath;
  });
};

async function reload(select) {
  const trashSearch = isTrashView() && S.searching;
  if (S.searching && !trashSearch) return runSearch();
  const seq = ++reloadSeq;
  const path = S.path;
  const oldSelected = [...S.sel];
  const oldCurrentPath = S.cur >= 0 ? S.view[S.cur]?.path : null;
  const oldAnchorPath = S.anchor >= 0 ? S.view[S.anchor]?.path : null;
  try {
    const all = await loadPathEntries(path, S.hidden);
    // A reload is valid only for the path it originally requested. It must not
    // supersede navigation; it simply becomes irrelevant if the path changed.
    if (seq !== reloadSeq || path !== S.path || (S.searching && !isTrashView())) return;
    const query = isTrashView() ? $('#search').value.trim().toLocaleLowerCase() : '';
    if (!select && path !== TRASH_PATH && sameList(S.all, all)) return;
    // Trash's visible list is always a derived view (all entries or the current
    // search filter). Reapply it even when the underlying Trash contents match,
    // so clearing a search restores entries that were previously filtered out.
    S.all = all;
    S.searching = !!query;
    const display = query
      ? all.filter((entry) => `${entry.name} ${entry.originalPath || ''}`.toLocaleLowerCase().includes(query))
      : all;
    sortView(display);
    const keep = select || oldSelected;
    const paths = new Set(S.view.map((entry) => entry.path));
    S.sel = new Set(keep.filter((itemPath) => paths.has(itemPath)));
    const focusPath = select?.[0] || oldCurrentPath;
    S.cur = focusPath ? S.view.findIndex((entry) => entry.path === focusPath) : -1;
    const anchorPath = select?.[0] || oldAnchorPath;
    S.anchor = anchorPath ? S.view.findIndex((entry) => entry.path === anchorPath) : -1;
    layout();
    if (S.cur >= 0) ensureVisible(S.cur);
    const tab = activeTab();
    if (tab && isTrashView()) { tab.search = $('#search').value.trim(); tab.searching = !!tab.search; }
    syncActiveTab();
  } catch (e) {
    if (seq === reloadSeq && path === S.path) toast(friendly(e), 4000);
  }
}

const up = () => { if (S.path !== '/' && !isTrashView()) go(parentOf(S.path), true, { select: [S.path] }); };
const hist = (d) => { const j = S.hi + d; if (j < 0 || j >= S.hist.length) return; go(S.hist[j], false, { historyIndex: j }); };
const open = (e) => { if (!e) return; if (e.trashId) { restoreTrash([e], true); return; } if (e.isDir) { if (normalizeUiPath(e.path) !== S.path) go(e.path); } else invoke('open_path', { path: e.path }).catch((x) => toast(friendly(x), 4000)); };

if (T.event && T.event.listen) {
  T.event.listen('fs-changed', () => {
    if ((drag && drag.active) || dragPaths || S.searching || editing || document.querySelector('dialog[open]') || !$('#quick').hidden) return;
    reload();
  });
}

/* ---------- sidebar ---------- */
async function side() {
  const [pl, dr, un, trashResult] = await Promise.all([
    invoke('places'),
    invoke('drives'),
    invoke('unmounted_drives')
      .then((drives) => ({ drives, error: '' }))
      .catch((error) => ({ drives: [], error: String(error) })),
    invoke('list_trash')
      .then((items) => ({ items, error: '' }))
      .catch((error) => ({ items: [], error: String(error) })),
  ]);
  S.places = [...pl, ...dr];
  S.unmounted = un.drives;
  S.unmountedError = un.error;
  S.trashCount = trashResult.items.length;
  S.trashError = trashResult.error;
  S.home = (pl[0] && pl[0].path) || '/';
  $('#places').innerHTML = pl.map((p) => `<a data-p="${esc(p.path)}"><svg><use href="#i-${p.icon}"/></svg>${esc(p.name)}</a>`).join('') +
    `<a id="trashPlace" data-trash="1" title="${S.trashError ? `Trash scan failed: ${esc(friendly(S.trashError))}` : 'Open Trash'}"><svg><use href="#i-trash"/></svg><span>Trash</span><span id="trashCount" class="place-count">${S.trashCount}</span></a>`;
  $('#drives').innerHTML = dr.map((d) => {
    const pct = d.total ? Math.round(((d.total - d.free) / d.total) * 100) : 0;
    const unmountTitle = d.canUnmount ? 'Right-click to unmount' : 'System volume is protected';
    return `<a data-p="${esc(d.path)}" data-device="${esc(d.device || '')}" data-unmount="${d.canUnmount ? '1' : '0'}" title="${fmtSize(d.free)} free of ${fmtSize(d.total)} · ${unmountTitle}"><svg><use href="#i-drive"/></svg><span class="drive-name">${esc(d.name)}</span><span class="bar"><b style="width:${pct}%"></b></span></a>`;
  }).join('');
  const unmounted = Array.isArray(S.unmounted) ? S.unmounted : [];
  $('#unmounted').innerHTML = unmounted.length ? unmounted.map((d) =>
    `<a class="unmounted-drive" data-mount="${esc(d.path)}" title="${esc(d.path)} · ${esc(d.filesystem)} · Click to mount and open"><svg><use href="#i-drive"/></svg><span class="unmounted-label"><b>${esc(d.name)}</b><small>${fmtSize(d.size)} · ${esc(d.filesystem)}</small></span><span class="mount-mark" aria-hidden="true">↥</span></a>`
  ).join('') : `<div class="drive-empty">${S.unmountedError ? `Scan failed: ${esc(friendly(S.unmountedError))}` : 'No mountable volumes found'}</div>`;
  if (isTrashView()) $('#trashBannerCount').textContent = `${S.trashCount} item${S.trashCount === 1 ? '' : 's'}`;
  markSide();
}
function markSide() {
  let best = null;
  for (const p of S.places) if ((S.path === p.path || S.path.startsWith(p.path === '/' ? '/' : p.path + '/')) && (!best || p.path.length > best.path.length)) best = p;
  $$('#side a').forEach((a) => a.classList.toggle('on', !!best && a.dataset.p === best.path));
  $('#trashPlace')?.classList.toggle('on', isTrashView());
}
let drivePasswordResolve = null;
function askDrivePassword(path, action = 'Mount', error = '') {
  return new Promise((resolve) => {
    drivePasswordResolve = resolve;
    $('#mountAuthTitle').textContent = 'Administrator permission';
    $('#mountAuthDrive').textContent = baseOf(path);
    $('#mountAuthDescription').textContent = `${action}ing this drive requires administrator permission.`;
    $('#mountAuthSubmit').textContent = `${action} drive`;
    $('#mountAuthError').textContent = error;
    $('#mountAuthError').hidden = !error;
    $('#mountPassword').value = '';
    if (!$('#mountAuth').open) $('#mountAuth').showModal();
    requestAnimationFrame(() => $('#mountPassword').focus());
  });
}
function finishDrivePassword(password) {
  const resolve = drivePasswordResolve;
  drivePasswordResolve = null;
  if ($('#mountAuth').open) $('#mountAuth').close();
  $('#mountPassword').value = '';
  if (resolve) resolve(password);
}
$('#mountAuthForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const password = $('#mountPassword').value;
  if (!password) {
    $('#mountAuthError').textContent = 'Please enter your Linux account password.';
    $('#mountAuthError').hidden = false;
    $('#mountPassword').focus();
    return;
  }
  finishDrivePassword(password);
});
$('#mountAuthCancel').addEventListener('click', () => finishDrivePassword(null));
$('#mountAuthClose').addEventListener('click', () => finishDrivePassword(null));
$('#mountAuth').addEventListener('cancel', (e) => {
  e.preventDefault();
  finishDrivePassword(null);
});
$('#mountAuth').addEventListener('click', (e) => {
  if (e.target === $('#mountAuth')) finishDrivePassword(null);
});

async function mountVolume(path) {
  busy(1);
  toast('Mounting drive…', 0);
  try {
    let mountPath = '';
    try {
      mountPath = await invoke('mount_drive', { path });
    } catch (e) {
      if (!errorHasTag(e, 'AUTH_REQUIRED:')) throw e;
      $('#toast').hidden = true;
      let password = await askDrivePassword(path, 'Mount');
      while (password !== null) {
        try {
          mountPath = await invoke('mount_drive_with_password', { path, password });
          password = null;
        } catch (mountError) {
          if (errorHasTag(mountError, 'PASSWORD_INVALID:')) {
            password = await askDrivePassword(path, 'Mount', errorAfterTag(mountError, 'PASSWORD_INVALID:'));
          } else {
            throw mountError;
          }
        }
      }
      if (!mountPath) {
        toast('Mount cancelled');
        return;
      }
    }
    await side();
    await go(mountPath);
    toast(`Mounted ${baseOf(mountPath)}`);
  } catch (e) {
    await side().catch(() => {});
    toast(friendly(e), 5000);
  } finally {
    busy(-1);
  }
}

async function unmountVolume(drive) {
  if (!drive || !drive.device || !drive.canUnmount) {
    toast('KiteFM protects the system drive from unmounting.', 4000);
    return;
  }
  busy(1);
  toast(`Unmounting ${drive.name}…`, 0);
  try {
    let unmounted = false;
    try {
      await invoke('unmount_drive', { path: drive.device });
      unmounted = true;
    } catch (error) {
      if (!errorHasTag(error, 'AUTH_REQUIRED:')) throw error;
      $('#toast').hidden = true;
      let password = await askDrivePassword(drive.device, 'Unmount');
      while (password !== null && !unmounted) {
        try {
          await invoke('unmount_drive_with_password', { path: drive.device, password });
          unmounted = true;
          password = null;
        } catch (unmountError) {
          if (errorHasTag(unmountError, 'PASSWORD_INVALID:')) {
            password = await askDrivePassword(drive.device, 'Unmount', errorAfterTag(unmountError, 'PASSWORD_INVALID:'));
          } else {
            throw unmountError;
          }
        }
      }
    }
    if (!unmounted) { toast('Unmount cancelled'); return; }
    const wasInside = S.path === drive.path || S.path.startsWith(drive.path.replace(/\/$/, '') + '/');
    await side();
    if (wasInside) await go(S.home || '/');
    toast(`Unmounted ${drive.name}`);
  } catch (error) {
    await side().catch(() => {});
    toast(friendly(error), 5000);
  } finally {
    busy(-1);
  }
}
$('#side').addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (!a) return;
  if (a.dataset.mount) mountVolume(a.dataset.mount);
  else if (a.dataset.trash) go(TRASH_PATH);
  else if (a.dataset.p) go(a.dataset.p);
});
$('#drives').addEventListener('contextmenu', (e) => {
  const a = e.target.closest('a[data-p]');
  if (!a) return;
  e.preventDefault();
  e.stopPropagation();
  const drive = S.places.find((item) => item.path === a.dataset.p && item.device);
  const canUnmount = !!drive && drive.canUnmount && !!drive.device;
  menu(e.clientX, e.clientY, [
    { label: 'Open drive', ic: 'i-open', fn: () => go(a.dataset.p) },
    { label: 'Properties', ic: 'i-info', fn: () => showProperties({ path: a.dataset.p, name: drive?.name || a.textContent.trim(), isDir: true }) },
    '-',
    { label: 'Unmount drive', ic: 'i-drive', fn: () => unmountVolume(drive), off: !canUnmount, key: canUnmount ? '' : 'system protected' },
  ]);
});
$('#refreshDrives').addEventListener('click', async () => {
  const btn = $('#refreshDrives');
  btn.classList.add('spinning');
  try { await side(); toast('Drive list refreshed'); }
  catch (e) { toast(friendly(e), 4500); }
  finally { btn.classList.remove('spinning'); }
});

/* ---------- selection: stable pointer-based rubber band ---------- */
function select(i, e = {}) {
  if (i < 0 || i >= S.view.length) return;
  const p = S.view[i].path;
  if (e.shiftKey && S.anchor >= 0) {
    const a = Math.min(S.anchor, i), b = Math.max(S.anchor, i);
    if (!(e.ctrlKey || e.metaKey)) S.sel.clear();
    for (let k = a; k <= b; k++) S.sel.add(S.view[k].path);
  } else if (e.ctrlKey || e.metaKey) {
    S.sel.has(p) ? S.sel.delete(p) : S.sel.add(p);
    S.anchor = i;
  } else {
    S.sel.clear(); S.sel.add(p); S.anchor = i;
  }
  S.cur = i;
  render(); status();
}
const moveTo = (i, shift) => {
  if (!S.view.length) return;
  i = Math.max(0, Math.min(S.view.length - 1, i));
  select(i, { shiftKey: shift }); ensureVisible(i);
};

let drag = null, mouse = { x: 0, y: 0 }, marqueeFrame = 0, pendingCollapse = -1, suppressItemClickUntil = 0;
const contentPt = (e) => {
  const r = list.getBoundingClientRect();
  return { x: e.clientX - r.left + list.scrollLeft, y: e.clientY - r.top + list.scrollTop };
};
function cacheMarqueeTiles() {
  if (!drag) return;
  const r = drag.listRect;
  const byIndex = drag.tileByIndex;
  const byPath = drag.tileByPath;
  const rowsByIndex = drag.rowsByIndex;
  const sortedRows = drag.rows;

  for (const el of holder.querySelectorAll('.it')) {
    const index = Number(el.dataset.i);
    const entry = S.view[index];
    if (!entry) continue;

    let tile = byIndex.get(index);
    if (!tile) {
      // Geometry is measured only once for a logical tile during one drag.
      // Virtual scrolling recreates DOM nodes, but their content-space bounds
      // stay the same, so later renders only refresh the element reference.
      const rect = el.getBoundingClientRect();
      tile = {
        index, path: entry.path, el,
        left: rect.left - r.left + list.scrollLeft,
        right: rect.right - r.left + list.scrollLeft,
        top: rect.top - r.top + list.scrollTop,
        bottom: rect.bottom - r.top + list.scrollTop,
      };
      byIndex.set(index, tile);
      byPath.set(tile.path, tile);

      const rowIndex = Math.floor(index / cols);
      let row = rowsByIndex.get(rowIndex);
      if (!row) {
        row = { rowIndex, top: tile.top, bottom: tile.bottom, tiles: [] };
        rowsByIndex.set(rowIndex, row);
        // Insert new rows in sorted order. Do not sort every previously visited
        // row on each auto-scroll tick (the old code became quadratic on long drags).
        let lo = 0, hi = sortedRows.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (sortedRows[mid].rowIndex < rowIndex) lo = mid + 1;
          else hi = mid;
        }
        sortedRows.splice(lo, 0, row);
      }
      row.tiles.push(tile); // holder children are already in index/column order.
    } else {
      tile.el = el;
    }

    // Re-apply selection on DOM nodes recreated by virtualization.
    el.classList.toggle('sel', drag.base.has(entry.path) || drag.hitPaths.has(entry.path));
  }
}
function updateMarquee() {
  marqueeFrame = 0;
  if (!drag || !drag.active) return;

  const r = drag.listRect;
  const edge = 34;
  const oldScrollTop = list.scrollTop;
  if (mouse.y < r.top + edge && list.scrollTop > 0) {
    list.scrollTop -= Math.max(2, Math.min(18, Math.ceil((r.top + edge - mouse.y) / 4)));
  } else if (mouse.y > r.bottom - edge && list.scrollTop < list.scrollHeight - list.clientHeight) {
    list.scrollTop += Math.max(2, Math.min(18, Math.ceil((mouse.y - (r.bottom - edge)) / 4)));
  }
  // The list is virtualized. Refresh DOM tiles and cached bounds only when
  // scrolling crosses into a new virtual row range; same-range frames keep
  // all cached content-space coordinates valid.
  if (list.scrollTop !== oldScrollTop && render(false)) cacheMarqueeTiles();

  const clientX = Math.max(r.left, Math.min(r.right, mouse.x));
  const clientY = Math.max(r.top, Math.min(r.bottom, mouse.y));
  const point = { x: clientX - r.left + list.scrollLeft, y: clientY - r.top + list.scrollTop };
  const x1 = Math.min(drag.start.x, point.x), x2 = Math.max(drag.start.x, point.x);
  const y1 = Math.min(drag.start.y, point.y), y2 = Math.max(drag.start.y, point.y);
  const box = { left: x1, right: x2, top: y1, bottom: y2 };
  const hits = drag.nextHitPaths || (drag.nextHitPaths = new Set());
  hits.clear();
  let lastHit = -1;
  // The row index avoids testing every tile when the marquee covers only a
  // small part of a large folder. Horizontal filtering then limits work to
  // tiles in the intersected rows.
  const rows = drag.rows || [];
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].bottom < box.top) lo = mid + 1;
    else hi = mid;
  }
  for (let ri = lo; ri < rows.length && rows[ri].top <= box.bottom; ri++) {
    const row = rows[ri];
    for (const tile of row.tiles) {
      if (box.left <= tile.right && box.right >= tile.left) {
        hits.add(tile.path);
        lastHit = Math.max(lastHit, tile.index);
      }
    }
  }

  // Touch only elements whose selected state changed since the previous
  // animation frame; this avoids classList work on every visible file at 60 Hz.
  const previous = drag.hitPaths || new Set();
  for (const path of previous) {
    if (!hits.has(path) && !drag.base.has(path)) drag.tileByPath.get(path)?.el.classList.remove('sel');
  }
  for (const path of hits) {
    if (!previous.has(path)) drag.tileByPath.get(path)?.el.classList.add('sel');
  }
  // Swap reusable Sets instead of allocating garbage on every animation frame.
  drag.hitPaths = hits;
  drag.nextHitPaths = previous;
  drag.lastHitIndex = lastHit;
  mq.style.transform = `translate3d(${x1}px,${y1}px,0)`;
  mq.style.width = `${Math.max(1, x2 - x1)}px`;
  mq.style.height = `${Math.max(1, y2 - y1)}px`;
  if (list.scrollTop !== oldScrollTop) scheduleMarquee();
}
function scheduleMarquee() {
  if (!marqueeFrame) marqueeFrame = requestAnimationFrame(updateMarquee);
}
function stopMarquee() {
  if (marqueeFrame) cancelAnimationFrame(marqueeFrame);
  marqueeFrame = 0;
  list.classList.remove('selecting');
  mq.style.display = 'none';
  drag = null;
}
function finishPointer(e) {
  if (pendingCollapse >= 0) {
    const i = pendingCollapse;
    pendingCollapse = -1;
    if (S.view[i]) select(i, {});
  }
  if (!drag || (e && e.pointerId !== drag.pointerId)) return;

  const current = drag;
  if (e) mouse = { x: e.clientX, y: e.clientY };
  if (current.active) {
    suppressItemClickUntil = performance.now() + 350;
    if (marqueeFrame) cancelAnimationFrame(marqueeFrame);
    marqueeFrame = 0;
    updateMarquee();
    S.sel = new Set(current.base);
    for (const path of current.hitPaths || []) S.sel.add(path);
    if (current.lastHitIndex >= 0) {
      S.cur = current.lastHitIndex;
      if (!(current.modifiers.ctrlKey || current.modifiers.metaKey || current.modifiers.shiftKey)) S.anchor = current.lastHitIndex;
    }
    render();
    status();
  } else if (current.hitIndex >= 0) {
    select(current.hitIndex, current.modifiers);
  } else if (!current.multi) {
    S.sel.clear(); S.cur = -1; S.anchor = -1; render(); status();
  }
  stopMarquee();
}

list.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !e.isPrimary || !S.view.length || e.target.closest('button,input,textarea,select,.rn')) return;
  list.classList.remove('kb');
  const multi = e.ctrlKey || e.metaKey || e.shiftKey;
  const it = e.target.closest('.it');
  const i = it ? Number(it.dataset.i) : -1;

  // The whole item row/tile is a normal Explorer click target (including size
  // and modified columns in list view). Starting a marquee on those columns
  // was one cause of folders appearing to need repeated clicks.
  if (it && i >= 0 && S.view[i]) {
    lastItemClick = lastItemClick.path === S.view[i].path ? lastItemClick : { path: '', at: 0 };
    if (!multi && S.sel.size > 1 && S.sel.has(S.view[i].path)) pendingCollapse = i;
    else select(i, e);
    return;
  }

  lastItemClick = { path: '', at: 0 };
  pendingCollapse = -1;
  drag = {
    pointerId: e.pointerId,
    start: contentPt(e),
    sx: e.clientX,
    sy: e.clientY,
    listRect: list.getBoundingClientRect(),
    hitIndex: i,
    multi,
    modifiers: { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey },
    base: multi ? new Set(S.sel) : new Set(),
    tiles: [],
    tileByIndex: new Map(),
    tileByPath: new Map(),
    rowsByIndex: new Map(),
    rows: [],
    hitPaths: new Set(),
    nextHitPaths: new Set(),
    lastHitIndex: -1,
    active: false,
  };
  // Cache visible geometry immediately; previously tiles were only cached
  // after auto-scroll, so the initial drag selection could not hit anything.
  cacheMarqueeTiles();
  try { list.setPointerCapture(e.pointerId); } catch { /* older WebViews may not support capture */ }
  e.preventDefault();
});

addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  mouse = { x: e.clientX, y: e.clientY };
  if (!drag.active) {
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
    drag.active = true;
    list.classList.add('selecting');
    mq.style.display = 'block';
  }
  scheduleMarquee();
});
addEventListener('pointerup', finishPointer);
addEventListener('pointercancel', () => { pendingCollapse = -1; stopMarquee(); });
addEventListener('blur', () => { pendingCollapse = -1; stopMarquee(); });

// Slow-double-click activation: two consecutive clicks on the same item
// within four seconds open it. Any click on blank space/another item resets it.
// Clicking elsewhere breaks the consecutive-item-click sequence so an old
// first click cannot accidentally activate a file after unrelated UI actions.
addEventListener('pointerdown', (e) => {
  if (e.button === 0 && !e.target.closest('.it')) lastItemClick = { path: '', at: 0 };
}, true);

holder.addEventListener('click', (e) => {
  if (e.button !== 0 || performance.now() < suppressItemClickUntil) return;
  const it = e.target.closest('.it');
  if (!it) { lastItemClick = { path: '', at: 0 }; return; }
  const entry = S.byPath.get(it.dataset.path) || S.view[Number(it.dataset.i)];
  if (!entry) { lastItemClick = { path: '', at: 0 }; return; }
  const now = performance.now();
  if (lastItemClick.path === entry.path && now - lastItemClick.at <= 4000) {
    lastItemClick = { path: '', at: 0 };
    e.preventDefault();
    open(entry);
    return;
  }
  lastItemClick = { path: entry.path, at: now };
});
$('#cols').addEventListener('click', (e) => {
  const k = e.target.dataset.k; if (!k) return;
  if (S.key === k) S.dir *= -1; else { S.key = k; S.dir = 1; }
  persist(); sortView(); layout(); chrome();
});

/* ---------- drag and drop (move; hold Ctrl to copy) ---------- */
let dragPaths = null, dropEl = null;
const dragImg = document.createElement('div'); dragImg.id = 'dragimg'; document.body.appendChild(dragImg);
const clearDrop = () => { if (dropEl) dropEl.classList.remove('drop'); dropEl = null; };
list.addEventListener('dragstart', (e) => {
  if (isTrashView()) { e.preventDefault(); return; }
  const it = e.target.closest('.it'); if (!it) return;
  const i = +it.dataset.i, ent = S.view[i];
  pendingCollapse = -1; if (drag) stopMarquee();
  if (!S.sel.has(ent.path)) select(i, {});
  dragPaths = sels().map((x) => x.path);
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData('text/plain', dragPaths.join('\n'));
  dragImg.textContent = dragPaths.length > 1 ? `${dragPaths.length} items` : ent.name;
  e.dataTransfer.setDragImage(dragImg, 14, 14);
});
list.addEventListener('dragend', () => { dragPaths = null; clearDrop(); });
function dropTarget(e) {
  const el = e.target.closest('.it,#side a,#crumbs a'); if (!el) return null;
  if (el.classList.contains('it')) {
    const ent = S.view[+el.dataset.i];
    if (!ent || !ent.isDir || dragPaths.includes(ent.path)) return null;
    return { el, path: ent.path };
  }
  return { el, path: el.dataset.p };
}
function onDragOver(e) {
  if (!dragPaths) return;
  if (e.currentTarget === list) {
    const r = list.getBoundingClientRect();
    if (e.clientY < r.top + 40) list.scrollTop -= 14; else if (e.clientY > r.bottom - 40) list.scrollTop += 14;
  }
  const t = dropTarget(e);
  if (!t || (!e.ctrlKey && dragPaths.every((p) => parentOf(p) === t.path) )) { clearDrop(); return; }
  e.preventDefault(); e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move';
  if (dropEl !== t.el) { clearDrop(); dropEl = t.el; dropEl.classList.add('drop'); }
}
function onDrop(e) {
  if (!dragPaths) return;
  const t = dropTarget(e); clearDrop(); if (!t) return;
  e.preventDefault();
  const paths = dragPaths, cut = !e.ctrlKey; dragPaths = null;
  act(() => invoke('paste', { paths, dest: t.path, cut }));
}
[list, $('#side'), $('#crumbs')].forEach((el) => {
  el.addEventListener('dragover', onDragOver);
  el.addEventListener('drop', onDrop);
  el.addEventListener('dragleave', (e) => { if (!e.currentTarget.contains(e.relatedTarget)) clearDrop(); });
});

/* ---------- actions ---------- */
async function act(fn, select) {
  busy(1);
  try { await fn(); await reload(select); } catch (e) { toast(friendly(e), 4500); } finally { busy(-1); }
  actions();
}
function copy(cut) {
  if (isTrashView()) return;
  const s = sels(); if (!s.length) return;
  S.clip = { paths: s.map((e) => e.path), cut };
  toast(`${s.length} item${s.length === 1 ? '' : 's'} ${cut ? 'cut' : 'copied'}`);
  actions();
}
const pasteDest = () => { const s = sels(); return s.length === 1 && s[0].isDir ? s[0].path : S.path; };
const paste = () => !isTrashView() && S.clip && act(async () => {
  await invoke('paste', { paths: S.clip.paths, dest: pasteDest(), cut: S.clip.cut });
  if (S.clip.cut) S.clip = null;
});
const trash = () => { if (isTrashView()) return permanentlyDeleteTrash(sels()); const s = sels(); if (s.length) act(async () => { await invoke('trash_paths', { paths: s.map((e) => e.path) }); await refreshTrashBadge(); }); };

async function refreshTrashBadge() {
  const items = await invoke('list_trash');
  S.trashCount = items.length;
  const badge = $('#trashCount'); if (badge) badge.textContent = String(S.trashCount);
  if (isTrashView()) $('#trashBannerCount').textContent = `${S.trashCount} item${S.trashCount === 1 ? '' : 's'}`;
  actions();
  return items;
}

let trashConfirmResolve = null;
function confirmTrashAction(title, message, actionLabel = 'Delete permanently') {
  return new Promise((resolve) => {
    trashConfirmResolve = resolve;
    $('#trashConfirmTitle').textContent = title;
    $('#trashConfirmMessage').textContent = message;
    $('#trashConfirmOk').textContent = actionLabel;
    const dialog = $('#trashConfirm');
    if (!dialog.open) dialog.showModal();
  });
}
function finishTrashConfirmation(accepted) {
  const resolve = trashConfirmResolve;
  trashConfirmResolve = null;
  if ($('#trashConfirm').open) $('#trashConfirm').close();
  if (resolve) resolve(accepted);
}
$('#trashConfirmOk').addEventListener('click', () => finishTrashConfirmation(true));
$('#trashConfirmCancel').addEventListener('click', () => finishTrashConfirmation(false));
$('#trashConfirmClose').addEventListener('click', () => finishTrashConfirmation(false));
$('#trashConfirm').addEventListener('cancel', (event) => { event.preventDefault(); finishTrashConfirmation(false); });
$('#trashConfirm').addEventListener('click', (event) => { if (event.target === $('#trashConfirm')) finishTrashConfirmation(false); });

async function restoreTrash(entries = sels(), openAfter = false) {
  const chosen = (entries || []).filter((entry) => entry && entry.trashId);
  if (!chosen.length) return;
  busy(1);
  try {
    const count = await invoke('restore_trash_items', { ids: chosen.map((entry) => entry.trashId) });
    await refreshTrashBadge();
    if (isTrashView()) await reload();
    toast(`Restored ${count} item${count === 1 ? '' : 's'}`, 2800);
    if (openAfter && chosen.length === 1 && chosen[0].originalPath) {
      const restored = chosen[0];
      if (restored.isDir) await go(restored.originalPath);
      else await invoke('open_path', { path: restored.originalPath });
    }
  } catch (error) {
    toast(`Could not restore item: ${friendly(error)}`, 5000);
    if (isTrashView()) await reload().catch(() => {});
  } finally { busy(-1); }
}

async function permanentlyDeleteTrash(entries = sels()) {
  const chosen = (entries || []).filter((entry) => entry && entry.trashId);
  if (!chosen.length) return;
  const count = chosen.length;
  const confirmed = await confirmTrashAction(
    count === 1 ? 'Delete this item permanently?' : `Delete ${count} items permanently?`,
    'These items will be removed permanently and cannot be restored.',
    'Delete permanently'
  );
  if (!confirmed) return;
  busy(1);
  try {
    const deleted = await invoke('purge_trash_items', { ids: chosen.map((entry) => entry.trashId) });
    await refreshTrashBadge();
    if (isTrashView()) await reload();
    toast(`Permanently deleted ${deleted} item${deleted === 1 ? '' : 's'}`);
  } catch (error) {
    toast(`Could not delete item: ${friendly(error)}`, 5000);
    if (isTrashView()) await reload().catch(() => {});
  } finally { busy(-1); }
}

async function emptyTrash() {
  await refreshTrashBadge().catch(() => {});
  if (!S.trashCount) { toast('Trash is already empty'); return; }
  const count = S.trashCount;
  const confirmed = await confirmTrashAction(
    'Empty Trash permanently?',
    `This will permanently delete ${count} item${count === 1 ? '' : 's'}. This action cannot be undone.`,
    'Empty Trash'
  );
  if (!confirmed) return;
  busy(1);
  try {
    const deleted = await invoke('empty_trash');
    await refreshTrashBadge();
    if (isTrashView()) await reload();
    toast(`Trash emptied · ${deleted} item${deleted === 1 ? '' : 's'} removed`);
  } catch (error) {
    toast(`Could not empty Trash: ${friendly(error)}`, 5000);
    if (isTrashView()) await reload().catch(() => {});
  } finally { busy(-1); }
}

function inlineRename() {
  if (isTrashView()) return;
  const s = sels(); if (s.length !== 1 || editing) return;
  const e = s[0];
  const i = S.view.findIndex((x) => x.path === e.path);
  ensureVisible(i); render();
  const el = holder.querySelector(`.it[data-i="${i}"]`); if (!el) return;
  const nm = el.querySelector('.nm');
  const input = document.createElement('input');
  input.className = 'rn'; input.value = e.name; input.spellcheck = false;
  nm.replaceChildren(input); nm.draggable = false;
  editing = true; input.focus();
  const dot = e.name.lastIndexOf('.'); input.setSelectionRange(0, !e.isDir && dot > 0 ? dot : e.name.length);
  let done = false;
  const finish = (commit) => {
    if (done) return; done = true; editing = false;
    const v = input.value.trim();
    if (commit && v && v !== e.name) act(() => invoke('rename_path', { path: e.path, newName: v }), [parentOf(e.path) + '/' + v]);
    else { rkey = ''; render(); list.focus(); }
  };
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Enter') finish(true); else if (ev.key === 'Escape') finish(false);
  });
  for (const t of ['mousedown', 'dblclick', 'click']) input.addEventListener(t, (ev) => ev.stopPropagation());
  input.addEventListener('blur', () => { if (input.isConnected) finish(true); else { done = true; editing = false; } });
}
const rename = inlineRename;

const uniqueName = (base) => {
  const names = new Set(S.all.map((e) => e.name));
  if (!names.has(base)) return base;
  const dot = base.lastIndexOf('.'), stem = dot > 0 ? base.slice(0, dot) : base, ext = dot > 0 ? base.slice(dot) : '';
  for (let i = 2; ; i++) { const n = `${stem} (${i})${ext}`; if (!names.has(n)) return n; }
};
async function create(isDir) {
  if (isTrashView()) return;
  if (S.searching) { $('#search').value = ''; S.searching = false; await reload(); }
  const name = uniqueName(isDir ? 'New folder' : 'untitled.txt');
  const path = (S.path === '/' ? '' : S.path) + '/' + name;
  await act(() => invoke(isDir ? 'make_dir' : 'make_file', { parent: S.path, name }), [path]);
  if (S.cur >= 0 && S.view[S.cur] && S.view[S.cur].path === path) inlineRename();
}
const mkdir = () => create(true);
const mkfile = () => create(false);

async function extract(sub) {
  const s = sels().filter(isArch); if (!s.length) return;
  busy(1); toast('Extracting…', 0);
  try {
    const dir = await invoke('extract', { paths: s.map((e) => e.path), subfolder: sub, prefer: S.prefer || null });
    toast('Extracted');
    await reload(sub && parentOf(dir) === S.path ? [dir] : undefined);
  } catch (e) { toast(String(e), 6000); } finally { busy(-1); }
}
async function compress(fmt, preferredTool = undefined) {
  const s = sels(); if (!s.length || S.searching) return;
  busy(1); toast('Compressing…', 0);
  try {
    const chosenTool = preferredTool === undefined ? localStorage.getItem('kitefm.zipTool') : preferredTool;
    const out = await invoke('compress', { paths: s.map((e) => e.path), format: fmt, preferredTool: chosenTool || null });
    toast('Created ' + baseOf(out));
    await reload([out]);
  } catch (e) { toast(String(e), 6000); } finally { busy(-1); }
}
async function copyPath() {
  const txt = sels().map((e) => e.trashId ? e.originalPath : e.path).join('\n') || S.path;
  try { await navigator.clipboard.writeText(txt); } catch {
    const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
  }
  toast('Path copied');
}
function selectAll() { S.view.forEach((x) => S.sel.add(x.path)); render(); status(); }
function toggleHidden() { S.hidden = !S.hidden; persist(); reload(); toast(S.hidden ? 'Showing hidden files' : 'Hiding hidden files'); }

/* ---------- search ---------- */
let st;
$('#search').addEventListener('input', () => { clearTimeout(st); st = setTimeout(runSearch, 180); });
async function runSearch() {
  const q = $('#search').value.trim();
  if (!q) { ++searchSeq; S.searching = false; return reload(); }
  const seq = ++searchSeq;
  const path = S.path;
  const navAtStart = navigationSeq;
  busy(1);
  try {
    if (path === TRASH_PATH) {
      S.searching = true;
      const filtered = S.all.filter((entry) => `${entry.name} ${entry.originalPath || ''}`.toLocaleLowerCase().includes(q.toLocaleLowerCase()));
      S.sel.clear(); S.cur = -1; S.anchor = -1;
      sortView(filtered); list.scrollTop = 0; layout(); status();
      const tab = activeTab(); if (tab) { tab.search = q; tab.searching = true; }
      return;
    }
    const r = await invoke('search', { root: path, query: q, showHidden: S.hidden });
    if (seq !== searchSeq || navAtStart !== navigationSeq || path !== S.path) return;
    S.searching = true; S.all = r; S.sel.clear(); S.cur = -1; S.anchor = -1;
    sortView(); list.scrollTop = 0; layout();
    const tab = activeTab(); if (tab) { tab.search = q; tab.searching = true; }
  } catch (e) {
    if (seq === searchSeq && path === S.path) toast(friendly(e), 4000);
  } finally { busy(-1); }
}

/* ---------- path bar ---------- */
function editPath() { $('#path').classList.add('edit'); const i = $('#pathin'); i.value = S.path; i.focus(); i.select(); }
function endEdit() { $('#path').classList.remove('edit'); }
$('#path').addEventListener('click', (e) => { const a = e.target.closest('a'); if (a) { if (a.dataset.trashRoot) go(TRASH_PATH); else if (a.dataset.p) go(a.dataset.p); } else editPath(); });
$('#pathin').addEventListener('blur', endEdit);
$('#pathin').addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  let v = e.target.value.trim(); endEdit();
  if (v.startsWith('~')) v = S.home + v.slice(1);
  if (v) await go(v);
  list.focus();
});

/* ---------- quick preview (Space) ---------- */
let qi = -1, qtok = 0;
const quickOpen = () => !$('#quick').hidden;
function quickToggle() {
  if (quickOpen()) return quickClose();
  if (isTrashView()) { toast('Restore an item before previewing it', 2500); return; }
  const i = S.cur >= 0 ? S.cur : S.view.findIndex((e) => S.sel.has(e.path));
  if (i < 0) return;
  qi = i; $('#quick').hidden = false; fillQuick();
}
let mp4Timer = 0, mp4FrameBusy = false, mp4Seeking = false;
function stopQuickMedia() {
  if (mp4Timer) clearInterval(mp4Timer);
  mp4Timer = 0; mp4FrameBusy = false; mp4Seeking = false;
  const media = $('#qbody video, #qbody audio');
  if (media) { try { media.pause(); media.removeAttribute('src'); media.load(); } catch { /* ignore WebKit media cleanup errors */ } }
  invoke('mp4_preview_stop').catch(() => {});
}
function quickClose() { stopQuickMedia(); qtok++; $('#quick').hidden = true; $('#qbody').innerHTML = ''; list.focus(); }
function quickMove(d) {
  const i = Math.max(0, Math.min(S.view.length - 1, qi + d));
  if (i === qi) return;
  qi = i; moveTo(i, false); fillQuick();
}
async function fillQuick() {
  const e = S.view[qi]; if (!e) return;
  stopQuickMedia();
  const body = $('#qbody'), tok = ++qtok, ext = extOf(e.name), url = convertFileSrc(e.path);
  $('#qname').textContent = e.name;
  $('#qmeta').innerHTML = (e.isDir ? '<span>Folder</span>' : `<span>${fmtSize(e.size)}</span>`) + (e.modified ? `<span>${fmtDate(e.modified)}</span>` : '');
  const info = (msg) => {
    const kind = e.isDir ? '' : kindOf[ext] || '';
    body.innerHTML = `<div class="qinfo"><svg class="ic${e.isDir ? ' dir' : ''}" data-k="${kind}"><use href="#${e.isDir ? 'folder' : kind ? 'f-' + kind : 'file'}"/></svg><b>${esc(e.name)}</b><span>${msg}</span></div>`;
  };
  if (e.isDir) return info('Folder');
  if (PREV_IMG.has(ext)) { body.innerHTML = `<img src="${url}" alt="">`; body.firstChild.onerror = () => info('Preview not available'); return; }
  if (PREV_VID.has(ext)) {
    if (ext !== 'mp4') {
      body.innerHTML = `<div class="q-video-prompt"><svg class="ic" data-k="vid"><use href="#f-vid"/></svg><b>${esc(e.name)}</b><span>KiteFM's built-in Rust player currently previews MP4 files. Open this format in your system's video player.</span><div class="q-video-actions"><button type="button" class="primary" id="qVideoExternal">Open in video player</button></div></div>`;
      $('#qVideoExternal').addEventListener('click', () => invoke('open_path', { path: e.path }).catch((err) => toast(friendly(err), 4000)));
      return;
    }

    body.innerHTML = `<div class="q-rust-player"><div class="q-rust-stage"><div class="q-rust-loading" id="qMp4Loading">Starting KiteFM Rust media engine…</div><img id="qMp4Frame" alt="MP4 preview frame" hidden></div><div class="q-rust-controls"><button type="button" class="q-rust-toggle" id="qMp4Toggle" disabled>Play</button><input id="qMp4Seek" type="range" min="0" max="0" value="0" step="0.1" disabled aria-label="Video position"><span class="q-rust-time" id="qMp4Time">0:00 / 0:00</span><button type="button" id="qMp4External">Open externally</button></div></div>`;
    $('#qMp4External').addEventListener('click', () => invoke('open_path', { path: e.path }).catch((err) => toast(friendly(err), 4000)));
    try {
      const meta = await invoke('mp4_preview_start', { path: e.path });
      if (tok !== qtok) { invoke('mp4_preview_stop').catch(() => {}); return; }
      const frame = $('#qMp4Frame'), loading = $('#qMp4Loading'), toggle = $('#qMp4Toggle');
      const seek = $('#qMp4Seek'), time = $('#qMp4Time');
      if (!frame || !loading || !toggle) return;
      seek.max = String(Math.max(0.1, meta.duration || 0));
      seek.disabled = false;
      toggle.disabled = false;
      toggle.textContent = 'Pause';
      loading.textContent = 'Decoding MP4 with KiteFM Rust Player…';
      const formatTime = (seconds) => {
        const n = Math.max(0, Math.floor(Number(seconds) || 0));
        return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
      };
      let lastFrameAt = performance.now();
      mp4Timer = setInterval(async () => {
        if (tok !== qtok || $('#quick').hidden || mp4FrameBusy) return;
        mp4FrameBusy = true;
        try {
          const next = await invoke('mp4_preview_frame');
          if (tok !== qtok || !next) return;
          if (next.jpeg) {
            frame.src = `data:image/jpeg;base64,${next.jpeg}`;
            frame.hidden = false;
            loading.hidden = true;
            lastFrameAt = performance.now();
          } else if (!next.ended && performance.now() - lastFrameAt > 8000 && frame.hidden) {
            loading.textContent = 'No video frame received. Check GStreamer MP4/H.264 decoder support or open with your system player.';
          }
          if (next.duration > 0) seek.max = String(next.duration);
          if (!mp4Seeking) seek.value = String(next.position || 0);
          time.textContent = `${formatTime(next.position)} / ${formatTime(next.duration || meta.duration)}`;
          if (next.ended && next.duration > 0) toggle.textContent = 'Replay';
        } catch (error) {
          if (tok === qtok) {
            loading.textContent = `Rust media player error: ${friendly(error)}`;
            loading.hidden = false;
          }
        } finally { mp4FrameBusy = false; }
      }, 33);
      toggle.addEventListener('click', async () => {
        const play = toggle.textContent !== 'Pause';
        try {
          await invoke('mp4_preview_control', { action: play ? 'play' : 'pause' });
          toggle.textContent = play ? 'Pause' : 'Play';
        } catch (error) { toast(friendly(error), 4000); }
      });
      seek.addEventListener('pointerdown', () => { mp4Seeking = true; });
      seek.addEventListener('pointerup', () => { mp4Seeking = false; });
      seek.addEventListener('change', () => invoke('mp4_preview_seek', { seconds: Number(seek.value) }).catch((error) => toast(friendly(error), 4000)));
    } catch (error) {
      if (tok !== qtok) return;
      body.innerHTML = `<div class="q-video-prompt"><svg class="ic" data-k="vid"><use href="#f-vid"/></svg><b>${esc(e.name)}</b><span>Rust MP4 player could not start: ${esc(friendly(error))}</span><div class="q-video-actions"><button type="button" class="primary" id="qVideoExternalFallback">Open in video player</button></div></div>`;
      $('#qVideoExternalFallback').addEventListener('click', () => invoke('open_path', { path: e.path }).catch((err) => toast(friendly(err), 4000)));
    }
    return;
  }
  if (PREV_AUD.has(ext)) { body.innerHTML = `<div class="qinfo"><svg class="ic" data-k="aud"><use href="#f-aud"/></svg><b>${esc(e.name)}</b><audio src="${url}" controls autoplay></audio></div>`; return; }
  try {
    const p = await invoke('read_preview', { path: e.path, max: 131072 });
    if (tok !== qtok) return;
    body.innerHTML = `<pre>${esc(p.text)}${p.truncated ? '\n\n[ preview truncated ]' : ''}</pre>`;
  } catch { if (tok === qtok) info('No preview available'); }
}
$('#qclose').onclick = quickClose;
$('#quick').addEventListener('mousedown', (e) => { if (e.target === $('#quick')) quickClose(); });

/* ---------- file properties ---------- */
const propertiesDialog = $('#properties');
function propertyRow(label, value) {
  return `<div class="property-row"><span>${esc(label)}</span><b title="${esc(value)}">${esc(value)}</b></div>`;
}
async function showProperties(entry) {
  if (!entry) return;
  closeMenu();
  if (entry.trashId) {
    const rows = [
      ['Type', entry.isDir ? 'Folder' : 'File'],
      ['Original location', entry.originalPath || 'Unavailable'],
      ['Size', entry.isDir ? 'Folder' : fmtSize(entry.size)],
      ['Deleted', entry.modified ? fmtDate(entry.modified) : 'Unknown'],
      ['Status', 'In Trash'],
    ];
    $('#propertiesName').textContent = entry.name;
    $('#propertiesPath').textContent = 'Trash';
    $('#propertiesIcon use').setAttribute('href', entry.isDir ? '#folder' : '#file');
    $('#propertiesRows').innerHTML = rows.map(([label, value]) => propertyRow(label, String(value))).join('');
    if (!propertiesDialog.open) propertiesDialog.showModal();
    return;
  }
  try {
    const p = await invoke('path_properties', { path: entry.path });
    const rows = [
      ['Type', p.kind || 'Unknown'],
      ['Location', parentOf(p.path)],
      ['Size', p.size == null ? '—' : fmtSize(p.size)],
      ...(p.itemCount == null ? [] : [['Contains', `${p.itemCount} item${p.itemCount === 1 ? '' : 's'}`]]),
      ['Modified', p.modified ? fmtDate(p.modified) : '—'],
      ['Accessed', p.accessed ? fmtDate(p.accessed) : '—'],
      ['Created', p.created ? fmtDate(p.created) : '—'],
      ['MIME type', p.contentType || '—'],
      ['Permissions', p.permissions || '—'],
      ['Read only', p.readOnly ? 'Yes' : 'No'],
      ...(p.isSymlink ? [['Link target', p.symlinkTarget || 'Unavailable']] : []),
    ];
    $('#propertiesName').textContent = p.name || entry.name;
    $('#propertiesPath').textContent = p.path || entry.path;
    $('#propertiesIcon use').setAttribute('href', p.kind && p.kind.includes('Folder') ? '#folder' : '#file');
    $('#propertiesRows').innerHTML = rows.map(([label, value]) => propertyRow(label, String(value))).join('');
    if (!propertiesDialog.open) propertiesDialog.showModal();
  } catch (error) {
    toast(`Could not read properties: ${friendly(error)}`, 4500);
  }
}
$('#propertiesClose').addEventListener('click', () => propertiesDialog.close());
$('#propertiesCloseX').addEventListener('click', () => propertiesDialog.close());
propertiesDialog.addEventListener('click', (event) => { if (event.target === propertiesDialog) propertiesDialog.close(); });
propertiesDialog.addEventListener('close', () => list.focus());

/* ---------- menus ---------- */
let activeMenuItems = null, activeMenuX = 0, activeMenuY = 0;
function renderMenu() {
  const m = $('#menu');
  const items = activeMenuItems || [];
  const button = (it, attrs = '') => {
    const suffix = it.key || (it.submenu || it.children ? '›' : '');
    return `<button role="menuitem" ${attrs}${it.off ? ' disabled' : ''}${it.submenu ? ' data-submenu="zip-tools"' : ''}><svg><use href="#${it.ic || 'i-blank'}"/></svg><span>${esc(it.label)}</span>${suffix ? `<kbd>${esc(suffix)}</kbd>` : '<i class="menu-spacer" aria-hidden="true"></i>'}</button>`;
  };
  m.innerHTML = items.map((it, i) => {
    if (it === '-') return '<hr role="separator">';
    const children = Array.isArray(it.children) && it.children.length
      ? `<div class="menu-submenu" role="menu">${it.children.map((child, j) => child === '-' ? '<hr role="separator">' : button(child, `data-parent-i="${i}" data-child-i="${j}" `)).join('')}</div>`
      : '';
    return `<div class="menu-parent" data-menu-parent="${i}">${button(it, `data-i="${i}" `)}${children}</div>`;
  }).join('');
  m.style.left = '0px'; m.style.top = '0px'; m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(activeMenuX, innerWidth - r.width - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(activeMenuY, innerHeight - r.height - 8)) + 'px';
  for (const parent of m.querySelectorAll('.menu-parent')) {
    const sub = parent.querySelector('.menu-submenu');
    if (sub && parent.getBoundingClientRect().right + 235 > innerWidth - 8) parent.classList.add('flip');
  }
}
let menuTransitionToken = 0;
function switchMenu(x, y, items) {
  const m = $('#menu');
  const token = ++menuTransitionToken;
  const showNext = () => {
    if (token !== menuTransitionToken || m.hidden) return;
    activeMenuItems = items; activeMenuX = x; activeMenuY = y;
    renderMenu();
    if (!reduce && typeof m.animate === 'function') {
      const enter = m.animate(
        [{ opacity: 0, transform: 'translateX(-7px) scale(.985)' }, { opacity: 1, transform: 'translateX(0) scale(1)' }],
        { duration: 190, easing: 'cubic-bezier(.2,.8,.2,1)' }
      );
      enter.onfinish = () => enter.cancel();
    }
  };
  if (m.hidden || reduce || typeof m.animate !== 'function') { showNext(); return; }
  const leave = m.animate(
    [{ opacity: 1, transform: 'translateX(0) scale(1)' }, { opacity: 0, transform: 'translateX(7px) scale(.985)' }],
    { duration: 95, easing: 'ease-in' }
  );
  leave.onfinish = () => { leave.cancel(); showNext(); };
}
function menu(x, y, items) {
  const m = $('#menu');
  menuTransitionToken++;
  if (typeof m.getAnimations === 'function') m.getAnimations().forEach((animation) => animation.cancel());
  m.setAttribute('role', 'menu');
  activeMenuItems = items; activeMenuX = x; activeMenuY = y;
  renderMenu();
  m.onclick = (e) => {
    const child = e.target.closest('button[data-parent-i][data-child-i]');
    if (child) {
      const item = activeMenuItems?.[Number(child.dataset.parentI)]?.children?.[Number(child.dataset.childI)];
      if (!item || item.off || !item.fn) return;
      closeMenu(); item.fn(); return;
    }
    const b = e.target.closest('button[data-i]');
    if (!b || b.disabled) return;
    const item = activeMenuItems?.[Number(b.dataset.i)];
    if (!item) return;
    if (item.fn) { closeMenu(); item.fn(); }
  };
  m.oncontextmenu = (e) => {
    const b = e.target.closest('button[data-submenu="zip-tools"]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const r = b.getBoundingClientRect();
    switchMenu(Math.min(r.right + 4, innerWidth - 245), r.top, zipToolItems());
  };
}
const menuAt = (btn, items) => { const r = btn.getBoundingClientRect(); menu(r.left, r.bottom + 6, items); };
const closeMenu = () => {
  menuTransitionToken++;
  const m = $('#menu');
  if (typeof m.getAnimations === 'function') m.getAnimations().forEach((animation) => animation.cancel());
  m.hidden = true;
};
// A primary click outside the open context menu dismisses it immediately.
// Pointer events cover mouse, pen and touch; clicks inside menu items remain handled by #menu.onclick.
addEventListener('pointerdown', (e) => {
  const m = $('#menu');
  if (!m.hidden && e.button === 0 && !e.target.closest('#menu')) closeMenu();
}, true);
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#menu').hidden) {
    closeMenu(); e.preventDefault(); e.stopImmediatePropagation();
  }
}, true);

const noRar = () => !!S.tools && !S.tools.includes('rar');
const extractItems = () => {
  const s = sels().filter(isArch);
  const one = s.length === 1 ? s[0].name.replace(ARCH, '') : '';
  return [
    { label: 'Extract here', ic: 'i-extract', fn: () => extract(false) },
    { label: one ? `Extract to "${one}/"` : 'Extract to folders', ic: 'i-folderplus', fn: () => extract(true) },
  ];
};
const ZIP_TOOL_LABELS = { zip: 'Info-ZIP', '7zz': '7-Zip (7zz)', '7z': '7-Zip', '7za': '7-Zip (7za)', bsdtar: 'libarchive (bsdtar)' };
const zipToolItems = () => {
  const installed = (S.tools || []).filter((t) => Object.hasOwn(ZIP_TOOL_LABELS, t));
  return [
    { label: 'Use system default', ic: 'i-check', fn: () => { localStorage.removeItem('kitefm.zipTool'); compress('zip', null); }, off: S.searching },
    ...(installed.length ? ['-', ...installed.map((tool) => ({ label: `${ZIP_TOOL_LABELS[tool]}${localStorage.getItem('kitefm.zipTool') === tool ? ' ✓' : ''}`, ic: 'i-archive', fn: () => { localStorage.setItem('kitefm.zipTool', tool); compress('zip', tool); }, off: S.searching }))] : []),
  ];
};
const compressItems = () => [
  { label: 'Compress to ZIP', ic: 'i-archive', fn: () => compress('zip'), off: S.searching, submenu: true },
];

list.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const it = e.target.closest('.it');
  if (it) {
    const i = +it.dataset.i;
    if (!S.sel.has(S.view[i].path)) select(i, {}); else { S.cur = i; render(); }
    const entry = S.view[i];
    const s = sels(), arch = s.length > 0 && s.every(isArch);
    if (entry.trashId) {
      const chosen = s.filter((item) => item.trashId);
      menu(e.clientX, e.clientY, [
        { label: chosen.length > 1 ? `Restore ${chosen.length} items` : 'Restore', ic: 'i-restore', key: 'Enter', fn: () => restoreTrash(chosen) },
        { label: chosen.length > 1 ? 'Delete permanently' : 'Delete permanently', ic: 'i-trash', key: 'Del', fn: () => permanentlyDeleteTrash(chosen) },
        '-',
        { label: 'Copy original path', ic: 'i-link', fn: copyPath },
        { label: 'Properties', ic: 'i-info', fn: () => showProperties(entry) },
      ]);
      return;
    }
    const openItem = {
      label: entry.isDir ? 'Open folder' : 'Open',
      ic: 'i-open', key: 'Enter', fn: () => open(entry),
    };
    const items = [
      openItem,
      ...(entry.isDir ? [{ label: 'Open in New Tab', ic: 'i-folder', key: 'Ctrl+Enter', fn: () => createTab(entry.path) }] : []),
      { label: 'Preview', ic: 'i-eye', key: 'Space', fn: quickToggle },
      ...(arch ? ['-', ...extractItems()] : []),
      '-',
      { label: 'Cut', ic: 'i-cut', key: 'Ctrl+X', fn: () => copy(true) },
      { label: 'Copy', ic: 'i-copy', key: 'Ctrl+C', fn: () => copy(false) },
      { label: s.length === 1 && s[0].isDir ? 'Paste into folder' : 'Paste', ic: 'i-paste', key: 'Ctrl+V', fn: paste, off: !S.clip },
      '-',
      { label: 'Rename', ic: 'i-rename', key: 'F2', fn: inlineRename, off: s.length !== 1 },
      { label: 'Copy path', ic: 'i-link', fn: copyPath },
      { label: 'Properties', ic: 'i-info', fn: () => showProperties(entry) },
      '-',
      ...compressItems(),
      '-',
      { label: 'Move to trash', ic: 'i-trash', key: 'Del', fn: trash },
    ];
    menu(e.clientX, e.clientY, items);
  } else if (isTrashView()) {
    const chosen = sels().filter((item) => item.trashId);
    menu(e.clientX, e.clientY, [
      { label: 'Restore selected', ic: 'i-restore', fn: () => restoreTrash(chosen), off: !chosen.length },
      { label: 'Delete selected permanently', ic: 'i-trash', fn: () => permanentlyDeleteTrash(chosen), off: !chosen.length },
      '-',
      { label: 'Empty Trash', ic: 'i-trash', fn: emptyTrash, off: S.trashCount === 0 },
      { label: 'Select all', ic: 'i-selall', key: 'Ctrl+A', fn: selectAll },
      { label: 'Refresh', ic: 'i-refresh', key: 'F5', fn: () => reload() },
    ]);
  } else {
    menu(e.clientX, e.clientY, [
      { label: 'New folder', ic: 'i-folderplus', key: 'Ctrl+Shift+N', fn: mkdir },
      { label: 'New file', ic: 'i-fileplus', fn: mkfile },
      '-',
      { label: 'Paste', ic: 'i-paste', key: 'Ctrl+V', fn: paste, off: !S.clip },
      { label: 'Select all', ic: 'i-selall', key: 'Ctrl+A', fn: selectAll },
      '-',
      { label: 'Refresh', ic: 'i-refresh', key: 'F5', fn: () => reload() },
      { label: S.hidden ? 'Hide hidden files' : 'Show hidden files', ic: 'i-eye', key: 'Ctrl+H', fn: toggleHidden },
      '-',
      { label: 'Properties', ic: 'i-info', fn: () => showProperties({ path: S.path, name: baseOf(S.path) || 'Root', isDir: true }) },
    ]);
  }
});

/* ---------- toolbar ---------- */
$('#back').onclick = () => hist(-1);
$('#fwd').onclick = () => hist(1);
$('#up').onclick = up;
$('#viewbtn').onclick = () => { S.mode = S.mode === 'grid' ? 'list' : 'grid'; persist(); layout(); chrome(); };
$('#a-newf').onclick = mkdir;
$('#a-newfile').onclick = mkfile;
$('#a-cut').onclick = () => copy(true);
$('#a-copy').onclick = () => copy(false);
$('#a-paste').onclick = paste;
$('#a-rename').onclick = inlineRename;
$('#a-trash').onclick = trash;
$('#a-restore').onclick = () => restoreTrash(sels());
$('#a-delete-permanent').onclick = () => permanentlyDeleteTrash(sels());
$('#a-empty-trash').onclick = emptyTrash;
$('#a-extract').onclick = (e) => menuAt(e.currentTarget, extractItems());
$('#a-compress').onclick = (e) => menuAt(e.currentTarget, compressItems());

/* ---------- settings ---------- */
const dlgS = $('#settings');
const TOOL_LIST = ['ark', '7zz', '7z', '7za', 'bsdtar', 'unzip', 'zip', 'tar', 'unrar', 'rar'];
function buildThemes() {
  $('#themes').innerHTML = THEMES.map((t) => {
    const bg = t.c ? t.c[0] : 'linear-gradient(135deg,#0f1724 50%,#f4f6fb 50%)';
    const raise = t.c ? t.c[1] : '#8b9bb6';
    const acc = t.c ? t.c[2] : '#ff7a2f';
    return `<button class="th${S.theme === t.id ? ' on' : ''}" data-id="${t.id}"><span class="sw" style="background:${bg}"><i style="background:${raise}"></i><b style="background:${acc}"></b></span>${t.name}</button>`;
  }).join('');
}
async function loadTools() {
  if (!S.tools) { try { S.tools = await invoke('tools'); } catch { S.tools = []; } }
  const found = new Set(S.tools);
  $('#toolChips').innerHTML = TOOL_LIST.map((t) => `<span class="chip${found.has(t) ? ' ok' : ''}">${found.has(t) ? '<svg><use href="#i-check"/></svg>' : ''}${t}</span>`).join('');
  const ex = ['ark', '7zz', '7z', '7za', 'bsdtar', 'unrar', 'rar', 'unzip', 'tar'].filter((t) => found.has(t));
  $('#optPrefer').innerHTML = '<option value="">Automatic (Ark first)</option>' + ex.map((t) => `<option value="${t}"${S.prefer === t ? ' selected' : ''}>${t}</option>`).join('');
  const miss = [];
  if (!found.has('ark')) miss.push('Ark: sudo pacman -S ark');
  if (!found.has('unrar') && !found.has('rar') && !found.has('7zz')) miss.push('RAR extraction: sudo pacman -S unrar');
  if (!found.has('rar')) miss.push('RAR creation (WinRAR): yay -S rar');
  $('#toolHint').textContent = miss.length ? 'Optional: ' + miss.join('  |  ') : '';
}
function openSettings() {
  buildThemes();
  $('#optHidden').checked = S.hidden;
  $('#optThumbs').checked = S.thumbs;
  $$('#optView button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.mode));
  $$('#optDens button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.density));
  loadTools();
  dlgS.showModal();
}
$('#brand').onclick = openSettings;
$('#setClose').onclick = () => dlgS.close();
dlgS.addEventListener('click', (e) => { if (e.target === dlgS) dlgS.close(); });
dlgS.addEventListener('close', () => list.focus());
$('#themes').addEventListener('click', (e) => { const b = e.target.closest('.th'); if (!b) return; applyTheme(b.dataset.id); buildThemes(); });
$('#optHidden').addEventListener('change', (e) => { S.hidden = e.target.checked; persist(); reload(); });
$('#optThumbs').addEventListener('change', (e) => { S.thumbs = e.target.checked; persist(); S.ver++; layout(); });
$('#optView').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  S.mode = b.dataset.v; persist(); layout(); chrome();
  $$('#optView button').forEach((x) => x.classList.toggle('on', x === b));
});
$('#optDens').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  S.density = b.dataset.v; persist(); layout();
  $$('#optDens button').forEach((x) => x.classList.toggle('on', x === b));
});
$('#optPrefer').addEventListener('change', (e) => { S.prefer = e.target.value; persist(); });

/* ---------- first-run dependency check ---------- */
const dependencyDialog = $('#dependencySetup');
const DEPENDENCY_SKIP_KEY = 'kitefm.dependencySetupSkipped.0.1.16';
let dependencyReport = null;
function renderDependencyReport(report) {
  dependencyReport = report;
  $('#dependencyRows').innerHTML = report.items.map((item) => `
    <div class="dependency-item ${item.installed ? 'ok' : 'missing'}">
      <svg><use href="#${item.installed ? 'i-check' : 'i-info'}"/></svg>
      <div><b>${esc(item.name)}</b><small>${esc(item.detail)}</small></div>
      <span class="dependency-state">${item.installed ? 'Installed' : 'Missing'}</span>
    </div>`).join('');
  $('#dependencyCommand').textContent = report.command;
  $('#dependencyInstall').disabled = !report.canInstall || report.missingCount === 0;
  $('#dependencyInstall').textContent = report.missingCount === 0 ? 'All dependencies installed' : 'Install missing dependencies';
  $('#dependencySkip').textContent = report.missingCount === 0 ? 'Continue to KiteFM' : 'Skip for now';
  $('#dependencyMessage').textContent = report.missingCount === 0
    ? 'Everything KiteFM checked is installed. You are ready to go.'
    : `${report.missingCount} dependency group(s) are missing. Some drive and video features may not work until they are installed. ${report.installNote}`;
  $('#dependencyMessage').classList.toggle('success', report.missingCount === 0);
  $('#dependencyMessage').classList.remove('error');
}
async function refreshDependencies(openDialog = false) {
  const refresh = $('#dependencyRefresh');
  if (refresh) refresh.disabled = true;
  try {
    const report = await invoke('dependency_status');
    renderDependencyReport(report);
    if (openDialog && !dependencyDialog.open) dependencyDialog.showModal();
    return report;
  } finally {
    if (refresh) refresh.disabled = false;
  }
}
function skipDependencySetup() {
  localStorage.setItem(DEPENDENCY_SKIP_KEY, '1');
  if (dependencyDialog.open) dependencyDialog.close('skip');
}
$('#dependencySkip').onclick = skipDependencySetup;
// Keep the setup open until the user chooses Skip or installation completes.
// Native <dialog> emits `cancel` for Escape; the backdrop itself must never dismiss it.
dependencyDialog.addEventListener('cancel', (event) => event.preventDefault());
$('#dependencyRefresh').onclick = async () => {
  try { await refreshDependencies(false); }
  catch (error) { $('#dependencyMessage').textContent = `Could not check dependencies: ${friendly(error)}`; $('#dependencyMessage').classList.add('error'); }
};
$('#dependencyCopy').onclick = async () => {
  const text = $('#dependencyCommand').textContent;
  try {
    await navigator.clipboard.writeText(text);
    $('#dependencyMessage').textContent = 'Install command copied. Review it and run it in a terminal if you prefer to install manually.';
    $('#dependencyMessage').classList.remove('error');
  } catch {
    const range = document.createRange(); range.selectNodeContents($('#dependencyCommand'));
    const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
    $('#dependencyMessage').textContent = 'Command selected. Press Ctrl+C to copy it.';
  }
};
$('#dependencyInstall').onclick = async () => {
  const button = $('#dependencyInstall');
  button.disabled = true;
  button.textContent = 'Waiting for system authorization…';
  $('#dependencyMessage').textContent = 'A Linux/Polkit authentication dialog should appear. Type your password only into that trusted system dialog, not into KiteFM.';
  $('#dependencyMessage').classList.remove('error', 'success');
  try {
    const result = await invoke('install_missing_dependencies');
    $('#dependencyMessage').textContent = result;
    const report = await refreshDependencies(false);
    if (report.missingCount === 0) {
      localStorage.setItem(DEPENDENCY_SKIP_KEY, '1');
      if (dependencyDialog.open) dependencyDialog.close('installed');
      toast('KiteFM dependencies are ready', 3200);
    }
  } catch (error) {
    $('#dependencyMessage').textContent = friendly(error);
    $('#dependencyMessage').classList.add('error');
    try { renderDependencyReport(await invoke('dependency_status')); } catch { /* keep prior report visible */ }
    $('#dependencyMessage').textContent = friendly(error) + ' You can still copy and run the command shown above yourself.';
    $('#dependencyMessage').classList.add('error');
  } finally {
    button.disabled = !dependencyReport || !dependencyReport.canInstall || dependencyReport.missingCount === 0;
    button.textContent = dependencyReport?.missingCount === 0 ? 'All dependencies installed' : 'Install missing dependencies';
  }
};
$('#checkDependencies').onclick = async () => {
  dlgS.close();
  try { await refreshDependencies(true); }
  catch (error) { toast(`Dependency check failed: ${friendly(error)}`, 4500); }
};

/* ---------- keyboard ---------- */
let tbuf = '', tt;
addEventListener('keydown', (e) => {
  const t = e.target;
  if (t.tagName === 'INPUT' && t.type !== 'checkbox') {
    if (e.key === 'Escape') {
      if (t.id === 'search') { t.value = ''; runSearch(); }
      if (t.id === 'pathin') endEdit();
      t.blur(); list.focus();
    }
    return;
  }
  const k = e.key;
  if (quickOpen()) {
    if (k === 'Escape' || k === ' ') { e.preventDefault(); return quickClose(); }
    if (k === 'ArrowRight' || k === 'ArrowDown') { e.preventDefault(); return quickMove(1); }
    if (k === 'ArrowLeft' || k === 'ArrowUp') { e.preventDefault(); return quickMove(-1); }
    return;
  }
  if (document.querySelector('dialog[open]')) return;
  const c = e.ctrlKey || e.metaKey, n = S.view.length;
  if (c && k.toLowerCase() === 'tab') { e.preventDefault(); cycleTab(e.shiftKey ? -1 : 1); return; }
  if (c && k.toLowerCase() === 't') { e.preventDefault(); createTab(); return; }
  if (c && k.toLowerCase() === 'w') { e.preventDefault(); closeTab(); return; }
  if (c && /^[1-9]$/.test(k)) { e.preventDefault(); const target = tabs[Number(k) - 1]; if (target) activateTab(target.id); return; }
  const nav = (d) => { e.preventDefault(); list.classList.add('kb'); moveTo(S.cur < 0 ? (d > 0 ? 0 : n - 1) : S.cur + d, e.shiftKey); };
  if (k === 'ArrowDown') return nav(cols);
  if (k === 'ArrowUp' && !e.altKey) return nav(-cols);
  if (S.mode === 'grid' && k === 'ArrowRight') return nav(1);
  if (S.mode === 'grid' && k === 'ArrowLeft' && !e.altKey) return nav(-1);
  if (k === 'Home') { e.preventDefault(); list.classList.add('kb'); return moveTo(0, e.shiftKey); }
  if (k === 'End') { e.preventDefault(); list.classList.add('kb'); return moveTo(n - 1, e.shiftKey); }
  if (k === 'PageDown' || k === 'PageUp') {
    e.preventDefault(); list.classList.add('kb');
    const d = Math.max(1, Math.floor(list.clientHeight / rowH)) * cols;
    return moveTo(S.cur + (k === 'PageDown' ? d : -d), e.shiftKey);
  }
  if (c && k === 'Enter') { e.preventDefault(); const entry = S.view[S.cur]; if (entry?.isDir) createTab(entry.path); return; }
  if (k === 'Enter') return open(S.view[S.cur]);
  if (k === ' ') { e.preventDefault(); return quickToggle(); }
  if (k === 'Backspace' || (e.altKey && k === 'ArrowUp')) { e.preventDefault(); return up(); }
  if (e.altKey && k === 'ArrowLeft') return hist(-1);
  if (e.altKey && k === 'ArrowRight') return hist(1);
  if (k === 'F2') return inlineRename();
  if (k === 'F5') return reload();
  if (k === 'Delete') { e.preventDefault(); return isTrashView() ? permanentlyDeleteTrash(sels()) : trash(); }
  if (k === 'Escape') { S.sel.clear(); render(); status(); return; }
  if (c) {
    switch (k.toLowerCase()) {
      case 'a': e.preventDefault(); selectAll(); break;
      case 'c': copy(false); break;
      case 'x': copy(true); break;
      case 'v': paste(); break;
      case 'h': e.preventDefault(); toggleHidden(); break;
      case 'l': e.preventDefault(); editPath(); break;
      case 'f': e.preventDefault(); $('#search').focus(); break;
      case ',': e.preventDefault(); openSettings(); break;
      case 'n': if (e.shiftKey) { e.preventDefault(); mkdir(); } break;
    }
    return;
  }
  if (k.length === 1 && !e.altKey) { // type to jump to a file
    tbuf += k.toLowerCase(); clearTimeout(tt); tt = setTimeout(() => (tbuf = ''), 700);
    const i = S.view.findIndex((x) => x.name.toLowerCase().startsWith(tbuf));
    if (i >= 0) { list.classList.add('kb'); moveTo(i, false); }
  }
});
addEventListener('contextmenu', (e) => { if (!e.target.closest('#list')) e.preventDefault(); });

/* ---------- boot ---------- */
(async () => {
  try { await side(); } catch (e) { toast(friendly(e), 4000); }
  invoke('tools').then((t) => (S.tools = t)).catch(() => (S.tools = []));
  let start = null;
  try { start = await invoke('start_path'); } catch { /* no CLI path */ }
  const restored = tabs.find((tab) => tab.id === activeTabId) || tabs[0] || null;
  const first = normalizeUiPath(start || restored?.path || S.last || S.home || '/') || '/';
  if (!tabs.length) {
    const tab = makeTab(first);
    tabs.push(tab);
    activeTabId = tab.id;
  } else {
    if (!tabs.some((tab) => tab.id === activeTabId)) activeTabId = tabs[0].id;
    if (start) {
      const tab = activeTab();
      if (tab) { tab.path = first; tab.hist = [first]; tab.hi = 0; tab.selected = []; tab.scrollTop = 0; }
    }
  }
  const initialTab = activeTab();
  S.hist = initialTab?.hist?.length ? initialTab.hist.slice() : [first];
  S.hi = Math.max(0, Math.min(initialTab?.hi || 0, S.hist.length - 1));
  S.scrolls = { ...(initialTab?.scrolls || {}) };
  if (!(await go(first, false, { force: true, skipTabCapture: true, skipTabSync: true, restoreTab: initialTab }))) {
    const fallback = S.home || '/';
    if (initialTab) { initialTab.path = fallback; initialTab.hist = [fallback]; initialTab.hi = 0; initialTab.selected = []; initialTab.scrollTop = 0; }
    await go(fallback, false, { force: true, skipTabCapture: true, skipTabSync: true, restoreTab: initialTab });
  }
  syncActiveTab(); renderTabs(); chrome(); list.focus();
  try {
    const report = await refreshDependencies(false);
    if (report.missingCount > 0 && localStorage.getItem(DEPENDENCY_SKIP_KEY) !== '1') {
      dependencyDialog.showModal();
    }
  } catch (error) {
    console.warn('KiteFM dependency check could not run:', error);
  }
})();
