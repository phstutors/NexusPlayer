import { BufferAllocationPlan, NetworkRegime } from '../types/buffer.js';
import { HardwareProfile, NetworkPrediction } from '../types/telemetry.js';

export class NexusSmartBuffer {
  public computeAllocationPlan(params: {
    bufferAheadSec: number;
    prediction: NetworkPrediction;
    hardware: HardwareProfile;
    isPaused: boolean;
  }): BufferAllocationPlan {
    const { bufferAheadSec, prediction, hardware, isPaused } = params;

    const memoryCapSec = hardware.deviceMemoryGb <= 2 ? 24 : hardware.deviceMemoryGb <= 4 ? 45 : 75;

    const isFast = prediction.conservativeBps >= 5_000_000;
    const isVolatile = prediction.volatilityIndex > 0.35 || prediction.degradationAlert;

    let regime: NetworkRegime;
    if (isFast && !isVolatile) {
      regime = 'FAST_STABLE';
    } else if (isFast && isVolatile) {
      regime = 'FAST_VOLATILE';
    } else if (!isFast && !isVolatile) {
      regime = 'SLOW_STABLE';
    } else {
      regime = 'CRITICAL_POOR';
    }

    let minResumeBufferSec: number;
    let rawTargetSec: number;
    let backBufferRetentionSec: number;

    switch (regime) {
      case 'FAST_STABLE':
        minResumeBufferSec = 1.5;
        rawTargetSec = 18;
        backBufferRetentionSec = 15;
        break;
      case 'FAST_VOLATILE':
        minResumeBufferSec = 2.5;
        rawTargetSec = 36;
        backBufferRetentionSec = 20;
        break;
      case 'SLOW_STABLE':
        minResumeBufferSec = 3.0;
        rawTargetSec = 25;
        backBufferRetentionSec = 10;
        break;
      case 'CRITICAL_POOR':
        minResumeBufferSec = 4.0;
        rawTargetSec = 45;
        backBufferRetentionSec = 8;
        break;
    }

    const maxBufferSec = memoryCapSec;
    const targetBufferSec = Math.min(rawTargetSec, maxBufferSec);
    const effectiveTarget = isPaused ? Math.min(targetBufferSec, 12) : targetBufferSec;

    const shouldPauseLoading = bufferAheadSec >= effectiveTarget;
    const shouldPrefetch =
      !shouldPauseLoading &&
      (regime === 'FAST_VOLATILE' || regime === 'CRITICAL_POOR' || bufferAheadSec < minResumeBufferSec * 2);

    return {
      regime,
      minResumeBufferSec,
      targetBufferSec: effectiveTarget,
      maxBufferSec,
      backBufferRetentionSec,
      shouldPauseLoading,
      shouldPrefetch,
    };
  }

  public computeEvictionRange(
    currentTimeSec: number,
    bufferedRanges: Array<{ start: number; end: number }>,
    backRetentionSec: number
  ): { start: number; end: number } | null {
    if (bufferedRanges.length === 0) return null;

    const earliestStart = bufferedRanges[0].start;
    const safeRemoveEnd = currentTimeSec - backRetentionSec;

    if (safeRemoveEnd - earliestStart >= 5) {
      return { start: earliestStart, end: safeRemoveEnd };
    }
    return null;
  }
}
