import { parseUrl } from './lib/engine.js';
import { formatRemaining, isFocusActive } from './lib/focus.js';
import { shieldSvg } from './lib/shield.js';

const COPY = {
  scanning:    { title: 'Scanning',        text: 'Checking this website for threats.' },
  safe:        { title: 'Verified safe',   text: 'Google found no known threats on this website.' },
  clear:       { title: 'Looks clear',     text: 'Nothing suspicious found. Scanned on this device.' },
  suspicious:  { title: 'Be careful',      text: 'This website could be trying to trick you.' },
  dangerous:   { title: 'Dangerous',       text: 'This unsafe website is blocked.' },
  unchecked:   { title: 'Not checked',     text: 'Nuvo could not check this website yet.' },
  focus:       { title: 'Focus Mode',      text: 'Blocked while Focus Mode is active.' },
  off:         { title: 'Protection off',  text: 'Turn protection back on to scan websites.' },
  unsupported: { title: 'Not a website',   text: 'Nuvo only checks websites.' },
};

const $ = (id) => document.getElementById(id);
let lastState = null;
let currentTabId = null;

function applyTheme(choice) {
  const dark = choice === 'dark' || (choice !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

// Counts a number up (or down) so changes feel alive.
function countTo(el, target) {
  const from = Number(el.textContent) || 0;
  if (from === target || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = target;
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / 450);
    el.textContent = Math.round(from + (target - from) * (1 - (1 - t) ** 3));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function render({ state, domain, explanation, enabled, stats, focus, hasKey }) {
  const copy = COPY[state] || COPY.unchecked;
  const changed = state !== lastState;
  lastState = state;

  $('status').dataset.state = state;
  $('title').textContent = copy.title;
  $('title').classList.toggle('scanning', state === 'scanning');
  $('explain').textContent = explanation || copy.text;
  $('domain').textContent = domain;

  // Only redraw the shield when the state changes, so its animation plays once.
  if (changed) {
    const tile = $('tile');
    tile.innerHTML = shieldSvg(state);
    tile.className = 'tile pop' + (state === 'dangerous' ? ' shake' : '');
    const orb = $('orb');
    orb.classList.remove('settled');
    if (state !== 'scanning') {
      void orb.offsetWidth; // restart the burst animation
      orb.classList.add('settled');
    }
  }

  const modes = {
    safe: 'Verified by Google Safe Browsing',
    clear: hasKey ? 'Checked on this device · Google unavailable' : 'Checked on this device only',
  };
  $('mode').textContent = modes[state] || '';
  $('upgrade').classList.toggle('hidden', !(state === 'clear' && !hasKey));

  $('toggle').checked = enabled;
  $('protectionLabel').textContent = enabled ? 'On' : 'Off';
  countTo($('statChecked'), stats?.checkedCount ?? 0);
  countTo($('statSuspicious'), stats?.suspiciousCount ?? 0);
  countTo($('statBlocked'), stats?.blockedSecurityCount ?? 0);

  const focusBtn = $('focusBtn');
  if (isFocusActive(focus, Date.now())) {
    focusBtn.classList.add('active');
    focusBtn.textContent = focus.endsAt ? `Focus · ${formatRemaining(focus.endsAt)}` : 'Focus · On';
  } else {
    focusBtn.classList.remove('active');
    focusBtn.textContent = 'Focus Mode';
  }
}

async function load() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTabId = tab?.id ?? null;
  const { theme } = await chrome.storage.local.get({ theme: 'system' });
  applyTheme(theme);

  const status = await chrome.runtime.sendMessage({ type: 'status' });
  const enabled = Boolean(status?.enabled);
  const base = { enabled, stats: status?.stats || {}, focus: status?.focus || {}, hasKey: Boolean(status?.hasKey) };

  const url = parseUrl(tab?.url || '');
  const isFocusPage = (tab?.url || '').includes('focus-blocked.html');
  const isExtPage = !url && (tab?.url || '').includes('-extension://');

  if (!url) {
    render({
      ...base,
      state: isFocusPage ? 'focus' : isExtPage ? 'off' : 'unsupported',
      domain: isFocusPage ? 'Distraction blocked' : isExtPage ? 'Nuvo page' : 'This page',
      explanation: isExtPage ? 'Nuvo is running. Visit a website to scan it.' : '',
    });
    return;
  }

  const key = `tab:${tab.id}`;
  const stored = (await chrome.storage.session.get(key))[key];
  const sameSite = Boolean(stored && stored.host === url.hostname);

  let state = 'scanning';
  if (!enabled) state = 'off';
  else if (sameSite && stored.verdict) state = stored.verdict;

  render({
    ...base,
    state,
    domain: url.hostname,
    explanation: sameSite && enabled && state !== 'scanning' ? stored.reason || '' : '',
  });
}

$('toggle').addEventListener('change', async (event) => {
  await chrome.runtime.sendMessage({ type: 'setEnabled', enabled: event.target.checked });
  await load();
});

const openOptions = (hash = '') => chrome.tabs.create({ url: chrome.runtime.getURL(`options.html${hash}`) });
$('settingsIcon').addEventListener('click', () => openOptions());
$('settingsBtn').addEventListener('click', () => openOptions());
$('focusBtn').addEventListener('click', () => openOptions('#focus'));
$('upgrade').addEventListener('click', () => openOptions('#protection'));

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', load);

// Live updates: when the scan finishes while the popup is open, it animates to the result.
let refreshTimer = null;
chrome.storage.onChanged.addListener((changes, area) => {
  const relevant = (area === 'session' && currentTabId != null && `tab:${currentTabId}` in changes) ||
    (area === 'local' && ('stats' in changes || 'enabled' in changes));
  if (!relevant) return;
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => load().catch(() => {}), 120);
});

load().catch((err) => {
  console.error('Nuvo popup:', err);
  render({
    state: 'unchecked', domain: 'Unavailable', explanation: 'Nuvo could not load this page.',
    enabled: true, stats: {}, focus: {}, hasKey: false,
  });
});
