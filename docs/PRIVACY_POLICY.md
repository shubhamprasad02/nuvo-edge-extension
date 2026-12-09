# Nuvo Privacy Policy

_Draft for the store listing. Before publishing you must host this text at a public web address and add a real contact address._

Nuvo is built to be private. It has **no servers, no accounts, no analytics and no telemetry**.

## What Nuvo never does
- It never reads page content, form fields, passwords or cookies.
- It never sends your browsing history to the developer.

## What stays on your device (browser storage)
- Settings: protection on/off, theme, your optional Google key.
- A block list of sites you or Nuvo blocked (readable website names) and a short history of suspicious sites (readable website names), which you can clear in Settings.
- Statistics counters. Unique sites are counted using one-way SHA-256 hashes.
- A check cache keyed by SHA-256 hashes of addresses, never readable addresses.
- Focus Mode site list and sessions.
- Per-tab status in memory only (cleared when the browser closes). It contains the page address while the tab is open.

## What can leave your device
- **Without a Google key: nothing.**
- **With a key:** for each page that is not already cached, Nuvo sends `scheme://host/path` to Google's Safe Browsing Lookup API. The `?query`, `#fragment` and any `user:password@` are removed first. Local addresses and browser pages are never sent. Google's Privacy Policy applies to that request.
- The key is sent to Google only in a request header.

## Your control
Turn protection off any time (all checks and rules stop). Remove the key, clear history, reset statistics or unblock sites in Settings. Uninstalling removes all stored data.
