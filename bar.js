const $ = id => document.getElementById(id);
const addr = $('addr'), tabsEl = $('tabs'), suggEl = $('sugg');
const embedded = window.top !== window;
const selfUrl = chrome.runtime.getURL('bar.html');
const BAR_H = 68;

let me = null;      // the tab this bar lives in
let sugg = [];      // current suggestions
let sel = -1;       // highlighted suggestion
let seq = 0;        // guards against out-of-order suggestion results

if (!embedded) document.body.classList.add('page');

const toParent = m => { if (embedded) parent.postMessage(m, '*'); };
const favicon = url => `/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`;
const shownUrl = u =>
  (!u || u.startsWith(selfUrl) || /^(chrome|helium):\/\/(newtab|new-tab-page)/.test(u)) ? '' : u;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

async function render() {
  if (document.hidden) return;
  me = await chrome.tabs.getCurrent();
  if (!me) return;
  const tabs = await chrome.tabs.query({ windowId: me.windowId });
  const frag = document.createDocumentFragment();
  let activeEl = null;
  for (const t of tabs) {
    const d = el('div', 'tab' + (t.active ? ' active' : '') + (t.pinned ? ' pinned' : '') +
                        (t.status === 'loading' ? ' loading' : ''));
    d.title = t.title || t.url || '';
    const img = el('img');
    img.src = favicon(t.url || '');
    const x = el('button', 'x', '✕');
    x.title = 'Close tab';
    x.addEventListener('click', e => { e.stopPropagation(); chrome.tabs.remove(t.id); });
    d.append(img, el('span', 'title', (t.audible ? '\u{1F50A} ' : '') + (t.title || t.url || 'New Tab')), x);
    d.addEventListener('click', () => chrome.tabs.update(t.id, { active: true }));
    d.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
    d.addEventListener('auxclick', e => { if (e.button === 1) chrome.tabs.remove(t.id); });
    if (t.active) activeEl = d;
    frag.append(d);
  }
  tabsEl.replaceChildren(frag);
  if (activeEl) activeEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (document.activeElement !== addr) addr.value = shownUrl(me.url);
}

let timer = 0;
const schedule = () => { clearTimeout(timer); timer = setTimeout(render, 30); };
for (const ev of ['onCreated', 'onRemoved', 'onUpdated', 'onMoved', 'onActivated',
                  'onAttached', 'onDetached', 'onReplaced']) {
  chrome.tabs[ev].addListener(schedule);
}
document.addEventListener('visibilitychange', schedule);

// ---- navigation ----
function toUrl(text) {
  const t = text.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return t;
  if (/^(about|chrome|helium|file|view-source|data):/i.test(t)) return t;
  if (/\s/.test(t)) return null;
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\])(:\d+)?(\/.*)?$/i.test(t)) return 'http://' + t;
  if (/^[^\/?#]+\.[a-z0-9-]{2,}(:\d+)?([\/?#].*)?$/i.test(t)) return 'https://' + t;
  return null;
}

function go(text) {
  if (!me || !text.trim()) return;
  const url = toUrl(text);
  closeSugg();
  addr.blur();
  toParent({ bb: 'blur' });
  if (url) chrome.tabs.update(me.id, { url });
  else chrome.search.query({ text: text.trim(), tabId: me.id });
}

$('back').addEventListener('click', () => me && chrome.tabs.goBack(me.id).catch(() => {}));
$('fwd').addEventListener('click', () => me && chrome.tabs.goForward(me.id).catch(() => {}));
$('reload').addEventListener('click', () => me && chrome.tabs.reload(me.id));
$('new').addEventListener('click', () => chrome.tabs.create(me ? { windowId: me.windowId } : {}));
tabsEl.addEventListener('wheel', e => {
  if (!e.deltaX) { tabsEl.scrollLeft += e.deltaY; e.preventDefault(); }
}, { passive: false });

// ---- suggestions ----
function drawSugg() {
  suggEl.replaceChildren(...sugg.map((h, i) => {
    const row = el('div', 's' + (i === sel ? ' sel' : ''));
    const img = el('img');
    img.src = favicon(h.url);
    row.append(img, el('span', 't', h.title || h.url), el('span', 'u', h.url));
    row.addEventListener('mousedown', e => { e.preventDefault(); go(h.url); });
    return row;
  }));
  suggEl.hidden = sugg.length === 0;
  toParent({ bb: 'height', h: BAR_H + (suggEl.hidden ? 0 : suggEl.offsetHeight) });
}

function closeSugg() { seq++; sugg = []; sel = -1; drawSugg(); }

async function suggest() {
  const q = addr.value.trim();
  const mine = ++seq;
  if (!q) { sugg = []; sel = -1; drawSugg(); return; }
  const found = await chrome.history.search({ text: q, maxResults: 6, startTime: 0 });
  if (mine !== seq) return;
  sugg = found; sel = -1;
  drawSugg();
}

addr.addEventListener('focus', () => addr.select());
addr.addEventListener('input', suggest);
addr.addEventListener('blur', closeSugg);
addr.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    go(sel >= 0 ? sugg[sel].url : addr.value);
  } else if (e.key === 'Escape') {
    closeSugg();
    addr.value = shownUrl(me && me.url);
    addr.blur();
    toParent({ bb: 'blur' });
  } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && sugg.length) {
    e.preventDefault();
    const n = sugg.length + 1;                      // extra slot = "nothing selected"
    sel = ((sel + 1 + (e.key === 'ArrowDown' ? 1 : -1) + n) % n) - 1;
    drawSugg();
  }
});

// Ctrl+L / Alt+D / F6 while focus is already inside the bar.
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey && !e.altKey && !e.shiftKey && k === 'l') || (e.altKey && !e.ctrlKey && k === 'd') || k === 'f6') {
    e.preventDefault();
    addr.focus();
    addr.select();
  }
}, true);

window.addEventListener('message', e => {
  if (!embedded || e.source !== parent) return;
  if (e.data && e.data.bb === 'focus') { addr.focus(); addr.select(); }
});

// ---- hide / show ----
function collapse(on) {
  document.body.classList.toggle('collapsed', on);
  toParent({ bb: 'collapse', on });
}
$('hide').addEventListener('click', () => collapse(true));
$('restore').addEventListener('click', () => collapse(false));
if (!embedded) $('hide').hidden = true;

// ---- new tab page ----
// As the new tab page, the browser puts focus in its own (hidden) address
// field. Re-navigating the tab to this page moves focus into the page.
(async () => {
  if (!embedded && location.search !== '?f') {
    const t = await chrome.tabs.getCurrent();
    if (t && !shownUrl(t.url)) { chrome.tabs.update(t.id, { url: selfUrl + '?f' }); return; }
  }
  await render();
  if (!embedded) addr.focus();
})();
