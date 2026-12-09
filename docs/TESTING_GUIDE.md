# Testing guide

## Automated (needs Node 20+)

```
npm test              # everything (about 85 seconds; the animation tests wait in real time)
npm run test:unit
npm run test:integration
```

Results of the last run: `tests/test-results/unit-and-integration-results.txt` (114 tests, 114 passed, simulated browser).

| Suite | What it proves |
|---|---|
| `unit/engine`, `unit/detection-hardcore` | Detection rules; 30 legitimate sites never flagged; phishing patterns caught; local/private addresses unchecked; malformed input never throws; a page check takes about 0.09 ms (20,000 checks within a 6 s CPU-time budget, measured as CPU time so a busy machine cannot fail it) |
| `unit/policy`, `unit/focus-and-stats` | Cache expiry, back-off, request caps, Google error handling, Focus Mode, statistics |
| `unit/toolbar` | Every icon frame exists at 3 sizes; scan then pop then final order; an old result can never overwrite a new one; closed tabs never crash it |
| `unit/package` | Manifest, exact permissions, every file/import/element id/CSS class resolves, no secrets, no eval or remote code, only Google network hosts, size budget, nothing dev-only inside the extension |
| `integration/background` | Original end-to-end flows: blocking, override, Focus Mode, subdomains, stale answers, statistics |
| `integration/hardcore` | Scan sequence; all five indicators; multi-tab; Google flag; privacy of what is sent; storage hygiene; timeout, 500, offline; rate limit; cache expiry; key validation; races; SPA; redirects; safety net; toggle; override survival; restart; tab cleanup; permission use |
| `integration/chaos` | 400 random overlapping events; no errors, valid state, bounded storage, still works (seed set by `CHAOS_SEED`; six seeds passed) |

I also checked the tests can fail: removing the stale-result guard and making the hollow tick show as "safe" were each caught.

## Manual checklist for Microsoft Edge (not run here)

1. Install per `INSTALLATION.md`. Pin Nuvo. Icon at rest: the blue-violet shield with a smiling face.
2. Open `https://www.wikipedia.org`. Expect the face looking left/right with a light beam for about a second, a pop, then a **hollow green tick**. Click the icon: "Looks clear", "Checked on this device only".
3. Add a Google key. Expected: "Key works". Reload wikipedia: expect a **solid green tick**, "Verified safe".
4. Enter a wrong key: expect a red message and no change.
5. Open `edge://settings`: grey `?`, "Not a website".
6. Open `http://paypal-secure-login.example.xyz/signin`: warning page appears (red shield, shake). Test **Go back to safety**, the tick box, **Continue anyway** (allowed 10 minutes) and **Block this website**.
7. Open `https://amaz0n.com/` (will not load, but the address is scanned): orange `!`, **no** warning page, popup explains why.
8. Open three tabs at once on different sites: each keeps its own icon.
9. Switch protection off in the popup: pale grey icon; nothing is blocked. Switch on: tabs re-scan.
10. Turn Wi-Fi off, open a page: hollow tick and a Google-unavailable note. Turn Wi-Fi on, revisit: solid tick.
11. Close and reopen Edge: blocks remain; open tabs are scanned again.
12. With a key, open Google's test page `https://testsafebrowsing.appspot.com/s/phishing.html`: expect a red block with "Advisory provided by Google". (Needs a real key and internet.)
13. **Link-click blocking:** after step 6, find a page with a link to that address (or paste one into a local file) and click it. Report whether you get Nuvo's warning page or an Edge "blocked" page.
14. Run `node tests/integration/edge-verify.mjs` from the project folder on Windows (edit `EDGE_PATH` at the top if needed). It checks that the extension loads, the pages open, frames load, icons set, phishing patterns redirect, and suspicious patterns do not.

Edge's own SmartScreen may show separate warnings; that is not Nuvo.
