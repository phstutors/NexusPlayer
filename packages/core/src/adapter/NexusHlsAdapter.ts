import Hls, { Events, HlsConfig } from 'hls.js';
import { NexusSmartBuffer } from '../buffer/NexusSmartBuffer.js';
import { NexusIntelligenceEngine } from '../engine/NexusIntelligenceEngine.js';
import { MediaCapabilityGuard } from '../hardware/MediaCapabilityGuard.js';
import { NexusNetworkPredictor } from '../predictor/NexusNetworkPredictor.js';
import { NexusInstantStart, StartupReport } from '../startup/NexusInstantStart.js';
import { EngineStateSnapshot, QualityLevel } from '../types/abr.js';

export interface NexusPlayerTelemetry {
  engineState: EngineStateSnapshot;
  startupReport: StartupReport;
  levels: readonly QualityLevel[];
  activeCodec: string;
  fps: number;
  lastSegmentLoadMs: number;
  playbackState: 'IDLE' | 'LOADING' | 'PLAYING' | 'PAUSED' | 'BUFFERING' | 'ERROR';
}

export class NexusHlsAdapter {
  private hls: Hls | null = null;
  private video: HTMLVideoElement | null = null;
  public readonly predictor = new NexusNetworkPredictor();
  public readonly engine = new NexusIntelligenceEngine();
  public readonly smartBuffer = new NexusSmartBuffer();
  public readonly instantStart = new NexusInstantStart();
  public readonly capabilityGuard = new MediaCapabilityGuard();

  private manualLevelIndex: number = -1; // -1 = AUTO (NIE)
  private lastSegmentLoadMs: number = 0;
  private playbackState: NexusPlayerTelemetry['playbackState'] = 'IDLE';
  private telemetryTimer: ReturnType<typeof setInterval> | null = null;
  private onTelemetry?: (telemetry: NexusPlayerTelemetry) => void;

  constructor(onTelemetry?: (telemetry: NexusPlayerTelemetry) => void) {
    this.onTelemetry = onTelemetry;
  }

  public async attach(videoElement: HTMLVideoElement, streamUrl: string): Promise<void> {
    this.destroy();
    this.video = videoElement;
    this.predictor.reset();
    this.engine.reset();
    this.manualLevelIndex = -1;
    this.playbackState = 'LOADING';

    this.instantStart.prewarmOrigin(streamUrl);
    this.instantStart.markPlayClicked();

    this.bindVideoEvents(videoElement);

    const isMp4 = streamUrl.toLowerCase().includes('.mp4');
    if (isMp4 || !Hls.isSupported()) {
      this.instantStart.markManifestRequested();
      videoElement.src = streamUrl;
      this.startTelemetryLoop();
      return;
    }

    const config: Partial<HlsConfig> = {
      enableWorker: true,
      lowLatencyMode: false,
      startLevel: 0,
      abrEwmaDefaultEstimate: 2_500_000,
      maxBufferLength: 30,
      maxMaxBufferLength: 60,
      backBufferLength: 15,
      fragLoadingMaxRetry: 4,
      manifestLoadingMaxRetry: 3,
    };

    const hls = new Hls(config);
    this.hls = hls;

    hls.on(Events.MANIFEST_LOADING, () => {
      this.instantStart.markManifestRequested();
    });

    hls.on(Events.MANIFEST_PARSED, async (_event, data) => {
      const rawLevels: QualityLevel[] = data.levels.map((lvl, idx) => ({
        index: idx,
        width: lvl.width || 640,
        height: lvl.height || 360,
        bitrateBps: lvl.bitrate || 500_000,
        codecs: lvl.videoCodec || 'avc1.4d401f',
        frameRate: lvl.frameRate || 30,
        hardwareAccelerated: true,
        supported: true,
      }));

      const evaluatedLevels = await this.capabilityGuard.evaluateLevels(rawLevels);
      this.engine.setLevels(evaluatedLevels);

      const initialPrediction = this.predictor.predict();
      const startLevel = this.instantStart.selectInitialLevel(
        evaluatedLevels,
        initialPrediction.conservativeBps
      );
      this.engine.setInitialLevelIndex(startLevel);
      hls.currentLevel = startLevel;
      hls.nextLevel = startLevel;
    });

    hls.on(Events.FRAG_LOADING, () => {
      this.instantStart.markFirstSegmentRequested();
    });

    hls.on(Events.FRAG_LOADED, (_event, data) => {
      this.instantStart.markFirstSegmentLoaded();
      const stats = data.frag.stats;
      const ttfbMs = Math.max(1, stats.loading.first - stats.loading.start);
      const downloadTimeMs = Math.max(ttfbMs + 1, stats.loading.end - stats.loading.start);
      const bytesDownloaded = stats.loaded || 1;
      this.lastSegmentLoadMs = Math.round(downloadTimeMs);

      const prediction = this.predictor.recordSample({
        id: `${data.frag.sn}`,
        levelIndex: data.frag.level,
        bitrateBps: this.engine.getLevels()[data.frag.level]?.bitrateBps ?? 1_000_000,
        bytesDownloaded,
        totalBytes: stats.total || bytesDownloaded,
        durationSec: data.frag.duration || 4,
        ttfbMs,
        downloadTimeMs,
        timestamp: performance.now(),
        aborted: false,
      });

      const bufferAheadSec = this.getBufferAheadSec();
      const hardware = this.capabilityGuard.sampleHardwareProfile(this.video);
      const bufferPlan = this.smartBuffer.computeAllocationPlan({
        bufferAheadSec,
        prediction,
        hardware,
        isPaused: this.video?.paused ?? false,
      });

      if (this.hls) {
        this.hls.config.maxBufferLength = bufferPlan.targetBufferSec;
        this.hls.config.maxMaxBufferLength = bufferPlan.maxBufferSec;
        this.hls.config.backBufferLength = bufferPlan.backBufferRetentionSec;
      }

      if (this.manualLevelIndex === -1) {
        const decision = this.engine.nexusQualityDecision({
          bufferAheadSec,
          targetBufferSec: bufferPlan.targetBufferSec,
          segmentDurationSec: data.frag.duration || 4,
          prediction,
          hardware,
        });

        if (this.hls && decision.selectedLevelIndex !== this.hls.nextLevel) {
          this.hls.nextLevel = decision.selectedLevelIndex;
        }
      }
    });

    hls.on(Events.ERROR, (_event, data) => {
      if (data.fatal) {
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          hls.startLoad();
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
        } else {
          this.playbackState = 'ERROR';
        }
      }
    });

    hls.loadSource(streamUrl);
    hls.attachMedia(videoElement);
    this.startTelemetryLoop();
  }

  public setManualQuality(levelIndex: number): void {
    this.manualLevelIndex = levelIndex;
    if (this.hls) {
      this.hls.nextLevel = levelIndex;
    }
  }

  public getManualQuality(): number {
    return this.manualLevelIndex;
  }

  public getBufferAheadSec(): number {
    if (!this.video) return 0;
    const { currentTime, buffered } = this.video;
    for (let i = 0; i < buffered.length; i++) {
      if (currentTime >= buffered.start(i) - 0.1 && currentTime <= buffered.end(i)) {
        return Math.max(0, buffered.end(i) - currentTime);
      }
    }
    return 0;
  }

  private bindVideoEvents(video: HTMLVideoElement): void {
    video.addEventListener('loadeddata', () => {
      this.instantStart.markFirstFrameRendered();
    });
    video.addEventListener('playing', () => {
      this.playbackState = 'PLAYING';
      this.instantStart.markFirstFrameRendered();
      if (this.getBufferAheadSec() >= 2.0) {
        this.instantStart.markStablePlayback();
      }
    });
    video.addEventListener('waiting', () => {
      this.playbackState = 'BUFFERING';
    });
    video.addEventListener('pause', () => {
      this.playbackState = 'PAUSED';
    });
  }

  private startTelemetryLoop(): void {
    if (this.telemetryTimer) clearInterval(this.telemetryTimer);
    this.telemetryTimer = setInterval(() => {
      if (!this.onTelemetry) return;
      const bufferAheadSec = this.getBufferAheadSec();
      const prediction = this.predictor.predict();
      const hardware = this.capabilityGuard.sampleHardwareProfile(this.video);
      const bufferPlan = this.smartBuffer.computeAllocationPlan({
        bufferAheadSec,
        prediction,
        hardware,
        isPaused: this.video?.paused ?? false,
      });

      if (this.playbackState === 'PLAYING' && bufferAheadSec >= 2.0) {
        this.instantStart.markStablePlayback();
      }

      const levels = this.engine.getLevels();
      const currentIdx =
        this.manualLevelIndex >= 0
          ? this.manualLevelIndex
          : (this.hls?.currentLevel ?? this.engine.getCurrentLevelIndex());
      const activeLevel = levels[Math.max(0, currentIdx)];

      this.onTelemetry({
        engineState: this.engine.getSnapshot(
          bufferAheadSec,
          bufferPlan.targetBufferSec,
          bufferPlan.maxBufferSec,
          this.video?.playbackRate ?? 1,
          this.playbackState === 'BUFFERING',
          prediction,
          hardware
        ),
        startupReport: this.instantStart.getReport(),
        levels,
        activeCodec: activeLevel?.codecs || 'H.264 / Native',
        fps: activeLevel?.frameRate || 30,
        lastSegmentLoadMs: this.lastSegmentLoadMs,
        playbackState: this.playbackState,
      });
    }, 250);
  }

  public destroy(): void {
    if (this.telemetryTimer) {
      clearInterval(this.telemetryTimer);
      this.telemetryTimer = null;
    }
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
  }
}
