import { formatRemaining, isFocusActive } from './lib/focus.js';

const $ = (id) => document.getElementById(id);

const { theme } = await chrome.storage.local.get({ theme: 'system' });
const dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
document.documentElement.dataset.theme = dark ? 'dark' : 'light';

const params = new URLSearchParams(location.search);
const site = params.get('site');
if (site) {
  $('site').textContent = site;
  $('site').classList.remove('hidden');
}

async function refreshTimer() {
  const status = await chrome.runtime.sendMessage({ type: 'status' });
  const focus = status?.focus;
  if (!isFocusActive(focus, Date.now())) {
    $('countdown').textContent = 'Focus Mode has ended.';
    return;
  }
  $('countdown').textContent = focus.endsAt
    ? `Session time remaining: ${formatRemaining(focus.endsAt)}`
    : 'Active until you turn Focus Mode off.';
}

await refreshTimer();
setInterval(() => { refreshTimer().catch(() => {}); }, 1000);

$('back').addEventListener('click', () => {
  location.href = 'https://www.google.com/';
});
