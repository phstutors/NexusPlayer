import { QualityLevel } from '../types/abr.js';
import { StartupMetrics } from '../types/telemetry.js';

export interface StartupReport {
  timeToManifestRequestMs: number | null;
  timeToFirstSegmentRequestMs: number | null;
  timeToFirstSegmentLoadedMs: number | null;
  timeToFirstFrameMs: number | null;
  timeToStablePlaybackMs: number | null;
}

export class NexusInstantStart {
  private metrics: StartupMetrics = {
    clickPlayTimestamp: null,
    manifestRequestTimestamp: null,
    firstSegmentRequestTimestamp: null,
    firstSegmentLoadedTimestamp: null,
    firstFrameRenderedTimestamp: null,
    stablePlaybackTimestamp: null,
  };

  public prewarmOrigin(streamUrl: string): void {
    if (typeof document === 'undefined') return;
    try {
      const origin = new URL(streamUrl, window.location.href).origin;
      const existing = document.querySelector(`link[rel="preconnect"][href="${origin}"]`);
      if (!existing) {
        const link = document.createElement('link');
        link.rel = 'preconnect';
        link.href = origin;
        link.crossOrigin = 'anonymous';
        document.head.appendChild(link);
      }
    } catch {
      // ignore invalid URL
    }
  }

  public selectInitialLevel(levels: readonly QualityLevel[], estimatedBps: number): number {
    if (levels.length === 0) return 0;

    const maxInitialBitrate = Math.min(2_200_000, estimatedBps * 0.55);

    let chosenIndex = 0;
    for (let i = 0; i < levels.length; i++) {
      if (levels[i].supported && levels[i].bitrateBps <= maxInitialBitrate) {
        chosenIndex = i;
      }
    }
    return chosenIndex;
  }

  public markPlayClicked(now = performance.now()): void {
    this.metrics = {
      clickPlayTimestamp: now,
      manifestRequestTimestamp: null,
      firstSegmentRequestTimestamp: null,
      firstSegmentLoadedTimestamp: null,
      firstFrameRenderedTimestamp: null,
      stablePlaybackTimestamp: null,
    };
  }

  public markManifestRequested(now = performance.now()): void {
    if (this.metrics.manifestRequestTimestamp === null) {
      this.metrics.manifestRequestTimestamp = now;
    }
  }

  public markFirstSegmentRequested(now = performance.now()): void {
    if (this.metrics.firstSegmentRequestTimestamp === null) {
      this.metrics.firstSegmentRequestTimestamp = now;
    }
  }

  public markFirstSegmentLoaded(now = performance.now()): void {
    if (this.metrics.firstSegmentLoadedTimestamp === null) {
      this.metrics.firstSegmentLoadedTimestamp = now;
    }
  }

  public markFirstFrameRendered(now = performance.now()): void {
    if (this.metrics.firstFrameRenderedTimestamp === null) {
      this.metrics.firstFrameRenderedTimestamp = now;
    }
  }

  public markStablePlayback(now = performance.now()): void {
    if (this.metrics.stablePlaybackTimestamp === null) {
      this.metrics.stablePlaybackTimestamp = now;
    }
  }

  public getReport(): StartupReport {
    const base = this.metrics.clickPlayTimestamp;
    if (base === null) {
      return {
        timeToManifestRequestMs: null,
        timeToFirstSegmentRequestMs: null,
        timeToFirstSegmentLoadedMs: null,
        timeToFirstFrameMs: null,
        timeToStablePlaybackMs: null,
      };
    }

    const diff = (ts: number | null) => (ts !== null ? Math.max(0, Math.round(ts - base)) : null);

    return {
      timeToManifestRequestMs: diff(this.metrics.manifestRequestTimestamp),
      timeToFirstSegmentRequestMs: diff(this.metrics.firstSegmentRequestTimestamp),
      timeToFirstSegmentLoadedMs: diff(this.metrics.firstSegmentLoadedTimestamp),
      timeToFirstFrameMs: diff(this.metrics.firstFrameRenderedTimestamp),
      timeToStablePlaybackMs: diff(this.metrics.stablePlaybackTimestamp),
    };
  }
}
