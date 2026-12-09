import { shieldSvg } from './lib/shield.js';

// warning.js — handles both suspicious and dangerous warning pages.
// The verdict is passed via the URL hash so warning.html can style itself
// before JS runs; it is also read from the pending state stored by background.js.

const $ = (id) => document.getElementById(id);


(async () => {
  // Apply theme first so there's no flash.
  try {
    const { theme } = await chrome.storage.local.get({ theme: 'system' });
    const dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch {
    // theme not critical
  }

  // Get the current tab's ID.
  let tabId;
  try {
    const tab = await chrome.tabs.getCurrent();
    tabId = tab?.id;
  } catch {
    // fallback: query the active tab
    try {
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
      tabId = active?.id;
    } catch { /* ignore */ }
  }

  // Load warning info from background service worker.
  let info = {};
  try {
    if (tabId != null) {
      const res = await chrome.runtime.sendMessage({ type: 'getWarning', tabId });
      if (res?.ok !== false) info = res || {};
    }
  } catch {
    // Service worker may have restarted; show generic message.
  }

  // Determine verdict from info, with URL-hash fallback for the initial
  // body[data-verdict] that was set server-side (before JS ran).
  const isSuspicious = (info?.verdict || document.body.dataset.verdict) === 'suspicious';

  // Update body verdict so CSS styles apply.
  document.body.dataset.verdict = isSuspicious ? 'suspicious' : 'dangerous';

  // Fill in the domain badge.
  const host = info?.host || new URLSearchParams(location.search).get('host') || '';
  if (host) $('host').textContent = host;

  // Update heading, icons, and copy based on verdict.
  if (isSuspicious) {
    document.title = 'Nuvo – Suspicious website';
    $('warnTile').dataset.state = 'suspicious';
    $('warnTile').className = 'tile pop';
    $('warnTile').innerHTML = shieldSvg('suspicious');
    $('heading').textContent = 'Hold up! This looks suspicious.';
    $('why').textContent = info?.reason || 'This website may be trying to steal your information or trick you.';
    $('plain').textContent = 'Double-check the web address before entering any personal details, passwords, or payment info.';
    // For suspicious: show Block button immediately, no checkbox needed for Continue.
    $('blockSite').classList.remove('hidden');
    $('ackRow').classList.add('hidden');
    $('continue').disabled = false;
    $('overrideNotice').textContent = 'You can block this website permanently or continue at your own risk.';
  } else {
    // Dangerous.
    document.title = 'Nuvo – Dangerous website blocked';
    $('warnTile').dataset.state = 'dangerous';
    $('warnTile').innerHTML = shieldSvg('dangerous');
    $('heading').textContent = 'Dangerous website blocked';
    $('why').textContent = info?.reason || 'Nuvo found strong signs of a phishing scam or malware on this website.';
    $('plain').textContent = 'Dangerous sites can steal passwords, payment card details, or install harmful software on your device.';
    // For dangerous: show Block button, require acknowledgement before Continue.
    $('blockSite').classList.remove('hidden');
    $('ackRow').classList.remove('hidden');
    $('continue').disabled = true;
    $('overrideNotice').textContent = 'Continuing grants temporary access for 10 minutes. Nuvo will keep the warning for next time.';
  }

  // Show Google attribution if flagged by Google Safe Browsing.
  if (info?.googleFlagged) $('attrib').classList.remove('hidden');

  // ── Button listeners ────────────────────────────────────────────────────

  $('back').addEventListener('click', () => {
    if (tabId != null) {
      chrome.runtime.sendMessage({ type: 'goBack', tabId }).catch(() => {});
    } else {
      history.back();
    }
  });

  $('blockSite').addEventListener('click', async () => {
    $('blockSite').disabled = true;
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'blockFromWarning',
        tabId,
        host: info?.host || host,
      });
      if (res?.ok) {
        $('blockSite').textContent = 'Blocked';
        $('blockToast').textContent = `${res.host} is now blocked. Future visits will be stopped automatically.`;
        $('blockToast').style.color = 'var(--safe)';
        // Redirect to safety after a short pause.
        setTimeout(() => {
          chrome.runtime.sendMessage({ type: 'goBack', tabId }).catch(() => { location.href = 'https://www.google.com/'; });
        }, 1800);
      } else {
        $('blockSite').disabled = false;
        $('blockToast').textContent = res?.error || 'Could not block this website.';
        $('blockToast').style.color = 'var(--danger)';
      }
    } catch (err) {
      $('blockSite').disabled = false;
      $('blockToast').textContent = 'Could not connect to Nuvo. Try again.';
      $('blockToast').style.color = 'var(--danger)';
    }
  });

  $('ack').addEventListener('change', (event) => {
    $('continue').disabled = !event.target.checked;
  });

  $('continue').addEventListener('click', async () => {
    $('continue').disabled = true;
    try {
      const result = await chrome.runtime.sendMessage({ type: 'override', tabId });
      if (!result?.ok) {
        $('continue').disabled = false;
        $('why').textContent = result?.error || 'Nuvo could not open this website.';
      }
    } catch {
      $('continue').disabled = false;
      $('why').textContent = 'Could not connect to Nuvo. Try again.';
    }
  });
})();
