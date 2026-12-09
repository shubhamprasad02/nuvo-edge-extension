// Google Safe Browsing Lookup API (v4 threatMatches:find).
//
// Opt-in. It runs only when the person pastes their own API key into the
// settings page. The key is kept in chrome.storage.local on their device and
// is never shipped inside the extension. Each page address that is checked is
// sent to Google (without URL fragments or embedded credentials), so this is
// disclosed in the settings page and the README.
//
// Google's Lookup API is for non-commercial use only. Commercial products
// should use Google Web Risk instead.

import { sanitizeUrlForRemote } from './engine.js';
import { DEFAULT_MATCH_CACHE_MS, parseCacheDuration } from './policy.js';

const ENDPOINT = 'https://safebrowsing.googleapis.com/v4/threatMatches:find';
const DEFAULT_TIMEOUT_MS = 8000;

const THREAT_TYPES = [
  'MALWARE',
  'SOCIAL_ENGINEERING',
  'UNWANTED_SOFTWARE',
  'POTENTIALLY_HARMFUL_APPLICATION',
];

// kind is one of: 'no-key', 'network', 'timeout', 'auth', 'http', 'bad-response'.
export class LookupError extends Error {
  constructor(kind, message, status = null) {
    super(message);
    this.name = 'LookupError';
    this.kind = kind;
    this.status = status;
  }
}

// Resolves { match, cacheMs }. match is true when Google lists the URL.
// cacheMs is how long the answer may be reused (Google's cacheDuration for
// matches, or null for clean results so the caller can apply its own TTL).
export async function lookupUrl(url, apiKey, { fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (!apiKey) throw new LookupError('no-key', 'No Safe Browsing API key is set.');

  const cleanUrl = sanitizeUrlForRemote(url) || url;
  const body = {
    client: { clientId: 'nuvo', clientVersion: '1.0.0' },
    threatInfo: {
      threatTypes: THREAT_TYPES,
      platformTypes: ['ANY_PLATFORM'],
      threatEntryTypes: ['URL'],
      threatEntries: [{ url: cleanUrl }],
    },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw new LookupError('timeout', 'Google did not answer in time.');
    throw new LookupError('network', 'No internet connection to Google.');
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    if (response.status === 400 || response.status === 403) {
      throw new LookupError(
        'auth',
        `API key was rejected by Google (status ${response.status}).`,
        response.status,
      );
    }
    throw new LookupError('http', `Google returned status ${response.status}.`, response.status);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new LookupError('bad-response', 'Google sent an unreadable reply.');
  }

  const matches = Array.isArray(data.matches) ? data.matches : [];
  if (matches.length === 0) return { match: false, cacheMs: null };

  const durations = matches.map((m) => parseCacheDuration(m.cacheDuration) ?? DEFAULT_MATCH_CACHE_MS);
  return { match: true, cacheMs: Math.max(...durations) };
}
