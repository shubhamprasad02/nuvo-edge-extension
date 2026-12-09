# Known limitations and unverified items

## Not verified (be honest with yourself before publishing)
- **Real Microsoft Edge for v1.2.1.** All 114 automated tests ran against a *simulated* browser, in a sandbox with no browser. An earlier version (v1.1.0) passed a real-Edge script; that result is archived and does **not** cover this version. Run `tests/integration/edge-verify.mjs` and the manual checklist in `TESTING_GUIDE.md`.
- **How the new screens look.** The popup, warning, Focus and Settings pages were checked by automated tests (all referenced files, element ids and CSS classes exist) but I could not render them in a browser. Check them with your own eyes. The toolbar icon frames were rendered and inspected as images.
- **Animation timing in real Edge.** Edge resets a tab's toolbar icon on navigation; the scan loop re-applies its frame every ~110 ms to cope with that, based on how Chromium behaves, not on an Edge run.
- **Live Google lookups.** The request format matches Google's documentation, but no real key was available. The key is sent in the `x-goog-api-key` header; saving the key in Settings performs a real test and will immediately show any problem.
- **Blocking after clicking a link.** Blocking uses a redirect to the warning page. Typing an address is covered by the earlier Edge run; a click from another web page is not confirmed (Chromium documentation is mixed about whether the page must be web-accessible). If it fails you would see a browser "blocked" page instead of Nuvo's, and the site is still not loaded.
- **The name "Nuvo".** Store, domain and trademark availability were not checked.

## By design
- **No key means no solid tick.** Without Google, the best result is the hollow "Looks clear" tick.
- **Google is asked after the page starts loading**, so the first visit to a brand-new threat may load before it is stopped. Later visits are blocked from the cache. Offline lists are not implemented (that needs Google's Update API or Safe Browsing v5).
- **Query strings are not sent to Google**, so threats listed only for a specific query string can be missed.
- **Heuristics are not perfect.** They favour fewer false alarms, and the brand list is short. Country sites of big brands (for example `google.co.in`) are trusted by pattern, so a scam on a country code Nuvo trusts but the brand does not own could be missed.
- **Suspicious sites are not blocked.** You see an orange shield and an explanation.
- **Non-commercial.** Google's Lookup API is for non-commercial use.
- **Service worker sleep.** Chrome can pause the extension's background worker. Nuvo stores everything it needs and re-scans any loaded page that has no result, but a long pause can briefly leave an old icon.
- **No in-page banner**; Nuvo only changes the toolbar, popup and warning page.
- No security tool provides 100% protection.
