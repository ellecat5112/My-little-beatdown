# Sharing My Little Beatdown with friends

The game is shared privately: your own server hosts a secret download page
and the update files, friends install from that page, and their games update
themselves from it. Nothing is published on GitHub Releases, an app store or
any public site.

```
  your server (npm run server / Docker)          friends' computers
  ├─ lobby for online play          ws://host:7380   <── the game
  └─ /get/<secret key>/             download page    <── Setup.exe / .dmg / .AppImage
       latest*.yml + installers     update files     <── the game checks at start-up
```

## 1. Set up the server (once)

Run the lobby server with a releases folder on a machine your friends can
reach (a home PC with a forwarded port, a small VPS, ...):

```bash
npm run build:electron
node dist-electron/server/main.js --releases ./releases --name "Pony Night"
# or with Docker:
docker build -t mlb-server .
docker run -d --restart unless-stopped -p 7380:7380 -v mlb-data:/data -e MLB_SERVER_NAME="Pony Night" mlb-server
```

It prints the private download link, for example
`http://192.168.1.20:7380/get/m7XWXer0cSuonoIC/` (Docker: `docker logs`).
The key is random, saved in `releases/.download-key`, and stays the same
across restarts. Anyone with the link can download the game, so only give it
to friends. Wrong keys, folder listings and hidden files all return 404.

Use the address friends reach from outside: your public IP or, better, a
domain name (a free dynamic-DNS name works). **The link is baked into the
installers**, so if it changes, everybody needs a new installer. For
`https://`, put a TLS reverse proxy (Caddy, nginx) in front of the server.

## 2. Build the installers

```bash
export MLB_UPDATE_URL="http://your.host:7380/get/<key>"   # the link, without the trailing /
npm run dist:win     # on Windows (or the release workflow, below)
npm run dist:mac     # on a Mac
npm run dist:linux   # on Linux
```

| OS | What friends get | Updates |
| --- | --- | --- |
| Windows | `My Little Beatdown Web Setup <version>.exe`: a small one-click installer: double-click, it downloads the game from your server, installs it, adds Start menu and desktop shortcuts, registers an uninstaller and starts the game | install themselves |
| macOS | `.dmg` (drag to Applications) | the game says a new version is out and opens the download page (macOS blocks in-place updates of unsigned apps) |
| Linux | `.AppImage` (runs as-is) and `.deb` | install themselves |

Without `MLB_UPDATE_URL` you get offline installers that never check for
updates: on Windows a single self-contained one-click
`My Little Beatdown Setup <version>.exe` (about 100 MB) that needs no server.

## 3. Publish a version

1. Bump `version` in `package.json` (and `npm install --package-lock-only`).
   Leave `engineVersion` in `public/assets/manifest.json` alone unless the
   add-on API changed.
2. Run the checks: `npm run typecheck && npm test && npm run validate:data`.
3. Build the installers (step 2) for every OS you need.
4. Copy the files from `release/` into the server's releases folder:
   installers (`*.exe`, `*.7z`, `*.dmg`, `*.zip`, `*.AppImage`, `*.deb`,
   `*.blockmap`) **first**, the `latest*.yml` files **last**. Games see the
   new version as soon as its `latest*.yml` is there. With Docker:
   `docker cp release/. <container>:/data/releases/`.

Old versions can be deleted from the folder; the page only lists the newest.

### Or let GitHub build them

`.github/workflows/release.yml` builds all three OSes when you push a tag:

```bash
git tag v1.0.1 && git push origin v1.0.1
```

Add these repository secrets first (Settings → Secrets and variables →
Actions):

- `MLB_UPDATE_URL`: the download link from step 1.
- Optional, to copy the files to your server automatically:
  `MLB_DEPLOY_HOST` (`user@your.host`), `MLB_DEPLOY_PATH` (the releases
  folder on it) and `MLB_DEPLOY_SSH_KEY` (a private key allowed to log in).

The files are attached to a **draft** release, which only you can see.
Don't publish it. The workflow uploads no Actions artifacts and pushes no
container images. Note that the repository itself (code and sprites) is
visible to everyone while it is public: make it private in the repository
settings to keep the whole project secret.

## Updating and uninstalling (for your friends)

- **Updates:** Settings → Data → Updates. *Automatic Updates* (on by
  default) checks at start-up and downloads in the background; the update
  installs when the game closes, or straight away with *Restart Now*. The
  main menu shows `NEW!` / `UPDATE!` next to Settings.
- **Uninstall:** Settings → Data → Uninstall Game (Windows; press twice), or
  Windows Settings → Apps. Saves and add-ons in the user data folder are
  kept. On macOS drag the app to the Trash; on Linux delete the AppImage or
  `sudo apt remove my-little-beatdown`.

## Code signing (optional)

The installers are unsigned, so Windows SmartScreen ("More info" → "Run
anyway") and macOS Gatekeeper (right-click → Open) warn the first time. To
sign, add `CSC_LINK` / `CSC_KEY_PASSWORD` (and `APPLE_ID`,
`APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` on macOS) as secrets and drop
`CSC_IDENTITY_AUTO_DISCOVERY`. A signed macOS build can also update itself
in place: change `inPlace` in `electron/updater.ts`.

## Crash reports

A scene that throws saves the profile, writes `logs/crash-<time>.json` in
the user data folder (Settings → Data → Open User Data Folder) and returns
to the menu. The desktop app also logs updater and main-process errors to
`logs/main.log`. Ask friends for these files when something breaks.

## Developer mode and the DEV edition

Testing cheats (Main Menu → Dev Tools, F7 bits, F8 forced dates, sandbox
unlock-all, Events → Testing, Main Menu → Rollback Test) only exist in
developer mode: the Vite dev server, source builds (`npm start`,
`npm run dev:desktop`), `MLB_DEV=1` on an installed build, `?dev` in a
browser build's URL, or the DEV edition.

The **DEV edition** is a separate installer with developer mode baked in:

```bash
npm run dist:win:dev     # -> release/My Little Beatdown DEV Setup <version>.exe
```

CI builds it on every push into the private draft release
`windows-dev-exe`. It installs as "My Little Beatdown DEV" next to the
normal game (own shortcuts, own uninstaller, own save folder
`%APPDATA%\My Little Beatdown DEV`) and never checks for updates.
Main Menu → **Dev Tools** sets your bits to any amount (type it, +10,000 /
+100,000 / +1,000,000, Max Out at 999,999,999, or Reset to 0). Keep it to
yourself: it is meant for testing, not for sharing with friends.
