/**
 * Developer mode: unlocks the testing cheats (currency +/-, forced dates,
 * sandbox unlock-all). On in the Vite dev server, in an unpackaged desktop
 * build (`npm start`, `npm run dev:desktop`), with MLB_DEV=1 on a packaged
 * build, or with `?dev` in the page URL. Release builds hide the cheats and
 * ignore cheat values left in a settings file.
 *
 * The F1 overlay itself (boxes, frame data, rollback stats, add-on
 * inspector) is a player tool and stays available everywhere.
 */
let cached: boolean | null = null;

export function developerMode(): boolean {
  if (cached !== null) return cached;
  let on = false;
  try {
    on = !!import.meta.env?.DEV;
  } catch {
    on = false;
  }
  try {
    if (!on && typeof location !== 'undefined') on = new URLSearchParams(location.search).has('dev');
  } catch {
    /* no location (tests, workers) */
  }
  cached = on;
  return on;
}

/** Tests only. */
export function setDeveloperModeForTests(on: boolean | null): void {
  cached = on;
}
