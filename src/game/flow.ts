/**
 * Flow runner: renders the GameModeController's steps as scenes
 * (dialogue -> match -> results -> ...). Flow scenes replace one another on
 * top of whatever launched the mode (menu / character select).
 */
import type { FlowStep, MatchRequest } from '../engine/modes/gameModeController';
import type { App, Scene } from './app';
import { MatchScene } from './scenes/matchScene';
import { DialogueScene, ResultsScene } from './scenes/storyScenes';
import type { MenuItem } from './ui/widgets';

export interface FlowExits {
  /** Leave the mode entirely (back to the launching scene / menu). */
  home(): void;
  /** Go back to character select (versus / training / net test). */
  reselect?(): void;
}

export class FlowRunner {
  private current: Scene | null = null;

  constructor(private readonly app: App, private readonly exits: FlowExits) {}

  private show(s: Scene): void {
    if (this.current && this.app.top === this.current) this.app.replace(s);
    else this.app.push(s);
    this.current = s;
  }

  /** Remove the flow's scene from the stack. */
  close(): void {
    const cur = this.current;
    if (cur && this.app.contains(cur)) {
      this.app.popTo((s) => s === cur);
      this.app.pop();
    }
    this.current = null;
  }

  run(step: FlowStep | null): void {
    const modes = this.app.modes;
    if (!step || step.kind === 'done') {
      if (step?.kind === 'done' && step.message) this.app.toast({ kind: 'info', title: step.message });
      this.close();
      modes.end();
      this.exits.home();
      return;
    }
    switch (step.kind) {
      case 'dialogue':
        this.show(new DialogueScene(this.app, step.title, step.beats, () => this.run(modes.next())));
        return;
      case 'match':
        this.startMatch(step.request);
        return;
      case 'results':
        this.showResults(step, null);
        return;
    }
  }

  private startMatch(req: MatchRequest): void {
    const modes = this.app.modes;
    let scene: MatchScene;
    try {
      scene = new MatchScene(this.app, req, {
        onFinished: (driver, stats, replayName) => {
          const outcome = stats.outcomeFor(driver.world, 0);
          const res = modes.reportMatch(outcome, 0);
          if (res.kind === 'results') this.showResults(res, replayName);
          else this.run(res);
        },
        onQuit: () => {
          this.close();
          modes.end();
          this.exits.home();
        },
        onRestart: req.mode === 'arcade' || req.mode === 'story' ? undefined : () => this.run(modes.retry()),
        onReselect: this.exits.reselect && (req.mode === 'versus' || req.mode === 'training' || req.mode === 'netTest') ? () => this.reselect() : undefined,
      });
    } catch (err) {
      this.app.toast({ kind: 'error', title: 'Could not start match', detail: (err as Error).message.slice(0, 50) });
      console.error(err);
      return;
    }
    this.show(scene);
  }

  private reselect(): void {
    this.close();
    this.app.modes.end();
    this.exits.reselect?.();
  }

  private showResults(step: Extract<FlowStep, { kind: 'results' }>, replayName: string | null): void {
    const modes = this.app.modes;
    const items: MenuItem[] = [];
    const mode = modes.mode;
    if (mode === 'arcade' || mode === 'story') {
      if (step.won) items.push({ label: 'Continue', onConfirm: () => this.run(modes.next()) });
      else items.push({ label: 'Retry', onConfirm: () => this.run(modes.retry()) });
    } else {
      items.push({ label: 'Rematch', onConfirm: () => this.run(modes.retry()) });
      if (this.exits.reselect) items.push({ label: 'Character Select', onConfirm: () => this.reselect() });
    }
    items.push({
      label: 'Main Menu',
      onConfirm: () => {
        this.close();
        modes.end();
        this.app.reset(this.app.makeMainMenu());
      },
    });
    this.show(new ResultsScene(this.app, { ...step, replayName, items }));
  }
}
