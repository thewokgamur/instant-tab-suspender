(() => {
  if (window.__tabSuspenderState) return;
  const edited = new Set();
  const IGNORE = '[type=search],[role=search] *,[role=searchbox],[role=combobox],[name=search_query]';

  const remember = (e) => {
    if (!e.isTrusted) return; // only real user edits
    const el = e.composedPath()[0];
    if (el instanceof Element && !el.matches(IGNORE)) edited.add(el);
  };
  addEventListener('input', remember, true);
  addEventListener('change', remember, true);

  // Added to an already-open page: treat filled-in fields as possibly unsaved.
  if (document.readyState !== 'loading') {
    const fields = 'textarea, input:not([type]), input[type=text], input[type=email], input[type=url], input[type=tel], input[type=number], input[type=password], [contenteditable=""], [contenteditable=true]';
    for (const el of document.querySelectorAll(fields)) {
      if (!el.matches(IGNORE) && !el.readOnly && el.getClientRects().length) edited.add(el);
    }
  }

  function isUnsaved(el) {
    if (!el.isConnected) return false;
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked !== el.defaultChecked;
    if (el.tagName === 'SELECT') return [...el.options].some(o => o.selected !== o.defaultSelected);
    if (el.type === 'file') return el.files.length > 0;
    // Any remaining text counts: React and similar keep defaultValue equal to value.
    if ('value' in el) return el.value !== '' || el.value !== el.defaultValue;
    return el.textContent.trim() !== '';
  }

  function hasMedia() {
    if (/(^|\.)youtube\.com$/.test(location.hostname) && !/^\/(watch|shorts|live|embed)/.test(location.pathname)) return false;
    return [...document.querySelectorAll('video, audio')].some(m =>
      !m.paused && !m.ended && !(m.muted && m.loop)); // only while playing
  }

  // Called by the background worker.
  window.__tabSuspenderState = () => ({ media: hasMedia(), unsaved: [...edited].some(isUnsaved) });
})();
