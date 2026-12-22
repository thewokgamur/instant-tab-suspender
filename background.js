// Browser pages and the Web Store don't allow scripts.
const PROTECTED = /^((chrome|brave|edge):|https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore))/;

async function isEnabled() {
  const { enabled = true } = await chrome.storage.local.get('enabled');
  return enabled;
}

// Which protections are switched on (all by default).
const protections = () => chrome.storage.local.get({ pinned: true, media: true, unsaved: true });
const exempt = (t, p) => (p.pinned && t.pinned) || (p.media && t.audible);

async function isListed(key, url) {
  const list = (await chrome.storage.local.get(key))[key] || '';
  const host = new URL(url).hostname;
  return list.toLowerCase().split(/\s+/).filter(Boolean)
    .some(d => host === d || host.endsWith('.' + d));
}

const onScreenOrGone = (t) => t.active || t.discarded || t.status !== 'complete';

async function suspend(tabId) {
  try {
    if (!(await isEnabled())) return;
    const tab = await chrome.tabs.get(tabId);
    if (onScreenOrGone(tab) || !/^(https?|chrome|brave|edge):/.test(tab.url || '')) return;

    // Your "never" choices beat everything, including the force list.
    if (!tab.autoDiscardable || await isListed('never', tab.url)) return;
    const forced = await isListed('forced', tab.url); // overrides other protections
    const p = await protections();
    if (!forced && exempt(tab, p)) return;

    if (!PROTECTED.test(tab.url)) {
      if (!forced) {
        const results = await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          // If the watcher is missing, we can't know it's safe, so keep the tab.
          func: () => window.__tabSuspenderState ? window.__tabSuspenderState() : null
        });
        // No answer from the main page means we can't tell, so keep it if either check is on.
        const keep = results.some(({ frameId, result }) => result
          ? (p.media && result.media) || (p.unsaved && result.unsaved)
          : frameId === 0 && (p.media || p.unsaved));
        if (keep) return;
      }
      // Mark the title so you can see it's asleep. Reloading restores it.
      await chrome.scripting.executeScript({
        target: { tabId },
        func: () => { if (!document.title.startsWith('💤')) document.title = '💤 ' + document.title; }
      });
      await new Promise(r => setTimeout(r, 150));
    }
    // Check again: you may have switched back in the meantime.
    const now = await chrome.tabs.get(tabId);
    if (!onScreenOrGone(now) && now.autoDiscardable && (forced || !exempt(now, p))) await chrome.tabs.discard(tabId);
  } catch (e) {
    // Closed or unscriptable tab: leave it alone.
  }
}

async function sweep() {
  const tabs = await chrome.tabs.query({ active: false, discarded: false });
  await Promise.all(tabs.map(t => suspend(t.id)));
}

chrome.tabs.onActivated.addListener(sweep);

// Tabs that finish loading in the background, or stop playing sound.
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!tab.active && (change.status === 'complete' || change.audible === false || change.pinned === false)) {
    suspend(tabId);
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg === 'sweep') sweep();
});

// On install or reload, start watching tabs that are already open.
chrome.runtime.onInstalled.addListener(async () => {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'], discarded: false });
  await Promise.allSettled(tabs.map(t => chrome.scripting.executeScript({
    target: { tabId: t.id, allFrames: true }, files: ['content.js']
  })));
  sweep();
});

// "Open in new tab": suspend once the real title is in, without waiting for the full load.
const fresh = new Set();
chrome.tabs.onCreated.addListener((t) => { if (!t.active && t.openerTabId) fresh.add(t.id); });
chrome.tabs.onRemoved.addListener((id) => fresh.delete(id));
chrome.tabs.onActivated.addListener(({ tabId }) => fresh.delete(tabId));

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (!fresh.has(tabId) || !change.title || tab.pendingUrl) return;
  // Before the page has a title, the browser shows its address instead.
  if (!/^https?:/.test(tab.url) || tab.url.includes(change.title)) return;
  fresh.delete(tabId);
  if (!(await isEnabled()) || await isListed('never', tab.url)) return;
  const now = await chrome.tabs.get(tabId).catch(() => null);
  const p = await protections();
  if (now && !now.active && !exempt(now, p) && now.autoDiscardable) {
    chrome.tabs.discard(tabId).catch(() => {});
  }
});
