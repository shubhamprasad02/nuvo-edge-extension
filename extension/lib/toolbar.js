// Nuvo toolbar indicator.
//
//   scanning  ->  the Nuvo shield looks around while a light beam sweeps down it
//   result    ->  a short "pop" and then the final icon:
//                 safe (solid green tick)     Google confirmed no known threats
//                 clear (hollow green tick)   scanned on this device only
//                 suspicious (orange !)       could be a scam, be careful
//                 dangerous (red cross)       blocked
//                 unchecked (grey ?)          not a website / could not check
//
// The icons are pre-rendered PNGs in icons/state/, so painting never depends on
// runtime image drawing. The animation re-sets the icon on every frame. That matters
// because the browser resets a tab's toolbar icon whenever the tab navigates, and
// the very next frame simply puts it back.

export const FRAME_MS = 110;
export const POP_MS = 95;
export const SCAN_FRAMES = 8;
// A scan is shown for at least this long so quick local checks are still visible.
export const MIN_SCAN_MS = 850;
// Give up animating after this long and fall back to the grey "?" icon.
export const MAX_SCAN_MS = 12_000;

const TITLES = {
  scanning: 'Nuvo – Scanning this website…',
  safe: 'Nuvo – Verified safe. Google found no known threats.',
  clear: 'Nuvo – Nothing suspicious found (checked on this device).',
  suspicious: 'Nuvo – Could be suspicious. Be careful.',
  dangerous: 'Nuvo – Dangerous website.',
  unchecked: 'Nuvo – Not checked.',
  off: 'Nuvo – Protection is off.',
  focus: 'Nuvo – Blocked by Focus Mode.',
};

const ICON_STATES = new Set(['safe', 'clear', 'suspicious', 'dangerous', 'unchecked', 'off', 'focus']);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Maps any verdict string to the name of an icon family.
export function iconName(verdict) {
  return ICON_STATES.has(verdict) ? verdict : 'unchecked';
}

export const titleFor = (verdict) => TITLES[verdict] || TITLES.unchecked;

const paths = (name) => ({
  16: `icons/state/${name}-16.png`,
  32: `icons/state/${name}-32.png`,
  48: `icons/state/${name}-48.png`,
});

// One loop per tab. `gen` changes whenever the tab starts or ends a scan, so an
// old animation can never paint over a newer one.
const loops = new Map();
const generations = new Map();
const bump = (tabId) => {
  const gen = (generations.get(tabId) || 0) + 1;
  generations.set(tabId, gen);
  return gen;
};

async function setIcon(tabId, name) {
  try {
    await chrome.action.setIcon({ tabId, path: paths(name) });
    return true;
  } catch {
    return false; // the tab closed
  }
}

async function setTitle(tabId, title) {
  try {
    await chrome.action.setTitle({ tabId, title });
    await chrome.action.setBadgeText({ tabId, text: '' });
  } catch {
    // the tab closed
  }
}

export const isScanning = (tabId) => loops.has(tabId);

// Starts (or keeps running) the scanning animation for a tab.
export function startScan(tabId) {
  const running = loops.get(tabId);
  if (running) {
    // A new page started while the old result was still settling. Cancel that
    // pending result (it is out of date) and restart the minimum scan time.
    running.ticket += 1;
    running.startedAt = Date.now();
    return;
  }
  const gen = bump(tabId);
  const loop = { gen, startedAt: Date.now(), frame: 0, ticket: 0 };
  loops.set(tabId, loop);
  setTitle(tabId, TITLES.scanning);

  const tick = async () => {
    if (generations.get(tabId) !== gen || loops.get(tabId) !== loop) return;
    if (Date.now() - loop.startedAt > MAX_SCAN_MS) {
      loops.delete(tabId);
      bump(tabId);
      await paintStatic(tabId, 'unchecked');
      return;
    }
    const ok = await setIcon(tabId, `scan-${loop.frame % SCAN_FRAMES}`);
    if (!ok) {
      loops.delete(tabId);
      return;
    }
    loop.frame += 1;
    loop.timer = setTimeout(tick, FRAME_MS);
  };
  tick();
}

// Stops the animation without painting anything.
export function stopScan(tabId) {
  const loop = loops.get(tabId);
  if (loop?.timer) clearTimeout(loop.timer);
  loops.delete(tabId);
  bump(tabId);
}

// Paints a final icon straight away (no animation).
export async function paintStatic(tabId, verdict) {
  if (verdict === 'scanning') {
    startScan(tabId);
    return;
  }
  stopScan(tabId);
  const name = iconName(verdict);
  await setIcon(tabId, name);
  await setTitle(tabId, titleFor(name));
}

// Ends a scan with a little pop, then the final icon. Without a running scan it
// just paints the icon.
export async function settle(tabId, verdict) {
  const loop = loops.get(tabId);
  if (!loop || verdict === 'scanning') {
    await paintStatic(tabId, verdict);
    return;
  }
  const name = iconName(verdict);
  // Only the newest result may paint. An older one that wakes up later is dropped.
  loop.ticket += 1;
  const ticket = loop.ticket;
  const remaining = MIN_SCAN_MS - (Date.now() - loop.startedAt);
  if (remaining > 0) await sleep(remaining);

  // Another result or another navigation may have arrived while we waited.
  if (loops.get(tabId) !== loop || loop.ticket !== ticket) return;
  if (loop.timer) clearTimeout(loop.timer);
  loops.delete(tabId);
  const gen = bump(tabId);

  for (const frame of [0, 1]) {
    if (generations.get(tabId) !== gen) return;
    if (!(await setIcon(tabId, `pop-${name}-${frame}`))) return;
    await sleep(POP_MS);
  }
  if (generations.get(tabId) !== gen) return;
  await setIcon(tabId, name);
  await setTitle(tabId, titleFor(name));
}

// The neutral icon every tab falls back to before Nuvo has said anything.
export async function paintDefault() {
  try {
    await chrome.action.setIcon({ path: paths('brand') });
    await chrome.action.setBadgeText({ text: '' });
    await chrome.action.setTitle({ title: 'Nuvo' });
  } catch {
    // no window yet
  }
}
