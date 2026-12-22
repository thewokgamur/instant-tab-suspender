const box = document.getElementById('enabled');
chrome.storage.local.get({ enabled: true }).then(s => box.checked = s.enabled);
box.onchange = () => chrome.storage.local.set({ enabled: box.checked });
document.getElementById('now').onclick = () => chrome.runtime.sendMessage('sweep');

const currentTab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0];

const keep = document.getElementById('keep');
currentTab().then(t => keep.checked = !t.autoDiscardable);
keep.onchange = async () => chrome.tabs.update((await currentTab()).id, { autoDiscardable: !keep.checked });

for (const key of ['never', 'forced']) {
  const list = document.getElementById(key);
  const save = () => chrome.storage.local.set({ [key]: list.value });
  chrome.storage.local.get(key).then(s => list.value = s[key] || '');
  list.oninput = save;
  document.querySelector(`[data-add=${key}]`).onclick = async () => {
    const { url } = await currentTab();
    if (!/^https?:/.test(url)) return;
    const host = new URL(url).hostname;
    if (list.value.split(/\s+/).includes(host)) return;
    list.value = (list.value.trim() + '\n' + host).trim();
    save();
  };
}

for (const key of ['pinned', 'media', 'unsaved']) {
  const input = document.getElementById(key);
  chrome.storage.local.get({ [key]: true }).then(s => input.checked = s[key]);
  input.onchange = () => chrome.storage.local.set({ [key]: input.checked });
}
