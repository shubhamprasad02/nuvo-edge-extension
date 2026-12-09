# Nuvo – Private, Real-Time Browser Safety & Focus Extension

Nuvo is a small, friendly and private browser safety extension for **Microsoft Edge** (and other Chromium browsers, Manifest V3). Open a website and Nuvo scans it, then tells you at a glance whether it is **safe, suspicious or dangerous**. It also includes a **Focus Mode** to block distracting sites on a timer.

![Nuvo popup](docs/screenshots/popup.png)

## Features

- **On-device threat detection:** brand impersonation, look-alike domains, fake sign-in pages, raw-IP logins, hidden credentials and risky redirects. Works offline.
- **Pre-load blocking:** dangerous sites are blocked before they load, with "Go back to safety", a 10-minute "Continue anyway" and a permanent "Block this website".
- **Optional Google Safe Browsing:** add your own free key for verified-safe results.
- **Focus Mode:** block distracting websites for a set time.
- **Light, Dark and System themes.**
- **Local statistics and history** (stored only on your device).
- Lightweight (about 300 KB), no servers, no analytics.

## Screenshots

| Popup | Warning page | Focus Mode |
|---|---|---|
| ![Popup](docs/screenshots/popup.png) | ![Warning](docs/screenshots/warning.png) | ![Focus](docs/screenshots/focus.png) |

## Toolbar icon meanings

| Icon | Meaning |
|---|---|
| Shield with moving eyes | Scanning this website |
| Solid green tick | Verified safe by Google Safe Browsing (needs a free key) |
| Hollow green tick | Looks clear to Nuvo's on-device scan (not verified by Google) |
| Orange `!` | Suspicious. Not blocked, be careful |
| Red cross | Dangerous. Blocked with a warning page |
| Grey `?` | Not checked (for example `edge://settings` or a local address) |
| Pale grey bars | Protection is switched off |

## Install in Microsoft Edge (about 2 minutes)

**Option A: Download the whole project**

1. On this page click the green **Code** button, then **Download ZIP**.
2. Right-click the ZIP and choose **Extract All...**. Choose a folder you will keep (do not delete it later).
3. Open Edge and go to `edge://extensions`.
4. Turn on **Developer mode** (bottom-left).
5. Click **Load unpacked** and select the **`extension`** folder (the one that contains `manifest.json`).
6. Click the puzzle-piece icon in the toolbar and **pin Nuvo**.

**Option B: Use the ready-made release ZIP**

1. Download `release/Nuvo-Edge-v1.2.1.zip` and extract it.
2. Follow steps 3 to 6 above, selecting the extracted folder (it has `manifest.json` directly inside).

> Edge only loads a **folder**, never the `.zip` file itself. Edge may show a "developer mode extensions" notice at start-up. That is normal for unpacked extensions.

**Updating:** replace the folder's contents with the new version, then press the reload button on Nuvo's card in `edge://extensions`.

## Optional: Google Safe Browsing key

Nuvo works without a key. A free key turns hollow ticks into solid verified ticks. See [docs/API_SETUP.md](docs/API_SETUP.md). The key is stored only on your device and is never part of the extension files.

## Run the automated tests

Requires [Node.js](https://nodejs.org) 18 or newer.

```bash
npm test
```

114 automated tests run against a simulated browser. Real-Edge manual checks are in [docs/TESTING_GUIDE.md](docs/TESTING_GUIDE.md).

## Project layout

```
Nuvo/
  extension/    the installable extension (manifest.json at its root)
  release/      Nuvo-Edge-v1.2.1.zip, ready to load
  tests/        unit and integration tests
  docs/         installation, API setup, privacy, permissions, testing
  development/  tools such as the icon generator
```

## Privacy

No servers, no analytics. Without a key nothing you browse leaves your device. With a key, only `scheme://host/path` of an uncached page is sent to Google Safe Browsing (no query string, no fragment, no login details). Full details: [docs/PRIVACY_POLICY.md](docs/PRIVACY_POLICY.md).

## Limitations

No security tool catches everything. See [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md). Nuvo is not published on any extension store.

## Documentation

- [Installation](docs/INSTALLATION.md)
- [Google key setup](docs/API_SETUP.md)
- [Privacy policy](docs/PRIVACY_POLICY.md)
- [Permissions](docs/PERMISSIONS.md)
- [Testing guide](docs/TESTING_GUIDE.md)
- [Changelog](docs/CHANGELOG.md)

## License

MIT License. See [LICENSE](LICENSE).
