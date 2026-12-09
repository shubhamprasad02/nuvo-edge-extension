// Pure Focus Mode helpers (no browser APIs, unit-tested in Node).

export const FOCUS_PRESETS = Object.freeze([
  { id: '25', label: '25 minutes — Quick Focus', minutes: 25 },
  { id: '60', label: '1 hour — Deep Focus', minutes: 60 },
  { id: '120', label: '2 hours — Stay Productive', minutes: 120 },
  { id: '240', label: '4 hours — No Distractions', minutes: 240 },
  { id: '0', label: 'Until I turn it off', minutes: 0 },
]);

export const DEFAULT_FOCUS = Object.freeze({
  enabled: false,
  durationMinutes: 25, // 0 = until turned off manually
  endsAt: 0,           // epoch ms, 0 = unlimited
  sites: [],           // normalized domains, e.g. ['instagram.com', 'youtube.com']
});

// Normalize any URL or domain input (e.g. "https://example.com/reels/")
// into a clean root/sub domain ("instagram.com"). Returns null if invalid.
export function normalizeFocusDomain(input) {
  if (typeof input !== 'string') return null;
  let raw = input.trim().toLowerCase();
  if (!raw) return null;

  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(raw)) {
    raw = 'https://' + raw;
  }

  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  let host = url.hostname.replace(/\.+$/, '');
  if (host.startsWith('www.')) host = host.slice(4);

  if (!host || !host.includes('.') || host.length > 253) return null;
  if (!/^[a-z0-9.-]+$/.test(host)) return null;
  if (host.split('.').some((part) => !part || part.length > 63)) return null;

  return host;
}

export function addFocusDomain(sites, input) {
  const domain = normalizeFocusDomain(input);
  if (!domain) return { ok: false, error: 'Please enter a valid website like instagram.com.', sites };
  if (sites.includes(domain)) return { ok: false, error: `${domain} is already in your Focus Mode list.`, sites };
  return { ok: true, domain, sites: [...sites, domain] };
}

export function editFocusDomain(sites, oldDomain, newInput) {
  const domain = normalizeFocusDomain(newInput);
  if (!domain) return { ok: false, error: 'Please enter a valid website like instagram.com.', sites };
  if (domain !== oldDomain && sites.includes(domain)) {
    return { ok: false, error: `${domain} is already in your Focus Mode list.`, sites };
  }
  const next = sites.map((s) => (s === oldDomain ? domain : s));
  return { ok: true, domain, sites: next };
}

export function removeFocusDomain(sites, domain) {
  return sites.filter((s) => s !== domain);
}

export function isFocusActive(focus, now = Date.now()) {
  if (!focus || !focus.enabled) return false;
  if (focus.endsAt === 0) return true;
  return focus.endsAt > now;
}

export function matchesFocusDomain(sites, host) {
  if (!Array.isArray(sites) || !host) return null;
  const h = host.toLowerCase();
  for (const domain of sites) {
    if (h === domain || h.endsWith('.' + domain)) return domain;
  }
  return null;
}

export function formatRemaining(endsAt, now = Date.now()) {
  if (!endsAt) return 'Until you turn it off';
  const ms = Math.max(0, endsAt - now);
  const totalSec = Math.ceil(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) return `${hours}h ${mins}m left`;
  if (mins > 0) return `${mins}m ${secs}s left`;
  return `${secs}s left`;
}
