// Privacy-preserving local statistics helpers (pure logic, unit-tested in Node).
// Uses SHA-256 hashes of hostnames to avoid double counting without storing
// readable browsing history.
//
// suspiciousHistory stores the actual domain names (readable) so users can
// review and block them. Max 100 entries, newest first.

import { cacheKey } from './policy.js';

export const MAX_SEEN_HASHES = 2000;
export const MAX_HISTORY = 100;

export const DEFAULT_STATS = Object.freeze({
  checkedCount: 0,
  suspiciousCount: 0,
  dangerousCount: 0,
  blockedSecurityCount: 0,
  blockedFocusCount: 0,
  seenCheckedHashes: [],
  seenSuspiciousHashes: [],
  seenDangerousHashes: [],
  seenBlockedHashes: [],
  // Suspicious history: array of { host, reason, at, verdict } newest-first.
  suspiciousHistory: [],
});

function pushBounded(list, item) {
  const next = list.includes(item) ? list : [...list, item];
  return next.length > MAX_SEEN_HASHES ? next.slice(next.length - MAX_SEEN_HASHES) : next;
}

export async function recordCheckedHost(stats, host, verdict) {
  const current = { ...DEFAULT_STATS, ...stats };
  if (!host) return current;

  const hash = await cacheKey(`host:${host.toLowerCase()}`);
  const next = { ...current };

  if (!next.seenCheckedHashes.includes(hash)) {
    next.checkedCount += 1;
    next.seenCheckedHashes = pushBounded(next.seenCheckedHashes, hash);
  }
  if (verdict === 'suspicious' && !next.seenSuspiciousHashes.includes(hash)) {
    next.suspiciousCount += 1;
    next.seenSuspiciousHashes = pushBounded(next.seenSuspiciousHashes, hash);
  }
  if (verdict === 'dangerous' && !next.seenDangerousHashes.includes(hash)) {
    next.dangerousCount += 1;
    next.seenDangerousHashes = pushBounded(next.seenDangerousHashes, hash);
  }
  return next;
}

export async function recordSecurityBlock(stats, host) {
  const current = { ...DEFAULT_STATS, ...stats };
  if (!host) return current;

  const hash = await cacheKey(`host:${host.toLowerCase()}`);
  if (current.seenBlockedHashes.includes(hash)) return current;

  return {
    ...current,
    blockedSecurityCount: current.blockedSecurityCount + 1,
    seenBlockedHashes: pushBounded(current.seenBlockedHashes, hash),
  };
}

export function recordFocusBlock(stats) {
  const current = { ...DEFAULT_STATS, ...stats };
  return {
    ...current,
    blockedFocusCount: current.blockedFocusCount + 1,
  };
}

/**
 * Adds a suspicious/dangerous site visit to history (readable domain names).
 * Deduplicates by host: updates the entry if already present (updates reason/verdict/time).
 * Keeps newest MAX_HISTORY entries.
 */
export function recordSuspiciousVisit(stats, host, verdict, reason) {
  const current = { ...DEFAULT_STATS, ...stats };
  if (!host) return current;

  const h = host.toLowerCase();
  // Remove existing entry for same host (we'll re-add at front with updated info).
  const filtered = (current.suspiciousHistory || []).filter((e) => e.host !== h);
  const entry = { host: h, verdict, reason: reason || '', at: Date.now() };
  const next = [entry, ...filtered].slice(0, MAX_HISTORY);

  return { ...current, suspiciousHistory: next };
}
