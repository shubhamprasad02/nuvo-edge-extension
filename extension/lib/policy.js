// Rules for talking to the threat-intelligence API: caching, backoff and
// request budgets. Pure functions so they can be unit-tested.

const MINUTE = 60 * 1000;
const FIFTEEN_MINUTES = 15 * MINUTE;
const DAY = 24 * 60 * MINUTE;

// How long a "clean" Lookup result stays cached. Google's Lookup response
// only carries cacheDuration for matches, so Nuvo sets this itself.
export const CLEAN_CACHE_MS = 30 * MINUTE;
// Used when a match arrives without a cacheDuration.
export const DEFAULT_MATCH_CACHE_MS = 5 * MINUTE;
export const MAX_CACHE_ENTRIES = 2000;

// Nuvo's own safety caps. These are NOT Google's quota. Google's quota
// is shown in your Google Cloud console and may be higher or lower.
export const PER_MINUTE_LIMIT = 30;
export const DAILY_LOOKUP_LIMIT = 1000;

export const DEFAULT_REMOTE = Object.freeze({
  failures: 0,
  retryAt: 0,
  lastStatus: 'none',
  lastSuccess: 0,
  lastError: '',
  dayStamp: '',
  dayCount: 0,
  minuteStamp: 0,
  minuteCount: 0,
});

// Google's back-off rule: MIN((2^(N-1) x 15 minutes) x (RAND + 1), 24 hours).
export function nextBackoffMs(failures, random = Math.random) {
  const n = Math.max(1, failures);
  return Math.min(2 ** (n - 1) * FIFTEEN_MINUTES * (random() + 1), DAY);
}

// Hash the URL so the cache never stores readable addresses.
export async function cacheKey(url) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function readCache(cache, key, now) {
  const entry = cache[key];
  return entry && entry.expires > now ? entry : null;
}

// Drop expired entries, then add the new one and evict the soonest-expiring
// entries if the cache is over its size limit.
export function writeCache(cache, key, match, ttlMs, now) {
  const next = {};
  for (const [k, entry] of Object.entries(cache)) {
    if (entry.expires > now) next[k] = entry;
  }
  next[key] = { match, expires: now + ttlMs };

  const keys = Object.keys(next);
  if (keys.length > MAX_CACHE_ENTRIES) {
    keys
      .sort((a, b) => next[a].expires - next[b].expires)
      .slice(0, keys.length - MAX_CACHE_ENTRIES)
      .forEach((k) => delete next[k]);
  }
  return next;
}

export function pruneCache(cache, now) {
  const next = {};
  for (const [k, entry] of Object.entries(cache)) {
    if (entry.expires > now) next[k] = entry;
  }
  return next;
}

// Parses Google's "300.000s" duration strings into milliseconds.
export function parseCacheDuration(text) {
  const match = /^(\d+(?:\.\d+)?)s$/.exec(text || '');
  return match ? Math.round(parseFloat(match[1]) * 1000) : null;
}

export function utcDay(now) {
  return new Date(now).toISOString().slice(0, 10);
}

// Returns whether a lookup may be sent right now, and the updated counters.
export function takeBudget(remote, now) {
  const health = { ...remote };
  const day = utcDay(now);
  const minute = Math.floor(now / MINUTE);

  if (health.dayStamp !== day) {
    health.dayStamp = day;
    health.dayCount = 0;
  }
  if (health.minuteStamp !== minute) {
    health.minuteStamp = minute;
    health.minuteCount = 0;
  }

  if (health.dayCount >= DAILY_LOOKUP_LIMIT) return { allowed: false, reason: 'daily-limit', health };
  if (health.minuteCount >= PER_MINUTE_LIMIT) return { allowed: false, reason: 'minute-limit', health };

  health.dayCount += 1;
  health.minuteCount += 1;
  return { allowed: true, health };
}
