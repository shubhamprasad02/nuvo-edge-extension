// Nuvo service worker.
//
// Combines two simple goals:
//   1. Website protection: local analysis + optional Google Safe Browsing,
//      honest status indicators, and blocking of confirmed threats.
//   2. Focus Mode: strict distraction blocking with timers and persistence.

import { classify, parseUrl, registrableDomain, sanitizeUrlForRemote, VERDICT } from './lib/engine.js';
import { lookupUrl } from './lib/safebrowsing.js';
import * as toolbar from './lib/toolbar.js';
import {
  CLEAN_CACHE_MS,
  DEFAULT_REMOTE,
  cacheKey,
  nextBackoffMs,
  pruneCache,
  readCache,
  takeBudget,
  writeCache,
} from './lib/policy.js';
import {
  DEFAULT_FOCUS,
  addFocusDomain,
  editFocusDomain,
  isFocusActive,
  matchesFocusDomain,
  removeFocusDomain,
} from './lib/focus.js';
import {
  DEFAULT_STATS,
  recordCheckedHost,
  recordFocusBlock,
  recordSecurityBlock,
  recordSuspiciousVisit,
} from './lib/stats.js';

const DEFAULTS = {
  enabled: true,
  apiKey: '',
  theme: 'system',
  blocked: {},          // host -> { id, reason, at, googleFlagged }
  nextRuleId: 1000,
  remote: DEFAULT_REMOTE,
  lookupCache: {},      // sha256(sanitizedUrl) -> { match, expires }
  focus: DEFAULT_FOCUS,
  stats: DEFAULT_STATS,
};

const MAX_BLOCKED = 200;
const ALLOW_RULE_OFFSET = 500000;
const FOCUS_RULE_OFFSET = 600000;
const ALLOW_MINUTES = 10;
const SWEEP_MINUTES = 30;
const HOST_PATTERN = /^[a-z0-9.-]+$/;
const FALLBACK_HOME = 'https://www.google.com/';

// Serialise storage and rule writes so overlapping events cannot interleave.
let chain = Promise.resolve();
function serial(task) {
  const run = chain.then(task);
  chain = run.catch(() => {});
  return run;
}

const tabNavTokens = new Map();
const navStarts = new Map();
let navCounter = 0;

function nextNavToken(tabId) {
  navCounter += 1;
  tabNavTokens.set(tabId, navCounter);
  return navCounter;
}

// A result is only used if no newer navigation has started in that tab. Tokens
// alone decide this. Comparing tab URLs here used to make results disappear
// silently whenever the browser reported the address a moment late.
async function isCurrentTabNav(tabId, token) {
  return tabNavTokens.get(tabId) === token;
}

const getSettings = () => chrome.storage.local.get(DEFAULTS);
const sessionKey = (tabId) => `tab:${tabId}`;
const pendingKey = (tabId) => `pending:${tabId}`;
const hostOf = (url) => parseUrl(url)?.hostname || '';

function findHostEntry(map, host) {
  if (!map || !host) return null;
  let candidate = host.toLowerCase();
  while (candidate) {
    if (Object.prototype.hasOwnProperty.call(map, candidate)) {
      return { matchedHost: candidate, entry: map[candidate] };
    }
    const dot = candidate.indexOf('.');
    if (dot === -1) break;
    candidate = candidate.slice(dot + 1);
  }
  return null;
}

// ---------- Declarative blocking ----------

function blockRule(host, id) {
  return {
    id,
    priority: 1,
    action: { type: 'redirect', redirect: { extensionPath: '/warning.html' } },
    condition: { urlFilter: `||${host}^`, resourceTypes: ['main_frame'] },
  };
}

function allowRule(host, id) {
  return {
    id,
    priority: 2,
    action: { type: 'allow' },
    condition: { urlFilter: `||${host}^`, resourceTypes: ['main_frame'] },
  };
}

function focusBlockRule(domain, id) {
  return {
    id,
    priority: 3,
    action: { type: 'redirect', redirect: { extensionPath: '/focus-blocked.html' } },
    condition: { urlFilter: `||${domain}^`, resourceTypes: ['main_frame'] },
  };
}

// Rebuild security + Focus Mode dynamic rules from storage while preserving
// active non-expired temporary security overrides.
async function resyncRules() {
  const settings = await getSettings();
  const { enabled, blocked } = settings;
  const focus = await ensureFocusFresh(settings.focus);
  const { allowed = {} } = await chrome.storage.session.get('allowed');
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const now = Date.now();

  const addRules = [];
  if (enabled) {
    for (const [host, entry] of Object.entries(blocked)) {
      if (HOST_PATTERN.test(host)) addRules.push(blockRule(host, entry.id));
    }
    for (const [host, entry] of Object.entries(allowed)) {
      if (entry && entry.until > now && HOST_PATTERN.test(host) && findHostEntry(blocked, host)) {
        addRules.push(allowRule(host, entry.ruleId));
      }
    }
  }

  if (isFocusActive(focus, now)) {
    focus.sites.forEach((domain, idx) => {
      if (HOST_PATTERN.test(domain)) {
        addRules.push(focusBlockRule(domain, FOCUS_RULE_OFFSET + idx));
      }
    });
  }

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map((rule) => rule.id),
    addRules,
  });
}

async function blockHostNow(host, reason, googleFlagged = false, { force = false } = {}) {
  const settings = await getSettings();
  if ((!settings.enabled && !force) || !HOST_PATTERN.test(host) || settings.blocked[host]) return false;

  const blocked = { ...settings.blocked };
  const removeRuleIds = [];
  const keys = Object.keys(blocked);
  if (keys.length >= MAX_BLOCKED) {
    const oldest = keys.sort((a, b) => blocked[a].at - blocked[b].at)[0];
    removeRuleIds.push(blocked[oldest].id);
    delete blocked[oldest];
  }

  const id = settings.nextRuleId;
  blocked[host] = { id, reason, at: Date.now(), googleFlagged };
  const nextStats = await recordSecurityBlock(settings.stats, host);
  await chrome.storage.local.set({ blocked, nextRuleId: id + 1, stats: nextStats });
  if (settings.enabled) {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds,
      addRules: [blockRule(host, id)],
    });
  }
  return true;
}

// ---------- Focus Mode lifecycle ----------

async function ensureFocusFresh(focusInput) {
  const focus = { ...DEFAULT_FOCUS, ...(focusInput || {}) };
  if (focus.enabled && focus.endsAt > 0 && focus.endsAt <= Date.now()) {
    const expired = { ...focus, enabled: false, endsAt: 0 };
    await chrome.storage.local.set({ focus: expired });
    await chrome.alarms.clear('sg-focus-end');
    return expired;
  }
  return focus;
}

async function enforceFocusOnOpenTabs(focus) {
  if (!isFocusActive(focus, Date.now())) return;
  const tabs = await chrome.tabs.query({});
  const focusPage = chrome.runtime.getURL('focus-blocked.html');

  for (const tab of tabs) {
    if (!tab.id || !tab.url) continue;
    const host = hostOf(tab.url);
    const matched = matchesFocusDomain(focus.sites, host);
    if (matched) {
      await serial(async () => {
        const { stats } = await getSettings();
        await chrome.storage.local.set({ stats: recordFocusBlock(stats) });
      });
      await setTabState(tab.id, { verdict: 'focus', url: tab.url, host, reason: 'Blocked by Focus Mode.' });
      try {
        await chrome.tabs.update(tab.id, { url: `${focusPage}?site=${encodeURIComponent(matched)}` });
      } catch {
        // Tab closed before redirect.
      }
    }
  }
}

// ---------- Toolbar indicator ----------

// Paints a tab's toolbar icon. With animate, a running scan ends with a pop.
async function paintAction(tabId, verdict, { animate = false } = {}) {
  if (animate) await toolbar.settle(tabId, verdict);
  else await toolbar.paintStatic(tabId, verdict);
}

// The last page that actually finished loading in a tab. While a scan is running
// the stored state describes the NEW page, so the old one is kept in from/fromVerdict.
function lastPage(state = {}) {
  return state.verdict === 'scanning'
    ? { url: state.from, verdict: state.fromVerdict }
    : { url: state.url, verdict: state.verdict };
}

// Marks a tab as "being scanned" and starts the toolbar animation.
async function beginScan(tabId, url) {
  const before = lastPage(await getTabState(tabId));
  await chrome.storage.session.set({
    [sessionKey(tabId)]: {
      verdict: 'scanning', url, host: hostOf(url), from: before.url, fromVerdict: before.verdict,
    },
  });
  toolbar.startScan(tabId);
}

async function getTabState(tabId) {
  const key = sessionKey(tabId);
  return (await chrome.storage.session.get(key))[key] || {};
}

async function setTabState(tabId, state) {
  await chrome.storage.session.set({ [sessionKey(tabId)]: state });
  // The toolbar animation finishes on its own. It must never hold up the logic
  // that follows (blocking, redirecting to the warning page, statistics).
  paintAction(tabId, state.verdict, { animate: toolbar.isScanning(tabId) }).catch(() => {});
}

async function savePending(tabId, info) {
  await chrome.storage.session.set({ [pendingKey(tabId)]: info });
}

function displayVerdict(enabled, state) {
  if (state.verdict === 'focus') return 'focus';
  if (!enabled) return 'off';
  if (!state.verdict || state.verdict === 'off') return 'unchecked';
  return state.verdict; // includes 'scanning', which restarts the animation
}

async function refreshAllTabs(enabled) {
  const tabs = await chrome.tabs.query({});
  const all = await chrome.storage.session.get(null);
  for (const tab of tabs) {
    await paintAction(tab.id, displayVerdict(enabled, all[sessionKey(tab.id)] || {}));
  }
}

// ---------- Deliberate overrides (security warnings only, never Focus Mode) ----------

async function isAllowed(host) {
  const { allowed = {} } = await chrome.storage.session.get('allowed');
  const found = findHostEntry(allowed, host);
  return Boolean(found && found.entry.until > Date.now());
}

// ---------- Threat-intelligence lookups ----------

async function remoteLookup(url, settings) {
  if (!settings.apiKey) return { status: 'no-key', match: null };
  if (navigator.onLine === false) return { status: 'offline', match: null };

  const cleanUrl = sanitizeUrlForRemote(url) || url;
  const now = Date.now();
  const key = await cacheKey(cleanUrl);
  const { lookupCache } = await chrome.storage.local.get({ lookupCache: {} });
  const hit = readCache(lookupCache, key, now);
  if (hit) return { status: 'cached', match: hit.match };

  const gate = await serial(async () => {
    const { remote } = await chrome.storage.local.get({ remote: DEFAULT_REMOTE });
    if (remote.retryAt > now) return { proceed: false, status: 'backoff', retryAt: remote.retryAt };
    const budget = takeBudget(remote, now);
    const nextRemote = budget.allowed
      ? budget.health
      : { ...budget.health, lastStatus: budget.reason };
    await chrome.storage.local.set({ remote: nextRemote });
    return budget.allowed ? { proceed: true } : { proceed: false, status: budget.reason };
  });
  if (!gate.proceed) return { status: gate.status, match: null, retryAt: gate.retryAt || 0 };

  try {
    const result = await lookupUrl(cleanUrl, settings.apiKey);
    await serial(async () => {
      const { remote, lookupCache: cache } = await chrome.storage.local.get({ remote: DEFAULT_REMOTE, lookupCache: {} });
      const ttl = result.match ? result.cacheMs : CLEAN_CACHE_MS;
      await chrome.storage.local.set({
        remote: { ...remote, failures: 0, retryAt: 0, lastStatus: 'checked', lastSuccess: Date.now(), lastError: '' },
        lookupCache: writeCache(cache, key, result.match, ttl, Date.now()),
      });
    });
    return { status: 'checked', match: result.match };
  } catch (err) {
    const kind = err.kind || 'error';
    await serial(async () => {
      const { remote } = await chrome.storage.local.get({ remote: DEFAULT_REMOTE });
      const next = { ...remote, lastError: err.message };
      if (kind === 'network') {
        next.lastStatus = 'offline';
      } else {
        next.failures = remote.failures + 1;
        next.retryAt = Date.now() + nextBackoffMs(next.failures);
        next.lastStatus = kind === 'auth' ? 'auth-error' : 'error';
      }
      await chrome.storage.local.set({ remote: next });
    });
    if (kind === 'network') return { status: 'offline', match: null };
    if (kind === 'auth') return { status: 'auth-error', match: null, message: err.message };
    return { status: 'error', match: null, message: err.message };
  }
}

// Combines local analysis with Google Safe Browsing.
// Never marks an unverified website as SAFE without live/cached Google confirmation.
async function evaluate(url, context, settings) {
  const local = classify(url, context);
  if (local.verdict === VERDICT.UNCHECKED) {
    return { ...local, source: 'none', remoteStatus: 'not-applicable', googleFlagged: false };
  }

  const remote = await remoteLookup(url, settings);
  const result = classify(url, { ...context, sbMatch: remote.match });
  const byGoogle = remote.status === 'checked' || remote.status === 'cached';

  // Solid green "safe" is reserved for pages Google confirmed. A page that only
  // passed the on-device scan is "clear": a hollow tick that says exactly that.
  let finalVerdict = result.verdict;
  let finalExplanation = result.explanation;
  if (finalVerdict === VERDICT.SAFE && !byGoogle) {
    finalVerdict = 'clear';
    finalExplanation = remote.status === 'no-key'
      ? 'Nothing suspicious found. Scanned on this device. Add a free Google key in Settings for full verification.'
      : remote.status === 'auth-error'
        ? "Nothing suspicious found on this device. Google didn't accept your API key, so live checks are paused."
        : 'Nothing suspicious found on this device. Google could not be reached, so live checks are paused.';
  } else if (finalVerdict === VERDICT.SAFE) {
    finalExplanation = 'Google Safe Browsing found no known threats on this website.';
  }

  return {
    ...result,
    verdict: finalVerdict,
    explanation: finalExplanation,
    source: byGoogle ? 'google' : 'local',
    remoteStatus: remote.status,
    retryAt: remote.retryAt || 0,
    googleFlagged: result.reasons.some((r) => r.id === 'safe_browsing'),
  };
}

async function cachedGoogleFlag(url) {
  const cleanUrl = sanitizeUrlForRemote(url) || url;
  const { lookupCache } = await chrome.storage.local.get({ lookupCache: {} });
  const hit = readCache(lookupCache, await cacheKey(cleanUrl), Date.now());
  return Boolean(hit && hit.match);
}

// ---------- Navigation handlers ----------

async function onBeforeNavigate(details) {
  // The token only changes when a navigation commits (see onCommitted), so a
  // navigation that gets cancelled cannot throw away the current page's result.
  navStarts.set(details.tabId, { url: details.url, time: Date.now() });

  const [settings, sessionData] = await Promise.all([
    getSettings(),
    chrome.storage.session.get(['allowed', sessionKey(details.tabId)]),
  ]);
  const focus = await ensureFocusFresh(settings.focus);
  const host = hostOf(details.url);
  const previous = lastPage(sessionData[sessionKey(details.tabId)] || {});

  // Strict Focus Mode check takes precedence over everything else.
  if (isFocusActive(focus, Date.now())) {
    const matched = matchesFocusDomain(focus.sites, host);
    if (matched) {
      await setTabState(details.tabId, { verdict: 'focus', url: details.url, host: matched, reason: 'Blocked by Focus Mode.' });
      serial(async () => {
        const { stats } = await getSettings();
        await chrome.storage.local.set({ stats: recordFocusBlock(stats) });
      }).catch(() => {});
      return;
    }
  }

  if (!settings.enabled) return;

  // Start the toolbar scan right away. Every path below ends it with a result.
  await beginScan(details.tabId, details.url);

  const allowedEntry = findHostEntry(sessionData.allowed || {}, host);
  if (allowedEntry && allowedEntry.entry.until > Date.now()) return;

  const blockedMatch = findHostEntry(settings.blocked, host);
  if (blockedMatch) {
    await savePending(details.tabId, {
      url: details.url,
      host,
      blockedHost: blockedMatch.matchedHost,
      verdict: 'dangerous',
      reason: blockedMatch.entry.reason,
      googleFlagged: Boolean(blockedMatch.entry.googleFlagged),
      from: previous.url,
    });
    // The block rule normally redirects. This is a second path in case the browser
    // refuses that redirect (for example for a link clicked on another website).
    try {
      const tab = await chrome.tabs.get(details.tabId);
      if (!String(tab?.url || '').startsWith(chrome.runtime.getURL('warning.html'))) {
        await chrome.tabs.update(details.tabId, { url: chrome.runtime.getURL('warning.html') });
      }
    } catch { /* Tab closed. */ }
    return;
  }

  const local = classify(details.url);
  const googleFlagged = settings.apiKey ? await cachedGoogleFlag(details.url) : false;

  if (local.verdict === VERDICT.DANGEROUS || googleFlagged) {
    const reason = googleFlagged
      ? 'Google Safe Browsing reports this site as unsafe.'
      : local.explanation;
    await savePending(details.tabId, {
      url: details.url, host, blockedHost: host,
      verdict: 'dangerous', reason, googleFlagged, from: previous.url,
    });
    await serial(() => blockHostNow(host, reason, googleFlagged));
    try {
      await chrome.tabs.update(details.tabId, { url: chrome.runtime.getURL('warning.html') });
    } catch { /* Tab closed. */ }
    return;
  }

  // Suspicious sites are NOT interrupted. They get the orange icon and a short
  // explanation in the popup once the scan finishes. Only dangerous sites block.
}

function buildRedirectContext(details, previous) {
  const qualifiers = details.transitionQualifiers || [];
  const isFreshUserNav =
    qualifiers.includes('from_address_bar') ||
    qualifiers.includes('forward_back') ||
    details.transitionType === 'typed' ||
    details.transitionType === 'auto_bookmark' ||
    details.transitionType === 'generated';

  if (isFreshUserNav) return {};

  const currentHost = hostOf(details.url);
  if (qualifiers.includes('server_redirect')) {
    const start = navStarts.get(details.tabId);
    if (start && start.url && registrableDomain(hostOf(start.url)) !== registrableDomain(currentHost)) {
      return { redirectFrom: start.url, redirectFromVerdict: classify(start.url).verdict };
    }
  }

  if (qualifiers.includes('client_redirect') && previous.url && previous.url !== details.url) {
    return { redirectFrom: previous.url, redirectFromVerdict: previous.verdict };
  }

  return {};
}

async function applyNavigationEvaluation(tabId, url, context, token) {
  const settings = await getSettings();
  const focus = await ensureFocusFresh(settings.focus);
  const host = hostOf(url);

  if (isFocusActive(focus, Date.now())) {
    const matched = matchesFocusDomain(focus.sites, host);
    if (matched) {
      if (await isCurrentTabNav(tabId, token)) {
        await setTabState(tabId, { verdict: 'focus', url, host: matched, reason: 'Blocked by Focus Mode.' });
        try {
          await chrome.tabs.update(tabId, {
            url: `${chrome.runtime.getURL('focus-blocked.html')}?site=${encodeURIComponent(matched)}`,
          });
        } catch {
          // Tab closed.
        }
      }
      return;
    }
  }

  if (!settings.enabled) {
    if (await isCurrentTabNav(tabId, token)) {
      await setTabState(tabId, { verdict: 'off', url, host });
    }
    return;
  }

  const previous = lastPage(await getTabState(tabId));

  if (await isAllowed(host)) {
    if (await isCurrentTabNav(tabId, token)) {
      await setTabState(tabId, {
        verdict: VERDICT.DANGEROUS,
        url,
        host,
        reason: 'You chose to continue to this website.',
        source: 'override',
      });
    }
    return;
  }

  const result = await evaluate(url, context, settings);

  // Record unique stats for real websites (never double-count refreshes).
  if (host && parseUrl(url)) {
    await serial(async () => {
      const latest = await getSettings();
      const nextStats = await recordCheckedHost(latest.stats, host, result.verdict);
      await chrome.storage.local.set({ stats: nextStats });
    });
  }

  const base = {
    url,
    host,
    source: result.source,
    remoteStatus: result.remoteStatus,
    retryAt: result.retryAt,
  };

  if (result.verdict === VERDICT.DANGEROUS) {
    const reason = result.explanation || 'Nuvo found strong signs of a scam on this website.';
    await serial(() => blockHostNow(host, reason, result.googleFlagged));
    if (!(await isCurrentTabNav(tabId, token))) return;
    await savePending(tabId, {
      ...base,
      blockedHost: host,
      verdict: 'dangerous',
      reason,
      googleFlagged: result.googleFlagged,
      from: previous.url,
    });
    await setTabState(tabId, { ...base, verdict: 'dangerous', reason });
    // Record in suspicious history (readable domain).
    await serial(async () => {
      const latest = await getSettings();
      const nextStats = recordSuspiciousVisit(latest.stats, host, 'dangerous', reason);
      await chrome.storage.local.set({ stats: nextStats });
    });
    try {
      await chrome.tabs.update(tabId, { url: chrome.runtime.getURL('warning.html') });
    } catch {
      // Tab closed before redirect.
    }
    return;
  }

  if (result.verdict === VERDICT.SUSPICIOUS) {
    const reason = result.explanation || 'This website may be trying to steal your information or trick you.';
    if (!(await isCurrentTabNav(tabId, token))) return;

    // Orange indicator plus an explanation in the popup. The page is not blocked.
    await savePending(tabId, {
      ...base,
      blockedHost: host,
      verdict: 'suspicious',
      reason,
      googleFlagged: false,
      from: previous.url,
    });
    await setTabState(tabId, { ...base, verdict: 'suspicious', reason });
    await serial(async () => {
      const latest = await getSettings();
      const nextStats = recordSuspiciousVisit(latest.stats, host, 'suspicious', reason);
      await chrome.storage.local.set({ stats: nextStats });
    });
    return;
  }

  if (!(await isCurrentTabNav(tabId, token))) return;
  await chrome.storage.session.remove(pendingKey(tabId));
  await setTabState(tabId, { ...base, verdict: result.verdict, reason: result.explanation });
}

async function onCommitted(details) {
  const token = nextNavToken(details.tabId);
  const previous = lastPage(await getTabState(details.tabId));
  const context = buildRedirectContext(details, previous);
  navStarts.delete(details.tabId);
  // The browser resets a tab's toolbar icon when a page commits. Make sure the
  // scan animation is running for the page that just loaded.
  if (!toolbar.isScanning(details.tabId)) await beginScan(details.tabId, details.url);
  await applyNavigationEvaluation(details.tabId, details.url, context, token);
}

async function onHistoryStateUpdated(details) {
  const token = nextNavToken(details.tabId);
  await beginScan(details.tabId, details.url);
  await applyNavigationEvaluation(details.tabId, details.url, {}, token);
}

async function onNonWebNavigation(details) {
  nextNavToken(details.tabId);
  navStarts.delete(details.tabId);
  if (details.url.startsWith(chrome.runtime.getURL('warning.html'))) {
    const key = pendingKey(details.tabId);
    const pending = (await chrome.storage.session.get(key))[key];
    const verdict = pending?.verdict === 'suspicious' ? 'suspicious' : 'dangerous';
    await setTabState(details.tabId, {
      verdict,
      url: details.url,
      host: pending?.host || '',
      reason: pending?.reason || '',
    });
    return;
  }
  if (details.url.startsWith(chrome.runtime.getURL('focus-blocked.html'))) {
    await paintAction(details.tabId, 'focus');
    return;
  }
  if (details.url.startsWith(chrome.runtime.getURL(''))) {
    await paintAction(details.tabId, 'off');
    return;
  }
  await setTabState(details.tabId, {
    verdict: 'unchecked',
    url: details.url,
    host: '',
    reason: "This isn't a website, so Nuvo doesn't check it.",
  });
}

async function checkOpenTabs() {
  const settings = await getSettings();
  const tabs = await chrome.tabs.query({});
  const extPrefix = chrome.runtime.getURL('');

  const tasks = [];
  for (const tab of tabs) {
    if (!tab.id || !tab.url) continue;
    if (tab.url.startsWith(extPrefix)) continue;

    if (!settings.enabled) {
      tasks.push(setTabState(tab.id, { verdict: 'off', url: tab.url, host: hostOf(tab.url) }));
      continue;
    }

    const parsed = parseUrl(tab.url);
    if (!parsed) {
      tasks.push(setTabState(tab.id, {
        verdict: 'unchecked',
        url: tab.url,
        host: '',
        reason: "This isn't a website, so Nuvo doesn't check it.",
      }));
      continue;
    }

    const existing = await getTabState(tab.id);
    const finished = ['safe', 'suspicious', 'dangerous'];
    if (existing.host === parsed.hostname && finished.includes(existing.verdict)) {
      tasks.push(paintAction(tab.id, existing.verdict));
      continue;
    }

    // Not scanned yet (or only scanned on this device): scan it now.
    const token = nextNavToken(tab.id);
    tasks.push(
      beginScan(tab.id, tab.url)
        .then(() => applyNavigationEvaluation(tab.id, tab.url, {}, token))
        .catch((err) => console.error('Nuvo:', err)),
    );
  }
  await Promise.all(tasks);
}

// ---------- Messages ----------

async function handleMessage(message) {
  switch (message.type) {
    case 'setEnabled': {
      const enabled = Boolean(message.enabled);
      await chrome.storage.local.set({ enabled });
      await serial(resyncRules);
      if (enabled) {
        await checkOpenTabs();
      } else {
        await refreshAllTabs(false);
      }
      return { ok: true };
    }

    case 'setApiKey': {
      const apiKey = typeof message.apiKey === 'string' ? message.apiKey.trim() : '';
      let verified = false;
      if (apiKey) {
        // Test the key with one harmless lookup before keeping it.
        try {
          await lookupUrl('https://www.google.com/', apiKey);
          verified = true;
        } catch (err) {
          if (err.kind === 'auth') {
            return {
              ok: false,
              error: err.status === 403
                ? "Google refused this key. Make sure the Safe Browsing API is enabled for it and that its restrictions allow it."
                : "Google says this key isn't valid. Check that you copied all of it.",
            };
          }
          // Offline or a temporary Google problem: keep the key, say it is unconfirmed.
        }
      }
      await serial(async () => {
        const { remote } = await getSettings();
        await chrome.storage.local.set({
          apiKey,
          lookupCache: {},
          remote: { ...remote, failures: 0, retryAt: 0, lastStatus: verified ? 'checked' : 'none', lastError: '' },
        });
      });
      if (apiKey) await checkOpenTabs();
      return { ok: true, verified };
    }

    case 'getWarning': {
      const key = pendingKey(message.tabId);
      const pending = (await chrome.storage.session.get(key))[key];
      return { ok: true, host: '', verdict: 'dangerous', reason: '', googleFlagged: false, ...pending };
    }

    case 'blockFromWarning': {
      const key = pendingKey(message.tabId);
      const pending = (await chrome.storage.session.get(key))[key];
      const host = pending?.blockedHost || pending?.host || message.host;
      if (!host || !HOST_PATTERN.test(host)) throw new Error('No website to block.');
      const reason = pending?.reason || 'Blocked by you from Nuvo warning.';
      await serial(() => blockHostNow(host, reason, Boolean(pending?.googleFlagged)));
      return { ok: true, host };
    }

    case 'goBack': {
      const key = pendingKey(message.tabId);
      const pending = (await chrome.storage.session.get(key))[key];
      const fromHost = hostOf(pending?.from);
      const { blocked } = await getSettings();
      const target = fromHost && !findHostEntry(blocked, fromHost) ? pending.from : FALLBACK_HOME;
      await chrome.tabs.update(message.tabId, { url: target });
      return { ok: true };
    }

    case 'override': {
      const key = pendingKey(message.tabId);
      const pending = (await chrome.storage.session.get(key))[key];
      if (!pending?.url || !pending.host) throw new Error('Nothing to continue to.');

      const { blocked } = await getSettings();
      const targetHost = pending.blockedHost || pending.host;
      const found = findHostEntry(blocked, targetHost);
      const allowHost = found ? found.matchedHost : targetHost;
      const ruleId = found ? ALLOW_RULE_OFFSET + found.entry.id : ALLOW_RULE_OFFSET + Math.floor(Math.random() * 90000) + 1000;

      await serial(async () => {
        if (found) {
          await chrome.declarativeNetRequest.updateDynamicRules({
            removeRuleIds: [ruleId],
            addRules: [allowRule(allowHost, ruleId)],
          });
        }
        const { allowed = {} } = await chrome.storage.session.get('allowed');
        allowed[allowHost] = { ruleId, until: Date.now() + ALLOW_MINUTES * 60 * 1000 };
        await chrome.storage.session.set({ allowed });
      });
      await chrome.alarms.create(`allow:${ruleId}`, { delayInMinutes: ALLOW_MINUTES });
      await chrome.tabs.update(message.tabId, { url: pending.url });
      return { ok: true };
    }

    case 'unblock': {
      await serial(async () => {
        const { blocked } = await getSettings();
        delete blocked[message.host];
        await chrome.storage.local.set({ blocked });
        await resyncRules();
      });
      return { ok: true };
    }

    case 'clearBlocked': {
      await serial(async () => {
        await chrome.storage.local.set({ blocked: {} });
        await resyncRules();
      });
      return { ok: true };
    }

    case 'clearCache': {
      await serial(() => chrome.storage.local.set({ lookupCache: {} }));
      return { ok: true };
    }

    case 'resetStats': {
      await serial(() => chrome.storage.local.set({ stats: DEFAULT_STATS }));
      return { ok: true };
    }

    // ---------- Suspicious History ----------

    case 'getHistory': {
      const settings = await getSettings();
      const history = (settings.stats?.suspiciousHistory) || [];
      return { ok: true, history };
    }

    case 'clearHistory': {
      await serial(async () => {
        const settings = await getSettings();
        const nextStats = { ...DEFAULT_STATS, ...settings.stats, suspiciousHistory: [] };
        await chrome.storage.local.set({ stats: nextStats });
      });
      return { ok: true };
    }

    case 'removeHistoryEntry': {
      const host = String(message.host || '').toLowerCase();
      await serial(async () => {
        const settings = await getSettings();
        const history = (settings.stats?.suspiciousHistory || []).filter((e) => e.host !== host);
        const nextStats = { ...DEFAULT_STATS, ...settings.stats, suspiciousHistory: history };
        await chrome.storage.local.set({ stats: nextStats });
      });
      return { ok: true };
    }

    case 'blockMultiple': {
      // Block a list of hosts at once (from the History panel "Block Selected" button).
      const hosts = Array.isArray(message.hosts) ? message.hosts : [];
      let blockedCount = 0;
      for (const h of hosts) {
        if (!h || !HOST_PATTERN.test(h)) continue;
        const reason = message.reason || 'Blocked by you from Suspicious History.';
        const added = await serial(() => blockHostNow(h, reason, false, { force: true }));
        if (added) blockedCount += 1;
      }
      return { ok: true, blockedCount };
    }

    // ---------- Focus Mode messages ----------

    case 'setFocusEnabled': {
      const enable = Boolean(message.enabled);
      const durationMinutes = Number.isFinite(Number(message.durationMinutes))
        ? Math.max(0, Math.min(1440, Math.round(Number(message.durationMinutes))))
        : null;

      let nextFocus;
      await serial(async () => {
        const settings = await getSettings();
        const cur = await ensureFocusFresh(settings.focus);
        const mins = durationMinutes !== null ? durationMinutes : cur.durationMinutes;
        if (enable) {
          const endsAt = mins > 0 ? Date.now() + mins * 60 * 1000 : 0;
          nextFocus = { ...cur, enabled: true, durationMinutes: mins, endsAt };
          await chrome.storage.local.set({ focus: nextFocus });
          if (endsAt > 0) {
            await chrome.alarms.create('sg-focus-end', { when: endsAt });
          } else {
            await chrome.alarms.clear('sg-focus-end');
          }
        } else {
          nextFocus = { ...cur, enabled: false, endsAt: 0, durationMinutes: mins };
          await chrome.storage.local.set({ focus: nextFocus });
          await chrome.alarms.clear('sg-focus-end');
        }
        await resyncRules();
      });

      if (nextFocus.enabled) {
        await enforceFocusOnOpenTabs(nextFocus);
      }
      return { ok: true, focus: nextFocus };
    }

    case 'setFocusDuration': {
      const mins = Math.max(0, Math.min(1440, Math.round(Number(message.durationMinutes) || 0)));
      let nextFocus;
      await serial(async () => {
        const settings = await getSettings();
        const cur = await ensureFocusFresh(settings.focus);
        if (isFocusActive(cur, Date.now())) {
          throw new Error('Turn Focus Mode off before changing session duration.');
        }
        nextFocus = { ...cur, durationMinutes: mins };
        await chrome.storage.local.set({ focus: nextFocus });
      });
      return { ok: true, focus: nextFocus };
    }

    case 'addFocusSite': {
      let result;
      await serial(async () => {
        const settings = await getSettings();
        const cur = await ensureFocusFresh(settings.focus);
        if (isFocusActive(cur, Date.now())) {
          throw new Error('Cannot add websites while Focus Mode is active.');
        }
        result = addFocusDomain(cur.sites, message.site);
        if (!result.ok) throw new Error(result.error);
        await chrome.storage.local.set({ focus: { ...cur, sites: result.sites } });
      });
      return { ok: true, domain: result.domain, sites: result.sites };
    }

    case 'editFocusSite': {
      let result;
      await serial(async () => {
        const settings = await getSettings();
        const cur = await ensureFocusFresh(settings.focus);
        if (isFocusActive(cur, Date.now())) {
          throw new Error('Cannot edit websites while Focus Mode is active.');
        }
        result = editFocusDomain(cur.sites, message.oldSite, message.newSite);
        if (!result.ok) throw new Error(result.error);
        await chrome.storage.local.set({ focus: { ...cur, sites: result.sites } });
      });
      return { ok: true, domain: result.domain, sites: result.sites };
    }

    case 'removeFocusSite': {
      let nextSites;
      await serial(async () => {
        const settings = await getSettings();
        const cur = await ensureFocusFresh(settings.focus);
        if (isFocusActive(cur, Date.now())) {
          throw new Error('Cannot remove websites while Focus Mode is active.');
        }
        nextSites = removeFocusDomain(cur.sites, message.site);
        await chrome.storage.local.set({ focus: { ...cur, sites: nextSites } });
      });
      return { ok: true, sites: nextSites };
    }

    case 'status': {
      const settings = await getSettings();
      const focus = await ensureFocusFresh(settings.focus);
      return {
        ok: true,
        enabled: settings.enabled,
        hasKey: Boolean(settings.apiKey),
        remote: settings.remote,
        blockedCount: Object.keys(settings.blocked).length,
        offline: navigator.onLine === false,
        focus,
        stats: { ...DEFAULT_STATS, ...settings.stats },
      };
    }

    default:
      throw new Error(`Unknown message: ${message.type}`);
  }
}

// ---------- Event wiring ----------

const webOnly = (handler) => (details) => {
  if (details.frameId !== 0) return;
  const run = parseUrl(details.url) ? handler(details) : onNonWebNavigation(details);
  run.catch((err) => console.error('Nuvo:', err));
};

chrome.webNavigation.onBeforeNavigate.addListener(webOnly(onBeforeNavigate));
chrome.webNavigation.onCommitted.addListener(webOnly(onCommitted));
chrome.webNavigation.onHistoryStateUpdated.addListener(webOnly(onHistoryStateUpdated));

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const { enabled } = await getSettings();
    const state = await getTabState(tabId);
    // The background worker can be restarted in the middle of a scan. The stored
    // state then says "scanning" but nothing is working on it, so finish the job.
    if (enabled && state.verdict === 'scanning' && !toolbar.isScanning(tabId) && parseUrl(state.url || '')) {
      const token = nextNavToken(tabId);
      await beginScan(tabId, state.url);
      await applyNavigationEvaluation(tabId, state.url, {}, token);
      return;
    }
    await paintAction(tabId, displayVerdict(enabled, state));
  } catch (err) {
    console.error('Nuvo:', err);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabNavTokens.delete(tabId);
  navStarts.delete(tabId);
  chrome.storage.session.remove([sessionKey(tabId), pendingKey(tabId)]).catch(() => {});
});

// Safety net: when ANY tab finishes loading, make sure it has a result. If the
// scan was never started (service worker was asleep) or never finished, run it
// now. This is what keeps "new website, nothing happens" from ever sticking.
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url) return;
  try {
    const { enabled } = await getSettings();
    const state = await getTabState(tabId);
    const parsed = parseUrl(tab.url);

    if (enabled && parsed) {
      const stale = state.host !== parsed.hostname;
      const stuck = state.verdict === 'scanning' && !toolbar.isScanning(tabId);
      if (stale || stuck || !state.verdict) {
        const token = nextNavToken(tabId);
        await beginScan(tabId, tab.url);
        await applyNavigationEvaluation(tabId, tab.url, {}, token);
        return;
      }
    }
    // Navigation resets the icon. Put the right one back.
    if (!toolbar.isScanning(tabId)) await paintAction(tabId, displayVerdict(enabled, state));
  } catch (err) {
    console.error('Nuvo:', err);
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'sg-focus-end') {
    serial(async () => {
      const settings = await getSettings();
      const cur = { ...DEFAULT_FOCUS, ...(settings.focus || {}) };
      if (cur.enabled) {
        await chrome.storage.local.set({ focus: { ...cur, enabled: false, endsAt: 0 } });
        await resyncRules();
      }
    }).catch((err) => console.error('Nuvo:', err));
    return;
  }

  if (alarm.name === 'sg-sweep') {
    serial(async () => {
      const { lookupCache } = await chrome.storage.local.get({ lookupCache: {} });
      await chrome.storage.local.set({ lookupCache: pruneCache(lookupCache, Date.now()) });
      const { allowed = {} } = await chrome.storage.session.get('allowed');
      for (const host of Object.keys(allowed)) {
        if (allowed[host].until <= Date.now()) delete allowed[host];
      }
      await chrome.storage.session.set({ allowed });
    }).catch((err) => console.error('Nuvo:', err));
    return;
  }

  if (alarm.name.startsWith('allow:')) {
    const ruleId = Number(alarm.name.slice('allow:'.length));
    serial(async () => {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [ruleId], addRules: [] });
      const { allowed = {} } = await chrome.storage.session.get('allowed');
      for (const host of Object.keys(allowed)) {
        if (allowed[host].ruleId === ruleId) delete allowed[host];
      }
      await chrome.storage.session.set({ allowed });
    }).catch((err) => console.error('Nuvo:', err));
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message).then(sendResponse, (err) => sendResponse({ ok: false, error: String(err.message || err) }));
  return true;
});

async function initialise() {
  const stored = await chrome.storage.local.get(null);
  const missing = Object.fromEntries(Object.entries(DEFAULTS).filter(([key]) => !(key in stored)));
  if (Object.keys(missing).length) await chrome.storage.local.set(missing);

  const focus = await ensureFocusFresh(stored.focus || DEFAULTS.focus);
  if (isFocusActive(focus, Date.now()) && focus.endsAt > 0) {
    await chrome.alarms.create('sg-focus-end', { when: focus.endsAt });
  }

  await chrome.alarms.create('sg-sweep', { periodInMinutes: SWEEP_MINUTES });
  await toolbar.paintDefault();
  await serial(resyncRules);
  await checkOpenTabs();
}

chrome.runtime.onInstalled.addListener(initialise);
chrome.runtime.onStartup.addListener(initialise);
