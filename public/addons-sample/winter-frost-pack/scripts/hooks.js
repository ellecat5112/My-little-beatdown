// Winter Frost Pack - sample hook script.
//
// Addon scripts are ES modules whose default export receives the engine's
// AddonApi. They SUPPLEMENT the engine through documented extension points
// (see docs/ADDONS.md); they never patch engine source files.
//
// IMPORTANT: "sim.*" hooks run inside the deterministic simulation. They must
// be pure integer math on their arguments (no Math.random, Date, floats) so
// rollback and replays stay in sync. Netplay rooms require every player to
// have the same set of sim-hook addons (compared by fingerprint).

export default function register(api) {
  api.log(`Winter Frost Pack hooks loaded (engine ${api.engineVersion})`);

  // Deterministic combat hook: Frostbite's hits on a dragon are reduced by
  // 5% (dragons run warm). Integer permille math only.
  api.hooks.on('sim.modifyDamage', (ctx) => {
    if (ctx.attackerCharacter === 'frostbite' && ctx.defenderGroups.includes('dragon')) {
      return Math.trunc((ctx.damage * 950) / 1000);
    }
    return ctx.damage;
  });

  // Presentation-only HUD hook: a little snowflake badge in the corner.
  api.hooks.on('hud.draw', (ctx) => {
    if (!ctx.holiday || !ctx.holiday.modifiers || !ctx.holiday.modifiers.snow) return;
    const g = ctx.g;
    g.fillStyle = '#e0f8ff';
    const x = ctx.width - 12;
    const y = 30;
    g.fillRect(x - 3, y, 7, 1);
    g.fillRect(x, y - 3, 1, 7);
    g.fillRect(x - 2, y - 2, 1, 1);
    g.fillRect(x + 2, y + 2, 1, 1);
    g.fillRect(x + 2, y - 2, 1, 1);
    g.fillRect(x - 2, y + 2, 1, 1);
  });

  // Economy hook: +10% match payout when playing an add-on character.
  api.hooks.on('economy.modifyReward', (ctx) => {
    if (ctx.playerCharacter === 'frostbite') return Math.round(ctx.amount * 1.1);
    return ctx.amount;
  });
}
