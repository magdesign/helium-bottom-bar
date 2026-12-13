// Injects the bottom bar (an extension iframe) into every top-level page.
(() => {
  if (window.top !== window) return;
  if (!(document.documentElement instanceof HTMLElement)) return;

  const H = 68;            // bar height in px
  const HANDLE = [64, 44]; // size of the restore handle when the bar is hidden
  const origin = new URL(chrome.runtime.getURL('')).origin;

  const frame = document.createElement('iframe');
  frame.src = chrome.runtime.getURL('bar.html');
  frame.setAttribute('allowtransparency', 'true');
  const base = [
    'all:initial', 'position:fixed', 'right:0', 'bottom:0', 'border:0',
    'margin:0', 'padding:0', 'display:block', 'z-index:2147483647',
    'max-width:none', 'max-height:none', 'background:transparent',
  ];
  const setBox = (w, h) => {
    frame.style.cssText = base.concat([`width:${w}`, `height:${h}px`])
      .map(d => d + '!important').join(';');
  };
  setBox('100%', H);

  const pad = document.createElement('style');
  pad.textContent =
    `html{padding-bottom:${H}px!important;scroll-padding-bottom:${H}px!important}`;

  const attach = () => {
    const root = document.documentElement;
    if (!root) return;
    if (frame.parentNode !== root) root.appendChild(frame);
    if (pad.parentNode !== root && !collapsed) root.appendChild(pad);
  };
  let collapsed = false;
  attach();
  // Some pages rebuild <html>; put the bar back if it gets removed.
  new MutationObserver(attach).observe(document, { childList: true, subtree: false });
  new MutationObserver(attach).observe(document.documentElement, { childList: true });

  window.addEventListener('message', e => {
    if (e.source !== frame.contentWindow || e.origin !== origin) return;
    const m = e.data || {};
    if (m.bb === 'height') {
      const h = Math.max(H, Math.min(Number(m.h) || H, window.innerHeight));
      if (!collapsed) setBox('100%', h);
    } else if (m.bb === 'collapse') {
      collapsed = !!m.on;
      if (collapsed) { setBox(HANDLE[0] + 'px', HANDLE[1]); pad.remove(); }
      else { setBox('100%', H); attach(); }
    } else if (m.bb === 'blur') {
      frame.blur();
      window.focus();
    }
  });

  // Ctrl+L / Alt+D / F6 focus the bottom address field instead of the hidden one.
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    const hit = (e.ctrlKey && !e.altKey && !e.shiftKey && k === 'l') ||
                (e.altKey && !e.ctrlKey && k === 'd') || k === 'f6';
    if (!hit || collapsed) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    frame.focus();
    frame.contentWindow.postMessage({ bb: 'focus' }, origin);
  }, true);
})();
