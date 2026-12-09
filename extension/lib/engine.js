// Nuvo detection engine.
// Pure logic with no browser APIs, so it can be unit-tested in Node.
//
// Design rule: a site is never called DANGEROUS on one weak signal.
//  - SAFE:       nothing worth mentioning was found AND locally clean.
//  - SUSPICIOUS: at least one medium signal OR two or more weak ones.
//  - DANGEROUS:  a reputable threat-intel service flagged it, OR a
//                brand lure + login/payment page + a concrete red flag.
//  - UNCHECKED:  local address, non-web page, or analysis unavailable.

export const VERDICT = Object.freeze({
  SAFE: 'safe',
  SUSPICIOUS: 'suspicious',
  DANGEROUS: 'dangerous',
  UNCHECKED: 'unchecked',
});

// Brand -> domains that really belong to that brand. Subdomains of these
// count as official. Keep this list short and well known.
const BRANDS = {
  paypal:    ['paypal.com', 'paypal.me', 'paypalobjects.com'],
  google: [
    'google.com', 'google.co.uk', 'google.co.in', 'google.ca', 'google.de',
    'google.fr', 'google.com.au', 'google.co.jp', 'gmail.com', 'googleapis.com',
    'googleusercontent.com', 'gstatic.com', 'youtube.com', 'youtu.be',
    'google.com.br', 'google.com.mx', 'google.it', 'google.es', 'google.nl',
  ],
  microsoft: [
    'microsoft.com', 'live.com', 'outlook.com', 'office.com', 'office365.com',
    'microsoftonline.com', 'azure.com', 'bing.com', 'msn.com', 'windows.com',
    'sharepoint.com', 'xbox.com', 'skype.com', 'hotmail.com', 'teams.microsoft.com', 'microsoft.cn', 'onedrive.com', '1drv.ms',
  ],
  apple:     ['apple.com', 'apple.co.uk', 'icloud.com', 'appleid.apple.com', 'apple.news', 'cdn-apple.com', 'mzstatic.com', 'apple.co'],
  amazon: [
    'amazon.com', 'amazon.in', 'amazon.co.uk', 'amazon.de', 'amazon.ca',
    'amazon.fr', 'amazon.es', 'amazon.it', 'amazon.co.jp', 'amazon.com.au',
    'amazonaws.com', 'amzn.to', 'amazon.com.br',
  ],
  netflix:   ['netflix.com'],
  facebook:  ['facebook.com', 'fb.com', 'meta.com', 'fbcdn.net'],
  instagram: ['instagram.com'],
  whatsapp:  ['whatsapp.com', 'whatsapp.net'],
  linkedin:  ['linkedin.com'],
  twitter:   ['twitter.com', 'x.com', 't.co'],
  dropbox:   ['dropbox.com', 'dropboxusercontent.com'],
  coinbase:  ['coinbase.com'],
  binance:   ['binance.com'],
  paytm:     ['paytm.com'],
  phonepe:   ['phonepe.com'],
  gpay:      ['pay.google.com'],
  hdfc:      ['hdfcbank.com', 'hdfc.com', 'hdfclife.com'],
  icici:     ['icicibank.com', 'icici.com'],
  sbi:       ['sbi.co.in', 'onlinesbi.sbi', 'sbicard.com'],
  axis:      ['axisbank.com', 'axis.bank'],
  dhl:       ['dhl.com', 'dhl.de', 'dhl.co.uk'],
  fedex:     ['fedex.com'],
  ups:       ['ups.com'],
  usps:      ['usps.com'],
  chase:     ['chase.com', 'jpmorganchase.com'],
  wellsfargo:['wellsfargo.com'],
  bankofamerica: ['bankofamerica.com'],
  citibank:  ['citibank.com', 'citi.com'],
  steam:     ['steampowered.com', 'steamcommunity.com', 'store.steampowered.com'],
  epic:      ['epicgames.com'],
  roblox:    ['roblox.com'],
  discord:   ['discord.com', 'discord.gg', 'discordapp.com'],
  tiktok:    ['tiktok.com'],
  snapchat:  ['snapchat.com'],
  pinterest: ['pinterest.com'],
  reddit:    ['reddit.com', 'redd.it'],
  ebay:      ['ebay.com', 'ebay.co.uk', 'ebay.de'],
  etsy:      ['etsy.com'],
  shopify:   ['shopify.com', 'myshopify.com'],
};

const DISPLAY_NAMES = {
  paypal:'PayPal', linkedin:'LinkedIn', whatsapp:'WhatsApp', paytm:'Paytm',
  phonepe:'PhonePe', gpay:'Google Pay', hdfc:'HDFC', icici:'ICICI', sbi:'SBI',
  axis:'Axis Bank', coinbase:'Coinbase', binance:'Binance', facebook:'Facebook',
  instagram:'Instagram', netflix:'Netflix', amazon:'Amazon', microsoft:'Microsoft',
  apple:'Apple', google:'Google', dropbox:'Dropbox', twitter:'Twitter/X',
  dhl:'DHL', fedex:'FedEx', ups:'UPS', usps:'USPS', chase:'Chase Bank',
  wellsfargo:'Wells Fargo', bankofamerica:'Bank of America', citibank:'Citibank',
  steam:'Steam', epic:'Epic Games', roblox:'Roblox', discord:'Discord',
  tiktok:'TikTok', snapchat:'Snapchat', pinterest:'Pinterest', reddit:'Reddit',
  ebay:'eBay', etsy:'Etsy', shopify:'Shopify',
};

// Free / high-abuse TLDs often used for phishing and scams.
const SUSPICIOUS_TLDS = new Set([
  'zip', 'mov', 'tk', 'ml', 'ga', 'cf', 'gq', 'top', 'xyz', 'click',
  'country', 'kim', 'work', 'link', 'loan', 'download', 'win', 'racing',
  'review', 'party', 'trade', 'webcam', 'science', 'faith', 'accountant',
  'cricket', 'date', 'men', 'stream', 'gdn', 'bid', 'wang',
]);

// Words that usually mean "this page wants a password or money".
const CREDENTIAL_PATTERN =
  /(log-?in|sign-?in|verify|account|secure|password|passcode|wallet|billing|payment|confirm|unlock|suspend|reset|recover|authenticate|credential|signin|update|renew|expire|limited|alert|bonus|reward|lucky|winner|gift|prize|claim|refund|urgent)/i;

// Suffixes appended directly to a brand name (e.g. paypallogin.com) that indicate impersonation.
const LURE_SUFFIX_PATTERN =
  /^(log-?in|sign-?in|auth|verify|secure|support|help|pay|card|bank|wallet|account|update|service|portal|online|web|app|id|sso|access|check|office|home|customer|client|member|user|my|me)/i;

// Common dictionary words that are 1 edit away from a 6+ letter brand — not typosquats.
const TYPOSQUAT_ALLOWLIST = new Set([
  'goggle', 'goggles', 'apply', 'maple', 'ample', 'sample', 'dimple',
  'dropship', 'droplet', 'dropzone', 'micros', 'facet', 'netsuite',
  'finance', 'advance', 'googled', 'googles', 'googler',
]);

// Flags that make a credential page genuinely risky.
const RED_FLAGS = ['ip_host', 'punycode', 'suspicious_tld', 'no_https_login', 'creds_in_url', 'typosquat', 'embeds_domain'];

const TWO_PART_SLDS = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac']);

export function parseUrl(input) {
  let url;
  try { url = new URL(input); } catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  return url;
}

// What is allowed to leave the device (and what the cache is keyed on): the web
// address WITHOUT the #fragment, WITHOUT the ?query string and WITHOUT any
// username:password. Query strings and fragments are where session tokens, email
// addresses and one-time codes live. Safe Browsing lists are matched on host and
// path, so this costs very little detection while protecting privacy.
export function sanitizeUrlForRemote(input) {
  const url = parseUrl(input);
  if (!url) return '';
  url.hash = '';
  url.search = '';
  url.username = '';
  url.password = '';
  return url.href;
}

export function isIpAddress(host) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || (host.startsWith('[') && host.endsWith(']'));
}

function isLocalIpv4(h) {
  return (
    h === '0.0.0.0' ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)
  );
}

// Local addresses are never a phishing risk for the person browsing them.
export function isLocalHost(host) {
  const h = (host || '').toLowerCase();
  if (!h) return false;
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    (!h.includes('.') && !h.startsWith('['))
  ) {
    return true;
  }
  if (isLocalIpv4(h)) return true;

  if (h.startsWith('[') && h.endsWith(']')) {
    const v6 = h.slice(1, -1);
    if (v6 === '::' || v6 === '::1' || /^(0*:){7}0*1?$/.test(v6)) return true;
    if (/^fe[89ab][0-9a-f]?:/i.test(v6) || /^f[cd][0-9a-f]{2}:/i.test(v6)) return true;

    const mappedDotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(v6);
    if (mappedDotted) return isLocalIpv4(mappedDotted[1]);

    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(v6);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16);
      const lo = parseInt(mappedHex[2], 16);
      const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isLocalIpv4(ipv4);
    }
  }
  return false;
}

// Approximate "name.tld" without bundling the full public suffix list.
export function registrableDomain(host) {
  if (isIpAddress(host) || !host.includes('.')) return host;
  const parts = host.split('.');
  const last = parts[parts.length - 1];
  const second = parts[parts.length - 2];
  if (last.length === 2 && TWO_PART_SLDS.has(second) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

// Undo the most common digit look-alikes: paypa1 -> paypal, amaz0n -> amazon.
function normalizeLookalikes(label) {
  const map = { 0: 'o', 1: 'l', 3: 'e', 5: 's', 4: 'a', 6: 'g', 8: 'b' };
  return label.replace(/[01345689]/g, (c) => map[c] ?? c);
}

// Brands that run country websites. "<brand>.<country code>" is treated as
// official too, except on country codes that scam sites register in bulk.
const GLOBAL_BRANDS = new Set(['google', 'amazon', 'microsoft', 'apple', 'paypal', 'netflix', 'ebay', 'hsbc']);
const ABUSED_CCTLDS = new Set(['tk', 'ml', 'ga', 'cf', 'gq', 'cc', 'ws', 'pw', 'su']);

function isCountrySite(brand, host) {
  if (!GLOBAL_BRANDS.has(brand)) return false;
  const reg = registrableDomain(host).split('.');
  if (reg[0] !== brand) return false;
  const suffix = reg.slice(1);
  const tail = suffix[suffix.length - 1];
  if (!tail || tail.length !== 2 || ABUSED_CCTLDS.has(tail)) return false;
  return suffix.length === 1 || (suffix.length === 2 && ['co', 'com', 'org', 'net'].includes(suffix[0]));
}

function isOfficial(brand, host) {
  return BRANDS[brand].some((d) => host === d || host.endsWith('.' + d)) || isCountrySite(brand, host);
}

// Returns { impersonates } or { typosquats } for the first brand matched,
// or {} when the host is one of the official sites or nothing matches.
export function findBrandSignal(host) {
  const h = (host || '').toLowerCase();
  const brands = Object.keys(BRANDS);
  if (brands.some((b) => isOfficial(b, h))) return {};

  // A real brand address buried inside a different one: paypal.com.evil.net
  // (the label boundary matters, so short domains like a.co never match by accident).
  const dotted = '.' + h;
  for (const brand of brands) {
    for (const d of BRANDS[brand]) {
      if (d.length >= 6 && (dotted.includes('.' + d + '.') || dotted.includes('.' + d + '-'))) {
        return { impersonates: brand, embeds: true };
      }
    }
  }

  const tokens = h.split(/[.-]/).filter(Boolean);
  for (const brand of brands) {
    const exact = tokens.includes(brand);
    const prefixed = brand.length >= 5 && tokens.some(
      (t) => t !== brand && t.startsWith(brand) && LURE_SUFFIX_PATTERN.test(t.slice(brand.length))
    );
    if (exact || prefixed) return { impersonates: brand };
  }

  // Check digit-normalized lookalikes across all host tokens (catches paypa1.evil.com, paypa1-login.com).
  for (const brand of brands) {
    if (brand.length < 5) continue;
    for (const token of tokens) {
      if (token === brand) continue;
      if (normalizeLookalikes(token) === brand) return { typosquats: brand };
    }
  }

  // Check edit-distance typosquatting on the registrable domain label for 6+ letter brands.
  const label = registrableDomain(h).split('.')[0];
  if (TYPOSQUAT_ALLOWLIST.has(label)) return {};
  for (const brand of brands) {
    if (brand.length < 6 || label === brand) continue;
    const normalized = normalizeLookalikes(label);
    if (normalized === brand) return { typosquats: brand };
    const maxDistance = brand.length >= 9 ? 2 : 1;
    const distance = levenshtein(normalized, brand);
    // A plain one-letter difference could be an ordinary word, so it is reported
    // separately ('typo') and never counts as a hard red flag on its own.
    if (distance >= 1 && distance <= maxDistance) return { typo: brand };
  }
  return {};
}

const capitalize = (brand) => DISPLAY_NAMES[brand] || brand[0].toUpperCase() + brand.slice(1);

// Count digits in a label string.
function digitRatio(label) {
  const digits = (label.match(/\d/g) || []).length;
  return label.length > 0 ? digits / label.length : 0;
}

// Main entry point.
// context (all optional):
//   redirectFrom          URL of the page this navigation was redirected from
//   redirectFromVerdict   verdict of that page
//   sbMatch               true/false/null from Google Safe Browsing, null if unavailable
export function classify(input, context = {}) {
  const url = parseUrl(input);
  if (!url) {
    return { verdict: VERDICT.UNCHECKED, host: '', score: 0, reasons: [], explanation: '' };
  }
  if (isLocalHost(url.hostname)) {
    return {
      verdict: VERDICT.UNCHECKED,
      host: url.hostname,
      score: 0,
      reasons: [],
      explanation: "This is a local address, so Nuvo doesn't check it.",
    };
  }

  const host = url.hostname;
  const reasons = [];
  const add = (id, weight, text) => reasons.push({ id, weight, text });

  const brand = findBrandSignal(host);
  const ip    = isIpAddress(host);
  const https = url.protocol === 'https:';
  const tld   = host.split('.').pop();
  const fullPath = url.pathname + url.search;
  const credentialPath = CREDENTIAL_PATTERN.test(fullPath);
  const labels = host.split('.');

  // ── Credential lure in URL ───────────────────────────────────────────────
  if (url.username || url.password) {
    add('creds_in_url', 3, 'Its web address hides a login inside it.');
  }

  // ── Brand impersonation ──────────────────────────────────────────────────
  if (brand.impersonates) {
    add('impersonation', 3, `It uses the name ${capitalize(brand.impersonates)} but isn't ${capitalize(brand.impersonates)}'s real website.`);
  }
  if (brand.typosquats) {
    add('typosquat', 3, `Its name copies ${capitalize(brand.typosquats)}'s real website with look-alike letters.`);
  }
  if (brand.embeds) {
    add('embeds_domain', 3, `It puts ${capitalize(brand.impersonates)}'s real address inside a different one to look genuine.`);
  }
  if (brand.typo) {
    add('typo_squat', 2, `Its name is one letter away from ${capitalize(brand.typo)}'s real website.`);
  }

  // ── Raw IP address ───────────────────────────────────────────────────────
  if (ip) {
    add('ip_host', 2, 'It uses a raw number address instead of a normal website name.');
  }

  // ── Punycode / IDN look-alike ────────────────────────────────────────────
  if (labels.some((label) => label.startsWith('xn--'))) {
    add('punycode', 2, 'Its name uses look-alike international characters to impersonate a real site.');
  }

  // ── Suspicious TLD ───────────────────────────────────────────────────────
  if (SUSPICIOUS_TLDS.has(tld)) {
    add('suspicious_tld', 1, 'Its web address ending is often used by scam sites.');
  }

  // ── Too many subdomains ──────────────────────────────────────────────────
  if (labels.length >= 5) {
    add('many_subdomains', 1, 'Its web address is unusually deep.');
  }

  // ── Excessive hyphens ────────────────────────────────────────────────────
  if ((host.match(/-/g) || []).length >= 3) {
    add('hyphens', 1, 'Its web address has many hyphens, which is common in scam sites.');
  }

  // ── High digit concentration in the domain label ─────────────────────────
  // e.g. 1nst4gram-secure.xyz has lots of digits mixed into the domain name.
  const registrableLabel = registrableDomain(host).split('.')[0];
  if (registrableLabel.length > 4 && digitRatio(registrableLabel) > 0.4) {
    add('digit_domain', 1, 'Its web address mixes many numbers into the domain name.');
  }

  // ── Credential keywords in the path/query ────────────────────────────────
  if (!https && credentialPath) {
    add('no_https_login', 2, "It asks for sign-in details but isn't using a secure connection.");
  }

  // ── Plain HTTP with a login-like path (even on HTTPS-capable hosts) ──────
  // Any site asking for credentials over plain HTTP is suspicious.
  if (!https && credentialPath && !ip) {
    add('http_credential', 1, 'Sign-in page served over plain (unencrypted) HTTP.');
  }

  // ── Credential lure page combined with any risk signal ───────────────────
  // A login page on its own, or with one weak signal (an unusual domain ending),
  // is perfectly normal. It only counts once something else is clearly wrong.
  const ids = new Set(reasons.map((r) => r.id));
  const baseScore = reasons.reduce((sum, r) => sum + r.weight, 0);
  const lured = ['impersonation', 'typosquat', 'typo_squat', 'embeds_domain'].some((id) => ids.has(id));
  if (credentialPath && ids.size > 0 && (baseScore >= 2 || lured) &&
      [...ids].some((id) => RED_FLAGS.includes(id) || id === 'impersonation' || id === 'typo_squat')) {
    add('credential_page', 2, 'It asks for sign-in or payment details.');
  }

  // ── Free hosting patterns (long random subdomain + known free host) ───────
  const freeHostPatterns = [
    /\.000webhost\.com$/, /\.weebly\.com$/, /\.wix\.com$/, /\.wordpress\.com$/,
    /\.blogspot\.com$/, /\.pages\.dev$/, /\.netlify\.app$/, /\.vercel\.app$/,
    /\.github\.io$/, /\.glitch\.me$/, /\.replit\.dev$/,
  ];
  const isFreeHost = freeHostPatterns.some((p) => p.test(host));
  if (isFreeHost && credentialPath) {
    add('free_host_login', 2, 'A free hosting site is asking for your login details, which is unusual.');
  }

  // ── Redirect chain ───────────────────────────────────────────────────────
  if (context.redirectFrom) {
    const from = parseUrl(context.redirectFrom);
    if (from && registrableDomain(from.hostname) !== registrableDomain(host)) {
      add('redirect_cross', 1, 'It sent you here through a redirect from a different site.');
    }
    if (context.redirectFromVerdict === VERDICT.SUSPICIOUS || context.redirectFromVerdict === VERDICT.DANGEROUS) {
      add('redirect_from_suspicious', 2, 'You were redirected from a page that already looked suspicious.');
    }
  }

  // ── Google Safe Browsing ─────────────────────────────────────────────────
  if (context.sbMatch === true) {
    add('safe_browsing', 10, 'Google Safe Browsing reports this site as unsafe.');
  }

  // ── Scoring & final verdict ───────────────────────────────────────────────
  reasons.sort((a, b) => b.weight - a.weight);
  const score = reasons.reduce((sum, r) => sum + r.weight, 0);
  const found = new Set(reasons.map((r) => r.id));
  const brandLure = found.has('impersonation') || found.has('typosquat') || found.has('typo_squat');

  let verdict = VERDICT.SAFE;

  if (found.has('safe_browsing') ||
      (brandLure && found.has('credential_page') && RED_FLAGS.some((id) => found.has(id)))) {
    verdict = VERDICT.DANGEROUS;
  } else if (score >= 2) {
    // Two or more weighted signals → suspicious.
    // A single weight-2 signal (e.g. punycode, ip_host, no_https_login) is enough.
    verdict = VERDICT.SUSPICIOUS;
  } else if (score >= 1 && (brandLure || found.has('free_host_login'))) {
    // A brand lure with even a single weak signal is suspicious.
    verdict = VERDICT.SUSPICIOUS;
  }

  return {
    verdict,
    host,
    score,
    reasons,
    explanation: reasons[0]?.text || '',
  };
}
