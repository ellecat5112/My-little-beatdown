/**
 * Dev Tools (developer mode only; always there in the DEV edition): set any
 * amount of bits and flip the testing switches without digging through
 * Settings. Changes go through the economy, so they are saved in the profile
 * and listed in its transaction log as "dev tools".
 */
import { developerMode, devBuild } from '../../engine/debug/devMode';
import { EconomyManager } from '../../engine/economy/economy';
import type { App } from '../app';
import { UI, type MenuItem } from '../ui/widgets';
import { MenuScene } from './menuScene';
import { TextInputScene } from './textInput';

const fmt = (n: number) => n.toLocaleString('en-US');

export function devToolsScene(app: App): MenuScene {
  return new MenuScene(app, {
    title: devBuild() ? 'DEV TOOLS (DEV EDITION)' : 'DEV TOOLS',
    items: () => devToolItems(app),
    width: 250,
  });
}

function devToolItems(app: App): MenuItem[] {
  if (!developerMode()) return [{ label: 'Developer mode is off', header: true }];
  const eco = app.svc.economy;
  const sm = app.svc.settings;
  const name = () => eco.currencyName.toUpperCase();
  const add = (n: number) => () => {
    eco.debugSet(eco.balance + n);
    app.menuSounds.select();
  };
  return [
    { label: 'BITS', header: true },
    {
      label: 'Balance',
      value: () => `${fmt(eco.balance)} ${name()}`,
      onLeft: add(-1000),
      onRight: add(1000),
      onConfirm: () => typeAmount(app),
      help: 'Left / Right: -/+ 1,000. Confirm: type an exact amount.',
    },
    {
      label: 'Set Exact Amount...',
      onConfirm: () => typeAmount(app),
      help: `Type any amount from 0 to ${fmt(EconomyManager.DEBUG_MAX)}.`,
    },
    { label: 'Give +10,000', onConfirm: add(10_000) },
    { label: 'Give +100,000', onConfirm: add(100_000) },
    { label: 'Give +1,000,000', onConfirm: add(1_000_000) },
    {
      label: 'Max Out',
      color: UI.accent,
      onConfirm: () => (eco.debugSet(EconomyManager.DEBUG_MAX), app.menuSounds.select()),
      help: `Sets the balance to ${fmt(EconomyManager.DEBUG_MAX)}.`,
    },
    {
      label: 'Reset to 0',
      color: UI.bad,
      onConfirm: () => (eco.debugSet(0), app.menuSounds.select()),
    },
    { label: 'TESTING', header: true },
    {
      label: 'Sandbox: Unlock All',
      value: () => (app.svc.settings.settings.debug.sandboxUnlockAll ? 'ON' : 'OFF'),
      onConfirm: () => sm.set('debug', 'sandboxUnlockAll', !sm.settings.debug.sandboxUnlockAll),
      onLeft: () => sm.set('debug', 'sandboxUnlockAll', !sm.settings.debug.sandboxUnlockAll),
      onRight: () => sm.set('debug', 'sandboxUnlockAll', !sm.settings.debug.sandboxUnlockAll),
      help: 'Use every fighter and palette without buying them (or buy them for real with your bits).',
    },
    {
      label: 'F7 anywhere: +1,000 bits',
      header: true,
    },
  ];
}

function typeAmount(app: App): void {
  const eco = app.svc.economy;
  app.push(
    new TextInputScene(app, {
      title: `SET ${eco.currencyName.toUpperCase()}`,
      initial: String(eco.balance),
      maxLength: 11,
      allow: /[0-9,]/,
      help: `0 to ${fmt(EconomyManager.DEBUG_MAX)}`,
      validate: (v) => {
        const n = Number(v.replace(/,/g, ''));
        return v.trim() === '' || !Number.isFinite(n) ? 'Numbers only' : n > EconomyManager.DEBUG_MAX ? `At most ${fmt(EconomyManager.DEBUG_MAX)}` : null;
      },
      onDone: (v) => eco.debugSet(Number(v.replace(/,/g, ''))),
    }),
  );
}
