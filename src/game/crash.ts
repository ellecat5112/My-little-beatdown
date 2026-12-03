/**
 * Crash handling for the game shell. A scene that throws while updating or
 * drawing no longer freezes the game: the error is written to the logs
 * folder (logs/crash-<time>.json), the profile is saved, and the player is
 * sent back to the main menu with a toast. If errors keep coming (the menu
 * itself is broken), the loop stops and a readable error screen is shown.
 */
import type { HostInfo, MlbHostApi } from '../../shared/host-api';

export interface CrashReport {
  at: string;
  where: string;
  scene: string;
  message: string;
  stack: string;
  appVersion: string;
  engineVersion: string;
  platform: string;
  kind: string;
}

export function crashReport(err: unknown, where: string, scene: string, info: HostInfo, engineVersion: string): CrashReport {
  const e = err instanceof Error ? err : new Error(String(err));
  return {
    at: new Date().toISOString(),
    where,
    scene,
    message: e.message.slice(0, 500),
    stack: (e.stack ?? '').slice(0, 4000),
    appVersion: info.appVersion,
    engineVersion,
    platform: info.platform,
    kind: info.kind,
  };
}

/** Write a report to the user's logs folder; returns its relative path (never throws). */
export async function saveCrashReport(host: MlbHostApi, report: CrashReport): Promise<string | null> {
  const rel = `logs/crash-${report.at.replace(/[:.]/g, '-')}.json`;
  try {
    await host.writeUserJson(rel, report);
    return rel;
  } catch (e) {
    console.error('[crash] could not save the report', e);
    return null;
  }
}

/** Counts errors in a sliding window to tell a one-off from a crash loop. */
export class CrashCounter {
  private times: number[] = [];
  constructor(
    private readonly limit = 4,
    private readonly windowMs = 5000,
  ) {}
  /** Record one error at `now`; true when the limit is reached. */
  hit(now: number): boolean {
    this.times = this.times.filter((t) => now - t < this.windowMs);
    this.times.push(now);
    return this.times.length >= this.limit;
  }
}

/** Last-resort screen drawn straight onto the canvas. */
export function drawFatal(canvas: HTMLCanvasElement, report: CrashReport, savedAs: string | null): void {
  const g = canvas.getContext('2d');
  if (!g) return;
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#07060b';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.font = '16px monospace';
  const lines = [
    'My Little Beatdown hit an error it could not recover from.',
    '',
    report.message,
    `(${report.where} in ${report.scene})`,
    '',
    savedAs ? `A crash report was saved to your user data folder: ${savedAs}` : 'The crash report could not be saved.',
    'Your profile and bits were saved. Restart the game to keep playing.',
  ];
  lines.forEach((l, i) => {
    g.fillStyle = i === 0 ? '#ff6a6a' : '#ece8ff';
    g.fillText(l, 24, 40 + i * 22);
  });
}
