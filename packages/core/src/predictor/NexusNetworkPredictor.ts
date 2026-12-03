import { NetworkPrediction, SegmentSample } from '../types/telemetry.js';

export interface PredictorOptions {
  alpha?: number;
  beta?: number;
  windowSize?: number;
}

export class NexusNetworkPredictor {
  private readonly alpha: number;
  private readonly beta: number;
  private readonly windowSize: number;

  private samples: SegmentSample[] = [];
  private levelBps: number | null = null;
  private trendBps: number = 0;
  private ewmaRttMs: number | null = null;
  private ewmaJitterMs: number = 0;

  constructor(options: PredictorOptions = {}) {
    this.alpha = options.alpha ?? 0.35;
    this.beta = options.beta ?? 0.20;
    this.windowSize = options.windowSize ?? 12;
  }

  public recordSample(sample: SegmentSample): NetworkPrediction {
    const effectiveDownloadMs = Math.max(1, sample.downloadTimeMs - sample.ttfbMs);
    const instantThroughputBps = (sample.bytesDownloaded * 8 * 1000) / effectiveDownloadMs;

    this.samples.push(sample);
    if (this.samples.length > this.windowSize) {
      this.samples.shift();
    }

    if (this.ewmaRttMs === null) {
      this.ewmaRttMs = sample.ttfbMs;
    } else {
      const rttDiff = Math.abs(sample.ttfbMs - this.ewmaRttMs);
      this.ewmaJitterMs = this.ewmaJitterMs + (rttDiff - this.ewmaJitterMs) / 4;
      this.ewmaRttMs = 0.25 * sample.ttfbMs + 0.75 * this.ewmaRttMs;
    }

    if (this.levelBps === null) {
      this.levelBps = instantThroughputBps;
      this.trendBps = 0;
    } else {
      const prevLevel = this.levelBps;
      const adaptiveAlpha =
        instantThroughputBps < prevLevel * 0.6 ? Math.min(0.75, this.alpha * 1.8) : this.alpha;

      this.levelBps =
        adaptiveAlpha * instantThroughputBps + (1 - adaptiveAlpha) * (prevLevel + this.trendBps);
      this.trendBps = this.beta * (this.levelBps - prevLevel) + (1 - this.beta) * this.trendBps;
    }

    return this.predict();
  }

  public estimateInFlight(bytesSoFar: number, elapsedMs: number, ttfbMs: number): NetworkPrediction {
    const base = this.predict();
    const activeMs = Math.max(1, elapsedMs - ttfbMs);
    if (activeMs < 150 || bytesSoFar <= 0) {
      return base;
    }

    const inFlightBps = (bytesSoFar * 8 * 1000) / activeMs;
    if (inFlightBps < base.conservativeBps * 0.75) {
      const blendedConservative = 0.6 * inFlightBps + 0.4 * base.conservativeBps;
      return {
        ...base,
        predictedBps: Math.min(base.predictedBps, inFlightBps),
        conservativeBps: blendedConservative,
        degradationAlert: true,
      };
    }

    return base;
  }

  public predict(): NetworkPrediction {
    if (this.levelBps === null || this.samples.length === 0) {
      const browserHintBps = this.getNavigatorDownlinkHint();
      return {
        predictedBps: browserHintBps,
        conservativeBps: browserHintBps * 0.75,
        ewmaBps: browserHintBps,
        trendSlopeBps: 0,
        estimatedRttMs: 60,
        jitterMs: 10,
        volatilityIndex: 0.2,
        networkStability: 0.7,
        degradationAlert: false,
      };
    }

    const throughputs = this.samples.map((s) => {
      const ms = Math.max(1, s.downloadTimeMs - s.ttfbMs);
      return (s.bytesDownloaded * 8 * 1000) / ms;
    });

    const mean = throughputs.reduce((acc, v) => acc + v, 0) / throughputs.length;
    const variance = throughputs.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / throughputs.length;
    const stdDev = Math.sqrt(variance);
    const cv = mean > 0 ? stdDev / mean : 1;

    const dampedTrend = this.trendBps * 0.7;
    const rawPredicted = Math.max(100_000, this.levelBps + dampedTrend);

    const safetyFactorK = Math.min(1.5, 0.45 + cv);
    const conservativeBps = Math.max(80_000, rawPredicted - safetyFactorK * stdDev);

    const normalizedJitter = Math.min(1, this.ewmaJitterMs / 250);
    const networkStability = Math.max(0, Math.min(1, 1 / (1 + 1.4 * cv + 0.8 * normalizedJitter)));

    const degradationAlert =
      (this.trendBps < -mean * 0.15 && this.samples.length >= 3) ||
      this.ewmaJitterMs > 180 ||
      conservativeBps < mean * 0.55;

    return {
      predictedBps: rawPredicted,
      conservativeBps,
      ewmaBps: this.levelBps,
      trendSlopeBps: this.trendBps,
      estimatedRttMs: this.ewmaRttMs ?? 50,
      jitterMs: this.ewmaJitterMs,
      volatilityIndex: cv,
      networkStability,
      degradationAlert,
    };
  }

  public reset(): void {
    this.samples = [];
    this.levelBps = null;
    this.trendBps = 0;
    this.ewmaRttMs = null;
    this.ewmaJitterMs = 0;
  }

  private getNavigatorDownlinkHint(): number {
    if (typeof navigator !== 'undefined' && 'connection' in navigator) {
      const conn = (navigator as unknown as { connection?: { downlink?: number } }).connection;
      if (conn && typeof conn.downlink === 'number' && conn.downlink > 0) {
        return conn.downlink * 1_000_000;
      }
    }
    return 2_500_000;
  }
}
