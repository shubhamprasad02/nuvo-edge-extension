# Install Nuvo in Microsoft Edge

1. Download the project ZIP and right-click it, then **Extract All...**. Pick a folder you will keep, for example `C:\Users\<you>\Nuvo`. Inside you will find a folder named **extension**. That is the folder Edge loads: you must see `manifest.json` directly inside it. (`release/Nuvo-Edge-v1.2.1.zip` contains the same files with `manifest.json` at its root, if you prefer to extract that instead.)
2. Open Edge and go to `edge://extensions`.
3. Turn on **Developer mode** (bottom-left).
4. Click **Load unpacked** and choose the **extension** folder (the one that contains `manifest.json`).
5. Click the puzzle-piece icon in the toolbar and **pin Nuvo** (eye icon) so the shield stays visible.
6. Optional: open Nuvo (click the shield, then Settings) and add a Google key (see `API_SETUP.md`).
7. Test it: open any website. The shield should look around for about a second, pop, and settle on a hollow green tick (or a solid one with a key).

**Updating:** replace the folder's contents with the new version, then press the reload button on Nuvo's card in `edge://extensions`. If you move or delete the folder, Edge stops loading Nuvo.

**Do not** select the .zip itself; Edge only loads a folder. Edge may show a "developer mode extensions" notice at start-up. That is normal for unpacked extensions.

If a new website shows a grey shield and never scans: reload Nuvo in `edge://extensions`, click **service worker** on its card to see any error, and tell me what it says.
