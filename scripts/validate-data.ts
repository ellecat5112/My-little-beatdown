/**
 * Data validator: `npm run validate:data [-- <addons-dir> ...]`
 *
 * Compiles every bundled character/stage/data file exactly like the game
 * does, loads add-on folders (default: public/addons-sample) including their
 * hook scripts, cross-checks references (ladders, story chapters, palettes,
 * matchup groups) and runs a short deterministic smoke simulation for every
 * character. Exits with code 1 if any error is found, so it can gate CI or
 * an add-on author's workflow.
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { pathToFileURL } from 'url';
import type { AddonListing } from '../shared/host-api';
import { AddonLoader } from '../src/engine/addons/addonLoader';
import { HookRegistry } from '../src/engine/addons/hooks';
import { ContentRegistry, loadCoreContent } from '../src/engine/data/registry';
import { createMatchContext } from '../src/engine/modes/matchFactory';
import { createWorld, startRound, step, worldChecksum } from '../src/engine/sim/simulate';

const ROOT = resolve(__dirname, '..');
const PUBLIC = join(ROOT, 'public');

/** URL-ish fetcher over the filesystem: "assets/..." or "file:///abs/...". */
async function fsFetch(url: string): Promise<unknown> {
  const path = url.startsWith('file://') ? new URL(url).pathname : join(PUBLIC, url.replace(/^\.?\//, ''));
  return JSON.parse(readFileSync(decodeURIComponent(path), 'utf8'));
}

function listAddons(dir: string): AddonListing[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const folder = d.name;
      const manifestPath = join(dir, folder, 'addon.json');
      let manifest: unknown = null;
      let manifestError: string | null = null;
      try {
        manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      } catch (e) {
        manifestError = existsSync(manifestPath) ? `addon.json: ${(e as Error).message}` : 'missing addon.json';
      }
      return { folder, manifest, manifestError, baseUrl: pathToFileURL(join(dir, folder)).href + '/' };
    });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const addonDirs = args.length ? args.map((a) => resolve(a)) : [join(PUBLIC, 'addons-sample')];
  let errors = 0;
  let warnings = 0;
  const report = (sev: 'error' | 'warning', where: string, msg: string) => {
    if (sev === 'error') errors++;
    else warnings++;
    console.log(`${sev === 'error' ? 'ERROR' : 'warn '}  ${where}: ${msg}`);
  };

  const registry = new ContentRegistry();
  await loadCoreContent(registry, fsFetch, 'assets/');
  console.log(`core: ${registry.characters.size} characters, ${registry.stages.size} stages, engine ${registry.engineVersion}`);

  const hooks = new HookRegistry();
  const loader = new AddonLoader(registry, hooks, fsFetch, (url) => import(url), (m) => console.log(`  [addon] ${m}`));
  for (const dir of addonDirs) {
    const listings = listAddons(dir);
    console.log(`add-ons in ${dir}: ${listings.map((l) => l.folder).join(', ') || '(none)'}`);
    const recs = await loader.loadAll(listings, new Set());
    for (const r of recs) {
      console.log(`  ${r.id} v${r.version}: ${r.status}`);
      for (const e of r.errors) report('error', `addon ${r.folder}`, e);
      for (const w of r.warnings) report('warning', `addon ${r.folder}`, w);
    }
  }
  registry.validateReferences();
  for (const i of registry.issues) report(i.severity, i.source, i.message);

  // Group references used by characters must exist in the matchup chart.
  for (const c of registry.characters.values()) {
    for (const gid of c.groups) if (!registry.matchups.groups.has(gid)) report('warning', `character ${c.id}`, `group "${gid}" is not defined in any matchup chart`);
    if (!c.palettes.length) report('error', `character ${c.id}`, 'has no palettes');
    if (c.awakening && !c.palettes.some((p) => p.id === c.awakening!.palette)) report('error', `character ${c.id}`, `awakening palette "${c.awakening.palette}" not found`);
  }

  // Smoke simulation: every character vs the first one on every stage.
  const chars = [...registry.characters.keys()];
  for (const stage of registry.stages.keys()) {
    for (const id of chars) {
      try {
        const ctx = createMatchContext(registry, hooks, { characters: [id, chars[0]!], stage, seed: 7, roundsToWin: 1, roundSeconds: 10, competitive: false });
        const run = () => {
          const w = createWorld(ctx);
          startRound(ctx, w);
          let s = 12345;
          for (let f = 0; f < 600; f++) {
            s = (s * 1103515245 + 12345) >>> 0;
            step(ctx, w, [(s >>> 8) & 0x3ff, (s >>> 18) & 0x3ff]);
          }
          return worldChecksum(w);
        };
        const a = run();
        const b = run();
        if (a !== b) report('error', `sim ${id}@${stage}`, 'non-deterministic result (check sim.* hooks for Math.random / Date / floats)');
      } catch (e) {
        report('error', `sim ${id}@${stage}`, (e as Error).message);
      }
    }
  }

  console.log(`\n${errors} error(s), ${warnings} warning(s)`);
  process.exit(errors ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
