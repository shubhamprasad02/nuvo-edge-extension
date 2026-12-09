# Changelog

## v1.2.1

### Fixed
- **Unfinished scans are completed.** If the browser restarted Nuvo's background worker in the middle of a scan, a tab could stay on the scanning animation forever. Activating the tab now finishes the scan.
- **Blocking no longer depends on a single mechanism.** A revisit to a known-blocked site now also sends the tab to the warning page directly, in case the browser refuses the redirect rule (for example for a link clicked on another website).
- **Minimum browser version raised to 111.** The new styles use `color-mix()`, which older browsers do not understand. A test now guards this.
- Removed a leftover unused helper.

### Tests
- 114 automated tests (3 new). Real Microsoft Edge still not run in the build environment.

## v1.2.0 - Nuvo (renamed from ShieldGuard)

### New
- **New name and logo.** Nuvo: a small, cute shield with a face that looks around while it scans.
- **Toolbar scan animation.** When a page opens, the toolbar icon shows the shield "scanning" (eyes move, a light beam sweeps down). It then pops into the result: solid green tick, hollow green tick, orange `!`, red cross, or grey `?`. Frames are pre-rendered PNGs in `icons/state/`, so no canvas APIs are needed.
- **Popup redesign.** Animated status shield (scanning orb, tick/cross/exclamation draw-in, pop and shake), live update when the scan finishes while the popup is open, count-up statistics, smooth toggle, light and dark themes, reduced-motion support.
- **Warning, Focus and Settings pages redesigned** with the same design system (`shared.css`).
- **New "clear" state (hollow green tick).** A page that passed the on-device scan but was not verified by Google. The solid green tick ("Verified safe") is only used when Google confirmed no known threats.
- **API key is tested when saved.** Wrong key: rejected with a clear message and not stored. Google unreachable: key kept and marked unconfirmed.
- **Safety net.** When any tab finishes loading without a scan result, Nuvo scans it. A new website can no longer sit unscanned.

### Changed
- **Suspicious sites are no longer interrupted.** They get the orange indicator and a short explanation in the popup. Only dangerous sites are blocked. (Warning page still offers "Block this website".)
- **Query strings are no longer sent to Google.** Only `scheme://host/path` is sent (fragments, query strings and `user:password@` removed). Detection of query-specific list entries is reduced; privacy improved.
- Host permissions narrowed from `<all_urls>` to `http://*/*` and `https://*/*`.
- Popup no longer paints badge text; the icon itself carries the status.

### Fixed
- **No result on new websites (reported).** Causes addressed: (1) without a key every page was forced to grey "?", (2) icon painting depended on OffscreenCanvas and failed silently, (3) a tab-URL comparison could silently discard results, (4) navigations that were cancelled could discard the current page's result.
- **Toolbar race.** A slow result for an older page could paint over, or prevent, the newer page's icon. Only the newest result may paint now.
- **Over-blocking.** A one-letter difference from a brand (`finance.com`, `googled.com`) plus a login page rated "dangerous". Plain typos now rate at most "suspicious"; deliberate look-alikes (`paypa1`, `amaz0n`) stay strong.
- **A single weak signal plus a login page** (for example `small-shop.top/login`) is no longer "suspicious".
- Added official domains and country sites (`google.co.in`, `amazon.fr`, `paypal.de`, `microsoft.cn`, `apple.news` and similar) so real sites are not flagged.
- New detection: a real brand address buried in a fake one (`paypal.com.evil.net`) is now "dangerous" on a login page.
- "Go back" target no longer lost while a scan is running (previous page is remembered).

### Tests
- 111 automated tests (see `tests/test-results/`). Real Microsoft Edge was **not** available for this release; see `docs/TESTING_GUIDE.md` for the manual Edge checklist.

## v1.1.0

### New Features
- **Focus Mode:** Personal distraction-blocking system with custom site lists, timer-based sessions (25 min / 1 h / 2 h / 4 h / unlimited / custom), strict blocking enforced by `declarativeNetRequest` (priority 3 — no bypass while active), subdomain coverage, friendly `focus-blocked.html` page with live countdown, and alarm-based session expiry.
- **Gen-Z UI:** Simplified popup with real statistics (Checked / Suspicious / Blocked), clean summary line, Focus Mode quick-toggle button, and no technical jargon visible to end users.
- **Honest 4-state classification:** Verdicts are now `safe` (Google confirmed clean), `suspicious`, `dangerous`, and `unchecked` (never green unless Google verified). Unknown websites no longer show a false green indicator.
- **Beautiful warning pages:** Unified `warning.html` supports both suspicious (amber gradient, "Continue Anyway" available) and dangerous (red gradient, acknowledgement checkbox required before bypass) verdicts. Each state has distinct icon, copy, and button layout.
- **Block This Website button:** From the warning page, users can permanently block a site. The block is recorded, stats updated, and a confirmation toast shown.
- **Statistics:** Privacy-preserving stats using SHA-256 host hashes for deduplication — unique websites checked, suspicious detections, and security blocks tracked separately and correctly (page refreshes not double-counted).
- **Advanced settings collapsed:** Google API key settings hidden inside a `<details>` element so normal users never see API quotas or technical configuration.

### Detection Engine Improvements
- Honest verdict: `evaluate()` in `background.js` returns `unchecked` (not `safe`) when Google has not confirmed a URL is clean.
- False-positive reduction: expanded official domains for Google, Microsoft, Apple, Amazon, PayPal, Dropbox; restricted brand-prefix matching to known lure suffixes.
- Typosquatting: digit-lookalike normalization across all host tokens including subdomains and hyphenated parts.
- IDN & lookalike: punycode detection improved; numeric look-alike normalisation applied before all brand checks.
- Redirect detection: `onBeforeNavigate` tracks initial URLs; `server_redirect` raises verdict from parent navigation only when appropriate.
- SPA support: `webNavigation.onHistoryStateUpdated` triggers re-evaluation for single-page application route changes.
- Race condition fix: per-tab navigation tokens prevent delayed API responses from overwriting a tab that navigated away.
- Local/private IP classification: added `0.0.0.0`, `169.254.x.x`, `100.64.x.x` CGNAT, `.local` mDNS hosts, single-label intranet names, IPv6 loopback, link-local, ULA, and IPv4-mapped ranges.

### Bug Fixes
- **Subdomain blocking:** `findHostEntry` looks up parent domains so a subdomain of a blocked host correctly shows warning details and allows 10-minute overrides.
- **Override rule preservation:** `resyncRules()` preserves active, non-expired temporary allow rules when syncing declarativeNetRequest rules.
- **Tab cleanup:** `tabs.onRemoved` cleans up `tab:*` and `pending:*` session storage entries.
- **Delayed API isolation:** Tab navigation tokens and active-tab URL verification prevent slow API responses from redirecting wrong tabs.
- **API key handling:** `setApiKey` message clears stale backoff and cache; `auth` error kind added for HTTP 400/403; `minute-limit` vs `daily-limit` distinguished in UI.
- **URL sanitization:** `#fragment` and `username:password@` stripped before hashing or sending to Google Safe Browsing.
- **Incorrect host blocking:** Fixed `isAllowed` to respect parent-domain overrides cleanly.
- **Focus Mode open-tab enforcement:** Enabling Focus Mode immediately redirects already-open tabs matching the blocked list.
- **Focus Mode lock:** Sites cannot be individually removed while Focus Mode is ON (must disable entire session first).

### UI / Design
- Popup: stats grid (3 boxes), `popup-actions` row with Focus Mode + Settings buttons, protection toggle, clean domain badge.
- Warning pages: `body.warning[data-verdict="suspicious"]` amber gradient; `body.warning[data-verdict="dangerous"]` red gradient; `body.focus-page` green gradient.
- Settings: reorganised into Protection / Focus Mode / Appearance / Privacy panels with collapsible advanced settings.
- Icons: premium toolbar icons with refined shield shape and bolder, more readable glyphs at 16 px.
- Shared CSS: Focus Mode styles, stat-box grid, popup-actions, warn-tile states, advanced-box collapsible, item-actions.

### Developer / Test
- `lib/focus.js`: pure Focus Mode logic (normalize, add, edit, remove, isFocusActive, matchesFocusDomain, formatRemaining, FOCUS_PRESETS).
- `lib/stats.js`: privacy-preserving stats with SHA-256 deduplication.
- `tests/unit/focus-and-stats.test.js`: 6 unit tests for Focus Mode and stats.
- `tests/integration/background.test.js`: full rewrite with 12 integration tests covering Focus Mode lifecycle, stats, warning page redirect, blockFromWarning, delayed API isolation, auth error, and tab cleanup.
- Total: **50 tests, all passing**.

---

## v1.0.0

### Bug Fixes & Improvements
- **False-positive reduction (`lib/engine.js`):**
  - Expanded official domains for Google, Microsoft, Apple, Amazon, PayPal, and Dropbox.
  - Restricted brand-prefix matching (`t.startsWith(brand)`) to known credential/lure suffixes so legitimate domains like `applegate.com` or `dropboxusercontent.com` are not flagged.
  - Raised minimum brand length for Levenshtein typosquatting to 6+ characters and added dictionary allowlist guards so legitimate words like `apply.com`, `maple.com`, `ample.com`, and `goggle.com` are not flagged.
- **Typosquatting & impersonation (`lib/engine.js`):**
  - Added digit-lookalike normalization across all host tokens (catching subdomain and hyphenated lookalikes such as `paypa1.evil.com` and `paypa1-login.com`).
- **Local & private IP classification (`lib/engine.js`):**
  - Added `0.0.0.0`, `169.254.0.0/16` (link-local), `100.64.0.0/10` (CGNAT), `.local` mDNS hosts, single-label intranet hosts, and IPv6 local/private/IPv4-mapped ranges (`[::]`, `fe80::`, `fc00::`/`fd00::`, `[::ffff:127.0.0.1]`, `[::ffff:192.168.x.x]`).
- **Privacy & URL sanitization (`lib/engine.js`, `lib/safebrowsing.js`, `background.js`):**
  - Stripped URL `#fragment` and `username:password@` before hashing for cache or sending URLs to Google Safe Browsing.
- **Subdomain blocking & warning-page fixes (`background.js`):**
  - Added parent-domain lookup (`findHostEntry`) so navigating to a subdomain of a blocked host populates warning details and allows temporary 10-minute overrides cleanly.
  - Fixed `isAllowed` to respect parent-domain overrides.
- **Override rule preservation (`background.js`):**
  - Fixed `resyncRules()` so active, non-expired temporary `allow` rules are preserved when unblocking other hosts or syncing rules.
- **Delayed API response isolation (`background.js`):**
  - Added per-tab navigation tokens (`tabNavTokens`) and active-tab URL verification so slow/delayed API responses cannot overwrite or redirect a tab that has already navigated away.
- **Redirect detection (`background.js`):**
  - Tracked initial `onBeforeNavigate` URLs for `server_redirect` attribution and excluded fresh address-bar/bookmark/back-forward navigations from inheriting previous-tab verdicts.
- **SPA navigation & tab lifecycle (`background.js`):**
  - Added `webNavigation.onHistoryStateUpdated` listener for single-page application route changes.
  - Added `tabs.onRemoved` listener to clean up `tab:*` and `pending:*` session entries.
  - Added `checkOpenTabs()` on install/startup and when re-enabling protection.
- **API key validation, error status & backoff (`lib/safebrowsing.js`, `background.js`, `options.js`, `popup.js`):**
  - Added `auth` error handling for HTTP 400/403 responses.
  - Added `setApiKey` handler to reset stale backoff/error state and clear cache immediately when saving or removing a key.
  - Distinguished `minute-limit` vs `daily-limit` status messages in `popup.js` and `options.js`, and corrected status priority when protection is off.
- **Accurate privacy wording (`extension/options.html`):**
  - Clarified that the check cache stores SHA-256 hashes while the blocked-host list stores hostnames locally for `declarativeNetRequest`.
