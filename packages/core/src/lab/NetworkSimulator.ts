export interface NetworkTraceStep {
  readonly timeSec: number;
  readonly bandwidthBps: number;
  readonly latencyMs: number;
}

export interface NetworkProfile {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly steps: readonly NetworkTraceStep[];
}

export const PRESET_NETWORK_PROFILES: readonly NetworkProfile[] = [
  {
    id: 'fiber-stable',
    name: 'Fibra Óptica Estável (50 Mbps)',
    description: 'Conexão residencial de alta velocidade e baixa latência.',
    steps: [
      { timeSec: 0, bandwidthBps: 50_000_000, latencyMs: 18 },
      { timeSec: 60, bandwidthBps: 48_000_000, latencyMs: 20 },
    ],
  },
  {
    id: '4g-oscillating',
    name: '4G Móvel Oscilante (1.2 - 12 Mbps)',
    description: 'Variações bruscas de sinal e jitter elevado típico de deslocamento urbano.',
    steps: [
      { timeSec: 0, bandwidthBps: 8_500_000, latencyMs: 55 },
      { timeSec: 12, bandwidthBps: 1_400_000, latencyMs: 190 },
      { timeSec: 24, bandwidthBps: 11_000_000, latencyMs: 45 },
      { timeSec: 36, bandwidthBps: 1_100_000, latencyMs: 240 },
      { timeSec: 48, bandwidthBps: 6_500_000, latencyMs: 70 },
    ],
  },
  {
    id: 'tunnel-drop',
    name: 'Queda Severa / Túnel (8 Mbps -> 450 kbps)',
    description: 'Testa a capacidade preditiva e proteção contra stall em quedas abruptas.',
    steps: [
      { timeSec: 0, bandwidthBps: 8_000_000, latencyMs: 40 },
      { timeSec: 16, bandwidthBps: 2_500_000, latencyMs: 120 },
      { timeSec: 24, bandwidthBps: 450_000, latencyMs: 380 },
      { timeSec: 40, bandwidthBps: 4_200_000, latencyMs: 85 },
    ],
  },
  {
    id: 'slow-3g',
    name: 'Conexão Lenta Limitada (900 kbps)',
    description: 'Banda estreita constante com alta latência.',
    steps: [
      { timeSec: 0, bandwidthBps: 900_000, latencyMs: 160 },
      { timeSec: 60, bandwidthBps: 850_000, latencyMs: 175 },
    ],
  },
];

export class NetworkSimulator {
  private readonly profile: NetworkProfile;

  constructor(profile: NetworkProfile) {
    this.profile = profile;
  }

  public getConditionAt(elapsedPlaybackSec: number): { bandwidthBps: number; latencyMs: number } {
    let activeStep = this.profile.steps[0];
    for (const step of this.profile.steps) {
      if (elapsedPlaybackSec >= step.timeSec) {
        activeStep = step;
      } else {
        break;
      }
    }
    return {
      bandwidthBps: activeStep.bandwidthBps,
      latencyMs: activeStep.latencyMs,
    };
  }
}
