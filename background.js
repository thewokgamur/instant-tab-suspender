// Browser pages and the Web Store don't allow scripts.
const PROTECTED = /^((chrome|brave|edge):|https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore))/;

async function isEnabled() {
  const { enabled = true } = await chrome.storage.local.get('enabled');
  return enabled;
}

const exempt = (t) => t.pinned || t.audible;

async function isForced(url) {
  const { forced = '' } = await chrome.storage.local.get('forced');
  const host = new URL(url).hostname;
  return forced.toLowerCase().split(/\s+/).filter(Boolean)
    .some(d => host === d || host.endsWith('.' + d));
}

const onScreenOrGone = (t) => t.active || t.discarded || t.status !== 'complete';

async function suspend(tabId) {
  try {
    if (!(await isEnabled())) return;
    const tab = await chrome.tabs.get(tabId);
    if (onScreenOrGone(tab) || !/^(https?|chrome|brave|edge):/.test(tab.url || '')) return;

    const forced = await isForced(tab.url); // overrides every protection
    if (!forced && exempt(tab)) return;

    if (!PROTECTED.test(tab.url)) {
      if (!forced) {
        const results = await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          // If the watcher is missing, we can't know it's safe, so keep the tab.
          func: () => window.__tabSuspenderKeep ? window.__tabSuspenderKeep() : window === top
        });
        if (results.some(r => r.result)) return;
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
    if (!onScreenOrGone(now) && (forced || !exempt(now))) await chrome.tabs.discard(tabId);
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
