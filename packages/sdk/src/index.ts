import {
  NexusHlsAdapter,
  NexusPlayerTelemetry,
  QualityLevel,
} from '@nexus/core';

export type NexusPresetStrategy = 'instant-start' | 'balanced' | 'data-saver';

export interface NexusSdkOptions {
  src: string;
  apiKey?: string;
  apiEndpoint?: string;
  autoplay?: boolean;
  muted?: boolean;
  controls?: boolean;
  strategy?: NexusPresetStrategy;
  showPerformanceMonitor?: boolean;
  onReady?: (levels: readonly QualityLevel[]) => void;
  onQualityChange?: (level: QualityLevel) => void;
  onTelemetry?: (telemetry: NexusPlayerTelemetry) => void;
  onError?: (error: Error) => void;
}

export class NexusSdkInstance {
  private readonly adapter: NexusHlsAdapter;
  private readonly video: HTMLVideoElement;
  private readonly options: NexusSdkOptions;
  private lastLevelIndex = -1;
  private monitorEl: HTMLElement | null = null;

  constructor(video: HTMLVideoElement, options: NexusSdkOptions, container?: HTMLElement) {
    this.video = video;
    this.options = options;

    this.adapter = new NexusHlsAdapter((telemetry) => {
      this.options.onTelemetry?.(telemetry);

      const currentIdx = telemetry.engineState.currentLevelIndex;
      if (currentIdx !== this.lastLevelIndex && telemetry.levels[currentIdx]) {
        this.lastLevelIndex = currentIdx;
        this.options.onQualityChange?.(telemetry.levels[currentIdx]);
      }

      if (this.monitorEl) {
        this.renderMonitorHud(telemetry);
      }
    });

    if (options.showPerformanceMonitor && container) {
      this.mountMonitorOverlay(container);
    }

    this.init();
  }

  private async init(): Promise<void> {
    try {
      if (this.options.apiEndpoint && this.options.apiKey) {
        await fetch(`${this.options.apiEndpoint.replace(/\/$/, '')}/v1/sessions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': this.options.apiKey,
          },
          body: JSON.stringify({
            streamUrl: this.options.src,
            strategy: this.options.strategy ?? 'balanced',
          }),
        }).catch(() => null);
      }

      await this.adapter.attach(this.video, this.options.src);

      if (this.options.autoplay) {
        this.video.muted = this.options.muted ?? true;
        await this.video.play().catch(() => {});
      }
    } catch (err) {
      this.options.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  }

  public play(): Promise<void> {
    return this.video.play();
  }

  public pause(): void {
    this.video.pause();
  }

  public setQuality(levelIndex: number | 'auto'): void {
    this.adapter.setManualQuality(levelIndex === 'auto' ? -1 : levelIndex);
  }

  public getLevels(): readonly QualityLevel[] {
    return this.adapter.engine.getLevels();
  }

  public getBufferAhead(): number {
    return this.adapter.getBufferAheadSec();
  }

  public destroy(): void {
    this.adapter.destroy();
    if (this.monitorEl) {
      this.monitorEl.remove();
      this.monitorEl = null;
    }
  }

  private mountMonitorOverlay(container: HTMLElement): void {
    container.style.position = container.style.position || 'relative';
    const overlay = document.createElement('div');
    overlay.style.cssText =
      'position:absolute;top:12px;right:12px;background:rgba(9,13,22,0.88);color:#f1f5f9;' +
      'border:1px solid #1e293b;border-radius:10px;padding:10px 12px;font:12px/1.45 system-ui,sans-serif;' +
      'z-index:9999;pointer-events:none;min-width:220px;backdrop-filter:blur(6px);';
    container.appendChild(overlay);
    this.monitorEl = overlay;
  }

  private renderMonitorHud(t: NexusPlayerTelemetry): void {
    if (!this.monitorEl) return;
    const lvl = t.levels[t.engineState.currentLevelIndex];
    this.monitorEl.innerHTML = `
      <div style="color:#38bdf8;font-weight:700;margin-bottom:4px;">NEXUS NIE MONITOR</div>
      <div>Estado: <b>${t.playbackState}</b></div>
      <div>Banda Prevista: <b>${(t.engineState.prediction.conservativeBps / 1e6).toFixed(2)} Mbps</b></div>
      <div>Buffer: <b>${t.engineState.bufferAheadSec.toFixed(1)}s / ${t.engineState.targetBufferSec}s</b></div>
      <div>Resolução: <b>${lvl ? lvl.height + 'p' : '--'}</b></div>
      <div>Risco Stall: <b>${Math.round((t.engineState.lastDecision?.riskScore ?? 0) * 100)}%</b></div>
      <div>TTFF: <b>${t.startupReport.timeToFirstFrameMs ?? '--'} ms</b></div>
    `;
  }
}

export class NexusSDK {
  /**
   * Cria um player completo dentro de um seletor CSS ou elemento HTML.
   */
  public static createPlayer(target: string | HTMLElement, options: NexusSdkOptions): NexusSdkInstance {
    const container =
      typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target;
    if (!container) {
      throw new Error(`[NEXUS SDK] Container não encontrado: ${String(target)}`);
    }

    container.innerHTML = '';
    const video = document.createElement('video');
    video.controls = options.controls ?? true;
    video.playsInline = true;
    video.style.width = '100%';
    video.style.height = '100%';
    video.style.display = 'block';
    video.style.backgroundColor = '#000';
    container.appendChild(video);

    return new NexusSdkInstance(video, options, container);
  }

  /**
   * Acopla a engine NEXUS a uma tag <video> já existente na página.
   */
  public static attachToVideo(video: HTMLVideoElement, options: NexusSdkOptions): NexusSdkInstance {
    return new NexusSdkInstance(video, options, video.parentElement ?? undefined);
  }
}
