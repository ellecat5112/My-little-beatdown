/**
 * Hardware / frame-time auto-detect: runs a short offscreen render benchmark
 * representative of a busy match frame and combines it with coarse hardware
 * hints to recommend a performance preset. Purely advisory.
 */
import type { HostInfo } from '../../../shared/host-api';
import type { SettingsPresetsJson } from '../data/schema';

export interface DetectResult {
  presetId: string;
  avgFrameMs: number;
  reasons: string[];
}

function gpuString(): string | null {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl') as WebGLRenderingContext | null;
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  } catch {
    return null;
  }
}

async function onBattery(): Promise<boolean> {
  try {
    const nav = navigator as Navigator & { getBattery?: () => Promise<{ charging: boolean }> };
    if (!nav.getBattery) return false;
    const b = await nav.getBattery();
    return !b.charging;
  } catch {
    return false;
  }
}

/** Render ~a heavy match frame N times at 4x scale and time it. */
function benchmark(frames = 30): number {
  const W = 384;
  const H = 216;
  const virt = document.createElement('canvas');
  virt.width = W;
  virt.height = H;
  const vg = virt.getContext('2d')!;
  const out = document.createElement('canvas');
  out.width = W * 4;
  out.height = H * 4;
  const og = out.getContext('2d')!;
  og.imageSmoothingEnabled = false;
  const sprite = document.createElement('canvas');
  sprite.width = 32;
  sprite.height = 32;
  const sg = sprite.getContext('2d')!;
  for (let i = 0; i < 64; i++) {
    sg.fillStyle = `hsl(${i * 37},70%,50%)`;
    sg.fillRect((i * 7) % 32, (i * 13) % 32, 4, 4);
  }
  let total = 0;
  for (let f = 0; f < frames; f++) {
    const t0 = performance.now();
    const grad = vg.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#123');
    grad.addColorStop(1, '#456');
    vg.fillStyle = grad;
    vg.fillRect(0, 0, W, H);
    for (let i = 0; i < 40; i++) vg.drawImage(sprite, (i * 29 + f) % W, (i * 17) % H);
    for (let i = 0; i < 300; i++) {
      vg.globalAlpha = 0.6;
      vg.fillStyle = i % 2 ? '#ffcc33' : '#ff5522';
      vg.fillRect((i * 53 + f * 3) % W, (i * 31 + f) % H, 2, 2);
    }
    vg.globalAlpha = 1;
    og.drawImage(virt, 0, 0, W * 4, H * 4);
    og.getImageData(0, 0, 1, 1); // force a GPU->CPU sync so timing is honest
    total += performance.now() - t0;
  }
  return total / frames;
}

export async function autoDetectPreset(presets: SettingsPresetsJson, info: HostInfo | null): Promise<DetectResult> {
  const reasons: string[] = [];
  const avg = benchmark();
  reasons.push(`Benchmark: ${avg.toFixed(2)} ms per heavy frame`);
  const t = presets.autoDetect;
  let preset = avg <= t.ultraMaxMs ? 'ultra' : avg <= t.balancedMaxMs ? 'balanced' : avg <= t.laptopMaxMs ? 'laptop' : 'potato';

  const cores = info?.cpuCount ?? navigator.hardwareConcurrency ?? 4;
  const memMB = info?.totalMemMB ?? ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) * 1024;
  reasons.push(`${cores} CPU threads, ~${Math.round(memMB / 1024)} GB RAM`);
  const gpu = gpuString() ?? info?.gpu ?? null;
  if (gpu) reasons.push(`GPU: ${gpu}`);
  const integrated = !!gpu && /intel|uhd|iris|hd graphics|mali|adreno|apple m1|llvmpipe|swiftshader/i.test(gpu);
  const order = ['ultra', 'balanced', 'laptop', 'potato'];
  const atLeast = (p: string) => {
    if (order.indexOf(preset) < order.indexOf(p)) preset = p;
  };
  if (integrated && preset === 'ultra') {
    atLeast('balanced');
    reasons.push('Integrated GPU detected: capping at Balanced');
  }
  if (/llvmpipe|swiftshader/i.test(gpu ?? '')) {
    atLeast('potato');
    reasons.push('Software rendering detected: Potato recommended');
  }
  if (cores <= 2 || memMB < 4096) {
    atLeast('laptop');
    reasons.push('Low core count / memory: Laptop preset or lower');
  }
  if (await onBattery()) {
    atLeast('laptop');
    reasons.push('Running on battery: Battery Saver recommended');
  }
  return { presetId: preset, avgFrameMs: avg, reasons };
}
