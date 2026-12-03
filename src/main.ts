/**
 * Boot sequence:
 *   host (Electron preload or browser fallback) -> paths/info
 *   -> bundled core content (read-only assets/)
 *   -> save profile (user data) -> add-ons (user add-ons folder, minus disabled)
 *   -> settings -> economy (+ sandbox / forced date from settings)
 *   -> App (screen, input, audio, scenes) -> main menu.
 */
import { AddonLoader } from './engine/addons/addonLoader';
import { HookRegistry } from './engine/addons/hooks';
import { ContentRegistry, loadCoreContent } from './engine/data/registry';
import { EconomyManager } from './engine/economy/economy';
import { ProfileStore } from './engine/economy/profile';
import { fetchJson, getHost, importAddonModule } from './engine/platform/host';
import { SettingsManager } from './engine/settings/settings';
import { App } from './game/app';
import { MainMenuScene } from './game/scenes/mainMenu';
import { SettingsScene } from './game/scenes/settingsScene';

const canvas = document.getElementById('screen') as HTMLCanvasElement;

function status(lines: string[], color = '#ece8ff'): void {
  const g = canvas.getContext('2d');
  if (!g) return;
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  g.fillStyle = '#07060b';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = color;
  g.font = '16px monospace';
  lines.forEach((l, i) => g.fillText(l, 24, 40 + i * 22));
}

async function boot(): Promise<void> {
  status(['My Little Beatdown', 'Loading engine...']);
  const host = getHost();
  const [paths, info] = await Promise.all([host.getPaths(), host.getInfo()]);

  // 1. Bundled, read-only content.
  const registry = new ContentRegistry();
  await loadCoreContent(registry, fetchJson, 'assets/');

  // 2. Persistent profile (needed for the disabled add-on list).
  const profile = new ProfileStore(host, registry.economy.startingBalance);
  await profile.load(registry.economy.startingBalance);

  // 3. Add-ons from the user's add-ons folder.
  status(['My Little Beatdown', 'Loading add-ons...']);
  const hooks = new HookRegistry();
  const loader = new AddonLoader(registry, hooks, fetchJson, importAddonModule as never);
  const listings = await host.listAddons();
  const addons = await loader.loadAll(listings, new Set(profile.profile.addons.disabled));
  registry.validateReferences();
  for (const i of registry.issues) console[i.severity === 'error' ? 'error' : 'warn'](`[content] ${i.source}: ${i.message}`);

  // 4. Settings + economy.
  const settings = new SettingsManager(host, registry.presets);
  await settings.load();
  const economy = new EconomyManager(profile, registry, hooks);

  // 5. App.
  const app = new App({ host, info, paths, engineVersion: registry.engineVersion, registry, hooks, addons, settings, profile, economy, canvas });
  // Sprite sheets (core + add-on atlases) must be decoded before the first frame.
  status(['My Little Beatdown', 'Loading sprites...']);
  await app.sprites.preload(registry, (id, err) => {
    console.error(`[sprites] atlas ${id} failed to load`, err);
    app.toast({ kind: 'error', title: `Sprite sheet "${id}" failed`, detail: err.message.slice(0, 40) });
  });
  app.makeSettings = () => new SettingsScene(app);
  app.makeMainMenu = () => new MainMenuScene(app);
  app.push(new MainMenuScene(app));
  if (info.firstRun) app.toast({ kind: 'info', title: 'Welcome!', detail: `Starting balance: ${economy.balance} ${economy.currencyName}` });
  const loaded = addons.filter((a) => a.status === 'loaded' || a.status === 'partial');
  if (loaded.length) app.toast({ kind: 'info', title: `${loaded.length} add-on${loaded.length > 1 ? 's' : ''} loaded`, detail: loaded.map((a) => a.name).join(', ').slice(0, 40) });
  const broken = addons.filter((a) => a.status === 'error');
  if (broken.length) app.toast({ kind: 'error', title: `${broken.length} add-on(s) failed`, detail: 'See Add-ons screen / F1 > F9' });
  for (const w of economy.activeEvents()) app.toast({ kind: 'gift', title: w.holiday.name, detail: 'Gifts available in Events!' });

  window.addEventListener('beforeunload', () => void profile.saveNow());
  canvas.focus();
  app.start();
  void app.updates.init(settings.settings.updates.autoCheck).catch((e) => console.warn('[updates]', e));
  (window as unknown as { mlbApp?: App }).mlbApp = app;
  window.addEventListener('error', (e) => app.crashed(e.error ?? e.message, 'window', false));
  window.addEventListener('unhandledrejection', (e) => app.crashed(e.reason, 'promise', false));
}

boot().catch((err: unknown) => {
  console.error(err);
  status(['My Little Beatdown failed to start:', String((err as Error)?.message ?? err), 'Check the console (Ctrl+Shift+I) for details.'], '#ff6a6a');
});
