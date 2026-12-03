import { NexusSmartBuffer } from '../buffer/NexusSmartBuffer.js';
import { NexusIntelligenceEngine } from '../engine/NexusIntelligenceEngine.js';
import { NexusNetworkPredictor } from '../predictor/NexusNetworkPredictor.js';
import { NexusInstantStart } from '../startup/NexusInstantStart.js';
import { QualityLevel } from '../types/abr.js';
import { HardwareProfile } from '../types/telemetry.js';
import { NetworkProfile, NetworkSimulator } from './NetworkSimulator.js';
import {
  BufferBasedAbr,
  HybridReferenceAbr,
  ReferenceAbrAlgorithm,
  ThroughputBasedAbr,
} from './ReferenceAlgorithms.js';

export interface BenchmarkMetrics {
  readonly algorithmName: string;
  readonly profileName: string;
  readonly timeToFirstFrameMs: number;
  readonly totalStallDurationSec: number;
  readonly rebufferingRatioPercent: number;
  readonly interruptionCount: number;
  readonly averageBitrateKbps: number;
  readonly qualitySwitches: number;
  readonly totalBandwidthConsumedMb: number;
}

export const STANDARD_TEST_LADDER: readonly QualityLevel[] = [
  { index: 0, width: 426, height: 240, bitrateBps: 450_000, codecs: 'avc1.4d4015', frameRate: 30, hardwareAccelerated: true, supported: true },
  { index: 1, width: 640, height: 360, bitrateBps: 900_000, codecs: 'avc1.4d401e', frameRate: 30, hardwareAccelerated: true, supported: true },
  { index: 2, width: 854, height: 480, bitrateBps: 1_800_000, codecs: 'avc1.4d401f', frameRate: 30, hardwareAccelerated: true, supported: true },
  { index: 3, width: 1280, height: 720, bitrateBps: 3_500_000, codecs: 'avc1.4d401f', frameRate: 30, hardwareAccelerated: true, supported: true },
  { index: 4, width: 1920, height: 1080, bitrateBps: 6_800_000, codecs: 'avc1.640028', frameRate: 30, hardwareAccelerated: true, supported: true },
];

export class BenchmarkRunner {
  public runAllComparisons(
    profile: NetworkProfile,
    durationSec = 60,
    segmentDurationSec = 4
  ): BenchmarkMetrics[] {
    const nexusResult = this.simulateNexus(profile, durationSec, segmentDurationSec);
    const references: ReferenceAbrAlgorithm[] = [
      new ThroughputBasedAbr(),
      new BufferBasedAbr(),
      new HybridReferenceAbr(),
    ];

    const refResults = references.map((alg) =>
      this.simulateReference(alg, profile, durationSec, segmentDurationSec)
    );

    return [nexusResult, ...refResults];
  }

  public simulateNexus(
    profile: NetworkProfile,
    totalMediaDurationSec: number,
    segmentDurationSec: number
  ): BenchmarkMetrics {
    const simulator = new NetworkSimulator(profile);
    const predictor = new NexusNetworkPredictor();
    const engine = new NexusIntelligenceEngine();
    const smartBuffer = new NexusSmartBuffer();
    const instantStart = new NexusInstantStart();

    const levels = [...STANDARD_TEST_LADDER];
    engine.setLevels(levels);

    const hardware: HardwareProfile = {
      viewportWidth: 1920,
      viewportHeight: 1080,
      droppedFrameRatio: 0,
      deviceMemoryGb: 8,
      hardwareConcurrency: 8,
      isResourceConstrained: false,
    };

    let currentLevel = instantStart.selectInitialLevel(levels, predictor.predict().conservativeBps);
    engine.setInitialLevelIndex(currentLevel);

    let wallClockSec = 0;
    let mediaLoadedSec = 0;
    let bufferAheadSec = 0;
    let totalStallSec = 0;
    let interruptionCount = 0;
    let switches = 0;
    let totalBytes = 0;
    let weightedBitrateSum = 0;
    let ttffMs = 0;
    let segIdx = 0;

    while (mediaLoadedSec < totalMediaDurationSec) {
      const net = simulator.getConditionAt(wallClockSec);
      const level = levels[currentLevel];
      const segBytes = (level.bitrateBps * segmentDurationSec) / 8;
      const ttfbMs = net.latencyMs;
      const transferSec = (segBytes * 8) / net.bandwidthBps;
      const totalDownloadSec = transferSec + ttfbMs / 1000;

      if (segIdx === 0) {
        ttffMs = Math.round(totalDownloadSec * 1000);
        wallClockSec += totalDownloadSec;
      } else {
        if (totalDownloadSec > bufferAheadSec) {
          const stall = totalDownloadSec - bufferAheadSec;
          totalStallSec += stall;
          interruptionCount += 1;
          bufferAheadSec = 0;
        } else {
          bufferAheadSec -= totalDownloadSec;
        }
        wallClockSec += totalDownloadSec;
      }

      bufferAheadSec += segmentDurationSec;
      mediaLoadedSec += segmentDurationSec;
      totalBytes += segBytes;
      weightedBitrateSum += level.bitrateBps;

      const prediction = predictor.recordSample({
        id: `seg-${segIdx}`,
        levelIndex: currentLevel,
        bitrateBps: level.bitrateBps,
        bytesDownloaded: segBytes,
        totalBytes: segBytes,
        durationSec: segmentDurationSec,
        ttfbMs,
        downloadTimeMs: totalDownloadSec * 1000,
        timestamp: wallClockSec * 1000,
        aborted: false,
      });

      const plan = smartBuffer.computeAllocationPlan({
        bufferAheadSec,
        prediction,
        hardware,
        isPaused: false,
      });

      const decision = engine.nexusQualityDecision({
        bufferAheadSec,
        targetBufferSec: plan.targetBufferSec,
        segmentDurationSec,
        prediction,
        hardware,
        nowMs: wallClockSec * 1000,
      });

      if (decision.selectedLevelIndex !== currentLevel) {
        switches += 1;
        currentLevel = decision.selectedLevelIndex;
      }

      segIdx += 1;
    }

    const totalTime = totalMediaDurationSec + totalStallSec;
    return {
      algorithmName: 'NEXUS Intelligence Engine',
      profileName: profile.name,
      timeToFirstFrameMs: ttffMs,
      totalStallDurationSec: Number(totalStallSec.toFixed(2)),
      rebufferingRatioPercent: Number(((totalStallSec / totalTime) * 100).toFixed(2)),
      interruptionCount,
      averageBitrateKbps: Math.round(weightedBitrateSum / Math.max(1, segIdx) / 1000),
      qualitySwitches: switches,
      totalBandwidthConsumedMb: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    };
  }

  private simulateReference(
    algorithm: ReferenceAbrAlgorithm,
    profile: NetworkProfile,
    totalMediaDurationSec: number,
    segmentDurationSec: number
  ): BenchmarkMetrics {
    const simulator = new NetworkSimulator(profile);
    const levels = [...STANDARD_TEST_LADDER];

    let currentLevel = algorithm.name.includes('Buffer') ? 0 : 2;
    let wallClockSec = 0;
    let mediaLoadedSec = 0;
    let bufferAheadSec = 0;
    let totalStallSec = 0;
    let interruptionCount = 0;
    let switches = 0;
    let totalBytes = 0;
    let weightedBitrateSum = 0;
    let ttffMs = 0;
    let segIdx = 0;

    while (mediaLoadedSec < totalMediaDurationSec) {
      const net = simulator.getConditionAt(wallClockSec);
      const level = levels[currentLevel];
      const segBytes = (level.bitrateBps * segmentDurationSec) / 8;
      const transferSec = (segBytes * 8) / net.bandwidthBps;
      const totalDownloadSec = transferSec + net.latencyMs / 1000;

      if (segIdx === 0) {
        ttffMs = Math.round(totalDownloadSec * 1000);
        wallClockSec += totalDownloadSec;
      } else {
        if (totalDownloadSec > bufferAheadSec) {
          totalStallSec += totalDownloadSec - bufferAheadSec;
          interruptionCount += 1;
          bufferAheadSec = 0;
        } else {
          bufferAheadSec -= totalDownloadSec;
        }
        wallClockSec += totalDownloadSec;
      }

      bufferAheadSec += segmentDurationSec;
      mediaLoadedSec += segmentDurationSec;
      totalBytes += segBytes;
      weightedBitrateSum += level.bitrateBps;

      const nextLevel = algorithm.selectLevel({
        levels,
        currentLevelIndex: currentLevel,
        lastThroughputBps: net.bandwidthBps,
        bufferAheadSec,
      });

      if (nextLevel !== currentLevel) {
        switches += 1;
        currentLevel = nextLevel;
      }

      segIdx += 1;
    }

    const totalTime = totalMediaDurationSec + totalStallSec;
    return {
      algorithmName: algorithm.name,
      profileName: profile.name,
      timeToFirstFrameMs: ttffMs,
      totalStallDurationSec: Number(totalStallSec.toFixed(2)),
      rebufferingRatioPercent: Number(((totalStallSec / totalTime) * 100).toFixed(2)),
      interruptionCount,
      averageBitrateKbps: Math.round(weightedBitrateSum / Math.max(1, segIdx) / 1000),
      qualitySwitches: switches,
      totalBandwidthConsumedMb: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    };
  }
}
