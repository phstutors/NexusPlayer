export interface SegmentSample {
  readonly id: string;
  readonly levelIndex: number;
  readonly bitrateBps: number;
  readonly bytesDownloaded: number;
  readonly totalBytes: number;
  readonly durationSec: number;
  readonly ttfbMs: number;
  readonly downloadTimeMs: number;
  readonly timestamp: number;
  readonly aborted: boolean;
}

export interface NetworkPrediction {
  readonly predictedBps: number;
  readonly conservativeBps: number;
  readonly ewmaBps: number;
  readonly trendSlopeBps: number;
  readonly estimatedRttMs: number;
  readonly jitterMs: number;
  readonly volatilityIndex: number;
  readonly networkStability: number;
  readonly degradationAlert: boolean;
}

export interface HardwareProfile {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly droppedFrameRatio: number;
  readonly deviceMemoryGb: number;
  readonly hardwareConcurrency: number;
  readonly isResourceConstrained: boolean;
}

export interface StartupMetrics {
  clickPlayTimestamp: number | null;
  manifestRequestTimestamp: number | null;
  firstSegmentRequestTimestamp: number | null;
  firstSegmentLoadedTimestamp: number | null;
  firstFrameRenderedTimestamp: number | null;
  stablePlaybackTimestamp: number | null;
}
