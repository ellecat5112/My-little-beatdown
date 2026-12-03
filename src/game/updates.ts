/**
 * The game's side of the desktop self-updater (electron/updater.ts): keeps
 * the latest status for the menus, toasts when a new version is found or
 * ready, and downloads it automatically when "Automatic Updates" is on.
 * In the browser build there is no updater and everything here is inert.
 */
import type { Toast } from '../engine/economy/economy';
import type { UpdateApi, UpdateStatus } from '../../shared/host-api';

export class UpdateClient {
  status: UpdateStatus | null = null;
  private auto = false;

  constructor(
    private readonly api: UpdateApi | undefined,
    private readonly toast: (t: Toast) => void,
  ) {}

  get supported(): boolean {
    return !!this.api && !!this.status && this.status.state !== 'unsupported';
  }

  /** Subscribe and, with `autoCheck`, look for (and fetch) a new version in the background. */
  async init(autoCheck: boolean): Promise<void> {
    if (!this.api) return;
    this.status = await this.api.status();
    this.api.onStatus((s) => this.onStatus(s));
    if (autoCheck && this.status.state === 'idle') {
      this.auto = true;
      await this.api.check();
    }
  }

  private onStatus(s: UpdateStatus): void {
    const prev = this.status;
    this.status = s;
    if (prev?.state === s.state) return;
    if (s.state === 'available') {
      if (this.auto && s.inPlace) {
        void this.api!.download();
        this.toast({ kind: 'info', title: `Update ${s.version} found`, detail: 'Downloading in the background...' });
      } else {
        this.toast({ kind: 'info', title: `Update ${s.version} available`, detail: s.inPlace ? 'Settings > Data > Updates' : 'Get it from the download page' });
      }
    } else if (s.state === 'ready') {
      this.toast({ kind: 'unlock', title: `Update ${s.version} ready`, detail: 'Installs when you quit (or restart now in Settings)' });
    } else if (s.state === 'error' && !this.auto) {
      this.toast({ kind: 'error', title: 'Update failed', detail: (s.error ?? '').slice(0, 40) });
    }
    if (s.state !== 'checking' && s.state !== 'downloading' && s.state !== 'available') this.auto = false;
  }

  /** The one-button action: check -> download -> install (or open the page on macOS). */
  async act(): Promise<void> {
    const api = this.api;
    const s = this.status;
    if (!api || !s) return;
    this.auto = false;
    if (s.state === 'available') {
      if (s.inPlace) await api.download();
      else await api.openDownloadPage();
    } else if (s.state === 'ready') api.install();
    else if (s.state !== 'checking' && s.state !== 'downloading') this.status = await api.check();
  }

  /** Short status for a menu value. */
  label(): string {
    const s = this.status;
    if (!s || s.state === 'unsupported') return 'N/A';
    switch (s.state) {
      case 'idle':
        return 'CHECK NOW';
      case 'checking':
        return 'CHECKING...';
      case 'none':
        return 'UP TO DATE';
      case 'available':
        return s.inPlace ? `GET ${s.version}` : `${s.version} OUT`;
      case 'downloading':
        return `${s.percent ?? 0}%`;
      case 'ready':
        return 'RESTART NOW';
      case 'error':
        return 'RETRY';
    }
  }

  help(): string {
    const s = this.status;
    if (!s || s.state === 'unsupported') return 'This build has no update server (source or browser build).';
    const base = `Installed v${s.current}.`;
    switch (s.state) {
      case 'none':
        return `${base} You have the latest version.`;
      case 'available':
        return s.inPlace ? `${base} Version ${s.version} is out: press to download it.` : `${base} Version ${s.version} is out: press to open the download page.`;
      case 'downloading':
        return `${base} Downloading ${s.version}...`;
      case 'ready':
        return `${base} ${s.version} is downloaded: press to restart into it (or it installs when you quit).`;
      case 'error':
        return `${base} ${s.error ?? 'Update check failed.'}`;
      default:
        return `${base} Press to check the download server for a new version.`;
    }
  }

  /** Main menu badge. */
  badge(): string {
    const st = this.status?.state;
    return st === 'ready' ? 'UPDATE!' : st === 'available' ? 'NEW!' : '';
  }
}
