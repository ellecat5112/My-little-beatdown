# Releasing My Little Beatdown

## Checklist

1. **Version.** Bump `version` in `package.json` (and run
   `npm install --package-lock-only`). This is the app version shown in the
   menu, the installers and crash reports. Leave `engineVersion` in
   `public/assets/manifest.json` alone unless the add-on API changed:
   add-ons declare a range such as `"engine": ">=0.1.0 <1.0.0"` against it.
2. **Generated art.** If the pose rig, variant art, props or the sheet
   changed, run `npm run sprites -- bake` (and `npm run icon` for the icon)
   and commit the results.
3. **Checks.**
   ```bash
   npm run typecheck
   npm test
   npm run validate:data
   npm run build
   ```
4. **Smoke test a packaged build** on at least one OS: `npm run dist:linux`
   (or `dist:win` / `dist:mac`), install it, start a Versus match, an online
   room against `npm run server`, and open a replay. Check that F7/F8 and the
   Rollback Test entry are absent (developer mode is off when packaged).
5. **Tag and push.**
   ```bash
   git tag v1.0.0
   git push origin v1.0.0
   ```
   `.github/workflows/release.yml` re-runs the checks, builds the Windows
   (NSIS), macOS (DMG, x64 + arm64) and Linux (AppImage, deb) installers,
   attaches them to a **draft** GitHub release, and pushes the lobby server
   image to `ghcr.io/<owner>/my-little-beatdown-server:<tag>`. Review the
   draft and publish it.

## Code signing

The workflow builds unsigned installers (`CSC_IDENTITY_AUTO_DISCOVERY=false`).
Players will see Windows SmartScreen ("More info" → "Run anyway") and macOS
Gatekeeper (right-click → Open) warnings. To sign, add the certificates as
repository secrets and remove that variable:

- Windows: `CSC_LINK` (base64 .pfx) and `CSC_KEY_PASSWORD`.
- macOS: `CSC_LINK`, `CSC_KEY_PASSWORD`, plus `APPLE_ID`,
  `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` for notarization.

## Online server

Players need a lobby server for internet play (LAN play can use *Host LAN
Server* in the desktop app). Either:

```bash
docker run -d --restart unless-stopped -p 7380:7380 \
  -e MLB_SERVER_NAME="Beatdown Server" ghcr.io/<owner>/my-little-beatdown-server:v1.0.0
```

or `npm run server` on any machine with Node 22. Browser builds served over
https need `wss://`: put a TLS reverse proxy (Caddy, nginx) in front of the
server. See [docs/NETWORKING.md](docs/NETWORKING.md) for TURN/ICE settings.

## Web build

`npm run build:web` writes a static site to `dist/` (relative URLs, works
from any path). Saves go to the browser's localStorage. Add-ons are
desktop-only.

## Crash reports

When a scene throws, the game saves the profile, writes
`logs/crash-<time>.json` to the user data folder (Settings → Data → Open
User Data Folder) and returns to the main menu. Repeated errors stop the game
on an error screen instead of looping. The desktop app also logs main-process
errors and renderer crashes to `logs/main.log` and reloads a crashed window.
Ask players for these files when they report a bug.

## Developer mode

Testing cheats (F7 bits, F8 forced holiday dates, Settings → Data sandbox
unlock-all and forced date, Events → Testing, Main Menu → Rollback Test) are
only available in developer mode: the Vite dev server, source builds
(`npm start`, `npm run dev:desktop`), `MLB_DEV=1` on an installed build, or
`?dev` in a browser build's URL. Release builds ignore cheat values in a
settings file.

## Licence and fan-game notice

`package.json` is `"license": "UNLICENSED"`: all rights reserved, no
open-source licence has been chosen. Choose one (or keep it closed) before
inviting contributions. Whatever you pick covers only the original work: see
[NOTICE.md](NOTICE.md). The game must stay free and non-commercial, and the
installers and the main menu carry the not-affiliated-with-Hasbro notice.
