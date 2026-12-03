import { QualityLevel } from '../types/abr.js';
import { HardwareProfile } from '../types/telemetry.js';

export class MediaCapabilityGuard {
  private lastTotalFrames = 0;
  private lastDroppedFrames = 0;

  public async evaluateLevels(levels: QualityLevel[]): Promise<QualityLevel[]> {
    if (typeof navigator === 'undefined' || !('mediaCapabilities' in navigator)) {
      return levels.map((lvl) => ({ ...lvl, supported: true, hardwareAccelerated: true }));
    }

    const evaluated = await Promise.all(
      levels.map(async (level) => {
        try {
          const result = await navigator.mediaCapabilities.decodingInfo({
            type: 'media-source',
            video: {
              contentType: `video/mp4; codecs="${level.codecs || 'avc1.4d401f'}"`,
              width: level.width || 1280,
              height: level.height || 720,
              bitrate: level.bitrateBps,
              framerate: level.frameRate || 30,
            },
          });

          return {
            ...level,
            supported: result.supported,
            hardwareAccelerated: result.powerEfficient && result.smooth,
          };
        } catch {
          return { ...level, supported: true, hardwareAccelerated: false };
        }
      })
    );

    if (!evaluated.some((l) => l.supported) && evaluated.length > 0) {
      evaluated[0].supported = true;
    }

    return evaluated;
  }

  public sampleHardwareProfile(videoElement?: HTMLVideoElement | null): HardwareProfile {
    let viewportWidth = 1920;
    let viewportHeight = 1080;
    let droppedFrameRatio = 0;

    if (videoElement && typeof window !== 'undefined') {
      const dpr = window.devicePixelRatio || 1;
      viewportWidth = Math.round((videoElement.clientWidth || 1280) * dpr);
      viewportHeight = Math.round((videoElement.clientHeight || 720) * dpr);

      if (typeof videoElement.getVideoPlaybackQuality === 'function') {
        const quality = videoElement.getVideoPlaybackQuality();
        const deltaTotal = quality.totalVideoFrames - this.lastTotalFrames;
        const deltaDropped = quality.droppedVideoFrames - this.lastDroppedFrames;

        if (deltaTotal > 15) {
          droppedFrameRatio = Math.max(0, Math.min(1, deltaDropped / deltaTotal));
          this.lastTotalFrames = quality.totalVideoFrames;
          this.lastDroppedFrames = quality.droppedVideoFrames;
        }
      }
    }

    const nav =
      typeof navigator !== 'undefined'
        ? (navigator as unknown as {
            deviceMemory?: number;
            hardwareConcurrency?: number;
          })
        : {};

    const deviceMemoryGb = nav.deviceMemory ?? 4;
    const hardwareConcurrency = nav.hardwareConcurrency ?? 4;
    const isResourceConstrained = droppedFrameRatio > 0.06 || deviceMemoryGb <= 2;

    return {
      viewportWidth,
      viewportHeight,
      droppedFrameRatio,
      deviceMemoryGb,
      hardwareConcurrency,
      isResourceConstrained,
    };
  }
}
