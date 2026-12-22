const box = document.getElementById('enabled');
chrome.storage.local.get({ enabled: true }).then(s => box.checked = s.enabled);
box.onchange = () => chrome.storage.local.set({ enabled: box.checked });
document.getElementById('now').onclick = () => chrome.runtime.sendMessage('sweep');

const list = document.getElementById('forced');
const save = () => chrome.storage.local.set({ forced: list.value });
chrome.storage.local.get({ forced: '' }).then(s => list.value = s.forced);
list.oninput = save;
document.getElementById('add').onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!/^https?:/.test(tab.url)) return;
  const host = new URL(tab.url).hostname;
  if (list.value.split(/\s+/).includes(host)) return;
  list.value = (list.value.trim() + '\n' + host).trim();
  save();
};
