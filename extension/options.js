import { formatRemaining, isFocusActive } from './lib/focus.js';

const $ = (id) => document.getElementById(id);

function applyTheme(choice) {
  const dark = choice === 'dark' || (choice !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function toast(el, message, isError = false) {
  el.textContent = message;
  el.style.color = isError ? 'var(--danger)' : 'var(--accent)';
  setTimeout(() => { if (el.textContent === message) el.textContent = ''; }, 3500);
}

// Friendly, non-technical status for Website Security.
function describeSecurity(status) {
  if (!status.enabled) {
    return { text: 'Website protection is turned off.', tone: 'warn' };
  }
  if (!status.hasKey) {
    return {
      text: 'Every website is scanned on this device. Add a free Google key below to get the solid green tick (verified by Google).',
      tone: 'warn',
    };
  }
  const remote = status.remote || {};
  if (remote.lastStatus === 'auth-error') {
    return {
      text: "Google didn't accept your key, so websites are only scanned on this device. Re-enter the key below.",
      tone: 'warn',
    };
  }
  if (
    status.offline ||
    remote.lastStatus === 'error' ||
    remote.lastStatus === 'offline' ||
    (remote.retryAt && remote.retryAt > Date.now())
  ) {
    return {
      text: 'Google is temporarily unreachable. Websites are still scanned on this device.',
      tone: 'warn',
    };
  }
  return {
    text: 'Google verification is active. Safe websites get the solid green tick.',
    tone: 'ok',
  };
}

let focusTimer = null;

function selectedDurationMinutes() {
  const val = $('focusDuration').value;
  if (val === 'custom') {
    const num = Math.round(Number($('customMinutes').value) || 45);
    return Math.max(1, Math.min(1440, num));
  }
  return Number(val);
}

function syncDurationSelect(mins) {
  const presets = ['25', '60', '120', '240', '0'];
  const str = String(mins);
  if (presets.includes(str)) {
    $('focusDuration').value = str;
    $('customDurationWrap').classList.add('hidden');
  } else {
    $('focusDuration').value = 'custom';
    $('customMinutes').value = mins || 45;
    $('customDurationWrap').classList.remove('hidden');
  }
}

function renderFocus(focus) {
  const active = isFocusActive(focus, Date.now());
  $('focusToggle').checked = active;
  $('focusDuration').disabled = active;
  $('customMinutes').disabled = active;
  $('focusInput').disabled = active;
  $('addFocusBtn').disabled = active;

  if (active) {
    $('focusStateLabel').textContent = 'Focus Mode is ON';
    $('focusCountdown').textContent = focus.endsAt
      ? `${formatRemaining(focus.endsAt)} remaining — list is locked.`
      : 'Active until you turn it off — list is locked.';
  } else {
    $('focusStateLabel').textContent = 'Focus Mode is OFF';
    $('focusCountdown').textContent = "Pick a duration and toggle ON when you're ready.";
    syncDurationSelect(focus.durationMinutes ?? 25);
  }

  const list = $('focusList');
  list.innerHTML = '';
  const sites = focus.sites || [];
  for (const site of sites) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = site;

    const actions = document.createElement('div');
    actions.className = 'item-actions';

    const editBtn = document.createElement('button');
    editBtn.className = 'pill-btn quiet sm';
    editBtn.textContent = 'Edit';
    editBtn.disabled = active;
    editBtn.addEventListener('click', async () => {
      const updated = prompt('Edit website:', site);
      if (updated === null || updated.trim() === site) return;
      const res = await chrome.runtime.sendMessage({ type: 'editFocusSite', oldSite: site, newSite: updated });
      if (!res?.ok) {
        toast($('focusToast'), res?.error || 'Could not update website.', true);
        return;
      }
      toast($('focusToast'), `Updated to ${res.domain}.`);
      await refreshAll();
    });

    const removeBtn = document.createElement('button');
    removeBtn.className = 'pill-btn danger sm';
    removeBtn.textContent = 'Remove';
    removeBtn.disabled = active;
    removeBtn.addEventListener('click', async () => {
      const res = await chrome.runtime.sendMessage({ type: 'removeFocusSite', site });
      if (!res?.ok) {
        toast($('focusToast'), res?.error || 'Could not remove website.', true);
        return;
      }
      await refreshAll();
    });

    actions.append(editBtn, removeBtn);
    li.append(name, actions);
    list.append(li);
  }

  $('emptyFocus').classList.toggle('hidden', sites.length > 0);
}

async function renderBlocked() {
  const { blocked } = await chrome.storage.local.get({ blocked: {} });
  const hosts = Object.keys(blocked).sort((a, b) => blocked[b].at - blocked[a].at);
  $('blockedCount').textContent = hosts.length;

  const list = $('blockedList');
  list.innerHTML = '';
  for (const host of hosts) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = host;

    // Reason tag
    const reason = blocked[host].reason || '';
    if (reason) {
      const tag = document.createElement('small');
      tag.style.cssText = 'color:var(--muted);font-size:11px;display:block;margin-top:2px;';
      tag.textContent = reason.length > 60 ? reason.slice(0, 60) + '…' : reason;
      name.appendChild(tag);
    }

    const button = document.createElement('button');
    button.className = 'pill-btn quiet sm';
    button.textContent = 'Unblock';
    button.addEventListener('click', async () => {
      await chrome.runtime.sendMessage({ type: 'unblock', host });
      await refreshAll();
    });
    li.append(name, button);
    list.append(li);
  }

  $('emptyBlocked').classList.toggle('hidden', hosts.length > 0);
  $('clearAll').classList.toggle('hidden', hosts.length === 0);
}

// ── Suspicious History ──────────────────────────────────────────────────────

function verdictBadge(verdict) {
  const cfg = {
    dangerous: { label: 'Dangerous', color: 'var(--danger)', bg: 'var(--danger-bg)' },
    suspicious: { label: 'Suspicious', color: 'var(--warn)', bg: 'var(--warn-bg)' },
  };
  const c = cfg[verdict] || { label: verdict, color: 'var(--muted)', bg: 'var(--idle-bg)' };
  const span = document.createElement('span');
  span.textContent = c.label;
  span.style.cssText = `font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:${c.bg};color:${c.color};white-space:nowrap;`;
  return span;
}

function timeAgo(ts) {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

async function renderHistory() {
  let history = [];
  try {
    const res = await chrome.runtime.sendMessage({ type: 'getHistory' });
    history = res?.history || [];
  } catch {
    history = [];
  }

  const list = $('historyList');
  list.innerHTML = '';

  const empty = $('emptyHistory');
  const selectAllWrap = $('selectAllWrap');
  const blockSelectedBtn = $('blockSelected');

  if (history.length === 0) {
    empty.style.display = 'block';
    selectAllWrap.style.display = 'none';
    blockSelectedBtn.style.display = 'none';
    return;
  }

  empty.style.display = 'none';
  selectAllWrap.style.display = 'flex';
  blockSelectedBtn.style.display = '';
  $('selectAll').checked = false;

  // Get already-blocked hosts to mark them.
  const { blocked } = await chrome.storage.local.get({ blocked: {} });

  for (const entry of history) {
    const { host, verdict, reason, at } = entry;
    const isBlocked = Object.prototype.hasOwnProperty.call(blocked, host);

    const li = document.createElement('li');
    li.style.flexWrap = 'wrap';
    li.style.gap = '8px';

    // Checkbox for selection.
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.style.cssText = 'width:16px;height:16px;accent-color:var(--accent);flex-shrink:0;cursor:pointer;';
    cb.dataset.host = host;
    cb.disabled = isBlocked;
    cb.addEventListener('change', updateSelectAllState);
    li.appendChild(cb);

    // Info column.
    const info = document.createElement('div');
    info.style.cssText = 'flex:1;min-width:0;';

    const nameRow = document.createElement('div');
    nameRow.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';

    const domainSpan = document.createElement('span');
    domainSpan.style.cssText = 'font-weight:700;word-break:break-all;';
    domainSpan.textContent = host;
    nameRow.appendChild(domainSpan);
    nameRow.appendChild(verdictBadge(verdict));

    if (isBlocked) {
      const blockedTag = document.createElement('span');
      blockedTag.style.cssText = 'font-size:11px;color:var(--safe);font-weight:700;';
      blockedTag.textContent = '✓ Blocked';
      nameRow.appendChild(blockedTag);
    }

    info.appendChild(nameRow);

    if (reason) {
      const reasonEl = document.createElement('div');
      reasonEl.style.cssText = 'font-size:12px;color:var(--muted);margin-top:3px;line-height:1.4;';
      reasonEl.textContent = reason.length > 90 ? reason.slice(0, 90) + '…' : reason;
      info.appendChild(reasonEl);
    }

    const timeEl = document.createElement('div');
    timeEl.style.cssText = 'font-size:11px;color:var(--muted);margin-top:2px;';
    timeEl.textContent = timeAgo(at);
    info.appendChild(timeEl);

    li.appendChild(info);

    // Action buttons.
    const actions = document.createElement('div');
    actions.className = 'item-actions';

    if (!isBlocked) {
      const blockBtn = document.createElement('button');
      blockBtn.className = 'pill-btn danger sm';
      blockBtn.textContent = 'Block';
      blockBtn.addEventListener('click', async () => {
        blockBtn.disabled = true;
        const res = await chrome.runtime.sendMessage({
          type: 'blockMultiple',
          hosts: [host],
          reason: reason || `Blocked from suspicious history: ${verdict}`,
        });
        if (res?.ok) {
          toast($('historyToast'), `${host} blocked.`);
          await renderHistory();
          await renderBlocked();
        } else {
          blockBtn.disabled = false;
          toast($('historyToast'), 'Could not block website.', true);
        }
      });
      actions.appendChild(blockBtn);
    }

    const removeBtn = document.createElement('button');
    removeBtn.className = 'pill-btn quiet sm';
    removeBtn.textContent = 'Remove';
    removeBtn.addEventListener('click', async () => {
      await chrome.runtime.sendMessage({ type: 'removeHistoryEntry', host });
      await renderHistory();
    });
    actions.appendChild(removeBtn);

    li.appendChild(actions);
    list.appendChild(li);
  }
}

function updateSelectAllState() {
  const checkboxes = [...$('historyList').querySelectorAll('input[type="checkbox"]:not(:disabled)')];
  const allChecked = checkboxes.length > 0 && checkboxes.every((cb) => cb.checked);
  $('selectAll').checked = allChecked;
  $('selectAll').indeterminate = !allChecked && checkboxes.some((cb) => cb.checked);
}

$('selectAll').addEventListener('change', (e) => {
  $('historyList').querySelectorAll('input[type="checkbox"]:not(:disabled)').forEach((cb) => {
    cb.checked = e.target.checked;
  });
});

$('blockSelected').addEventListener('click', async () => {
  const checked = [...$('historyList').querySelectorAll('input[type="checkbox"]:checked:not(:disabled)')];
  const hosts = checked.map((cb) => cb.dataset.host).filter(Boolean);
  if (hosts.length === 0) {
    toast($('historyToast'), 'Select at least one website to block.', true);
    return;
  }
  $('blockSelected').disabled = true;
  const res = await chrome.runtime.sendMessage({
    type: 'blockMultiple',
    hosts,
    reason: 'Blocked from suspicious history.',
  });
  if (res?.ok) {
    toast($('historyToast'), `Blocked ${res.blockedCount} website${res.blockedCount !== 1 ? 's' : ''}.`);
    await renderHistory();
    await renderBlocked();
  } else {
    toast($('historyToast'), 'Could not block websites.', true);
  }
  $('blockSelected').disabled = false;
});

$('clearHistory').addEventListener('click', async () => {
  if (!confirm('Clear all suspicious history? This cannot be undone.')) return;
  await chrome.runtime.sendMessage({ type: 'clearHistory' });
  toast($('historyToast'), 'History cleared.');
  await renderHistory();
});

// ── Main refresh ────────────────────────────────────────────────────────────

async function refreshAll() {
  const status = await chrome.runtime.sendMessage({ type: 'status' });
  if (!status?.ok) return;

  $('enabledToggle').checked = status.enabled;
  const { text, tone } = describeSecurity(status);
  const line = $('statusLine');
  line.textContent = text;
  line.dataset.tone = tone;

  renderFocus(status.focus || {});
  await renderBlocked();
  await renderHistory();

  clearInterval(focusTimer);
  if (isFocusActive(status.focus, Date.now()) && status.focus.endsAt > 0) {
    focusTimer = setInterval(() => {
      const left = formatRemaining(status.focus.endsAt);
      if (status.focus.endsAt <= Date.now()) {
        clearInterval(focusTimer);
        refreshAll().catch(() => {});
      } else {
        $('focusCountdown').textContent = `${left} remaining — list is locked.`;
      }
    }, 1000);
  }
}

async function init() {
  const { theme, apiKey } = await chrome.storage.local.get({ theme: 'system', apiKey: '' });
  applyTheme(theme);
  $('theme').value = theme;
  $('apiKey').value = apiKey;
  await refreshAll();

  // Scroll to hash section if present (e.g. options.html#focus, options.html#history).
  if (location.hash === '#protection') $('keybox').open = true;
  if (location.hash) {
    const target = document.querySelector(location.hash);
    if (target) setTimeout(() => target.scrollIntoView({ behavior: 'smooth' }), 150);
  }
}

// ── Event listeners ─────────────────────────────────────────────────────────

$('enabledToggle').addEventListener('change', async (e) => {
  await chrome.runtime.sendMessage({ type: 'setEnabled', enabled: e.target.checked });
  await refreshAll();
});

$('focusToggle').addEventListener('change', async (e) => {
  const enabled = e.target.checked;
  const res = await chrome.runtime.sendMessage({
    type: 'setFocusEnabled',
    enabled,
    durationMinutes: selectedDurationMinutes(),
  });
  if (!res?.ok) {
    toast($('focusToast'), res?.error || 'Could not update Focus Mode.', true);
  }
  await refreshAll();
});

$('focusDuration').addEventListener('change', async () => {
  const isCustom = $('focusDuration').value === 'custom';
  $('customDurationWrap').classList.toggle('hidden', !isCustom);
  const res = await chrome.runtime.sendMessage({
    type: 'setFocusDuration',
    durationMinutes: selectedDurationMinutes(),
  });
  if (!res?.ok) toast($('focusToast'), res?.error || 'Could not update duration.', true);
});

$('customMinutes').addEventListener('change', async () => {
  await chrome.runtime.sendMessage({
    type: 'setFocusDuration',
    durationMinutes: selectedDurationMinutes(),
  });
});

async function handleAddFocus() {
  const raw = $('focusInput').value.trim();
  if (!raw) return;
  const parts = raw.split(/[\s,]+/).filter(Boolean);
  let lastError = '';
  let addedCount = 0;
  for (const part of parts) {
    const res = await chrome.runtime.sendMessage({ type: 'addFocusSite', site: part });
    if (res?.ok) addedCount += 1;
    else lastError = res?.error || 'Could not add website.';
  }
  if (addedCount > 0) $('focusInput').value = '';
  if (lastError) toast($('focusToast'), lastError, true);
  else if (addedCount > 0) toast($('focusToast'), addedCount === 1 ? 'Website added to Focus Mode.' : `Added ${addedCount} websites.`);
  await refreshAll();
}

$('addFocusBtn').addEventListener('click', handleAddFocus);
$('focusInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') handleAddFocus(); });

$('theme').addEventListener('change', async (e) => {
  await chrome.storage.local.set({ theme: e.target.value });
  applyTheme(e.target.value);
});

$('saveKey').addEventListener('click', async () => {
  const key = $('apiKey').value.trim();
  if (key && !/^[A-Za-z0-9_\-]{20,128}$/.test(key)) {
    toast($('keyToast'), "That doesn't look like a valid API key.", true);
    return;
  }
  $('saveKey').disabled = true;
  toast($('keyToast'), key ? 'Checking your key with Google…' : 'Removing key…');
  const res = await chrome.runtime.sendMessage({ type: 'setApiKey', apiKey: key });
  $('saveKey').disabled = false;
  if (!res?.ok) {
    toast($('keyToast'), res?.error || 'Could not save the key.', true);
  } else if (!key) {
    toast($('keyToast'), 'Key removed.');
  } else if (res.verified) {
    toast($('keyToast'), 'Key works. Websites can now be verified by Google.');
  } else {
    toast($('keyToast'), "Key saved, but Google couldn't be reached to confirm it right now.");
  }
  await refreshAll();
});

$('removeKey').addEventListener('click', async () => {
  $('apiKey').value = '';
  await chrome.runtime.sendMessage({ type: 'setApiKey', apiKey: '' });
  toast($('keyToast'), 'Key removed.');
  await refreshAll();
});

$('resetStats').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'resetStats' });
  toast($('privacyToast'), 'Statistics reset.');
  await renderHistory();
});

$('clearCache').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'clearCache' });
  toast($('privacyToast'), 'Check cache cleared.');
});

$('clearAll').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'clearBlocked' });
  await refreshAll();
});

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', init);

init().catch((err) => {
  console.error('Nuvo settings:', err);
  toast($('privacyToast'), 'Could not load settings.', true);
});
