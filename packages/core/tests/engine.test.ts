import { describe, expect, it } from 'vitest';
import { NexusIntelligenceEngine } from '../src/engine/NexusIntelligenceEngine.js';
import { NexusNetworkPredictor } from '../src/predictor/NexusNetworkPredictor.js';
import { BenchmarkRunner, STANDARD_TEST_LADDER } from '../src/lab/BenchmarkRunner.js';
import { PRESET_NETWORK_PROFILES } from '../src/lab/NetworkSimulator.js';

describe('NEXUS Network Predictor & Intelligence Engine', () => {
  it('detecta tendência de queda de banda e ativa alerta preditivo', () => {
    const predictor = new NexusNetworkPredictor();
    predictor.recordSample({
      id: '1', levelIndex: 3, bitrateBps: 3_500_000, bytesDownloaded: 1_750_000,
      totalBytes: 1_750_000, durationSec: 4, ttfbMs: 40, downloadTimeMs: 1400, timestamp: 1000, aborted: false
    });
    predictor.recordSample({
      id: '2', levelIndex: 3, bitrateBps: 3_500_000, bytesDownloaded: 1_750_000,
      totalBytes: 1_750_000, durationSec: 4, ttfbMs: 110, downloadTimeMs: 3200, timestamp: 4200, aborted: false
    });
    const pred = predictor.recordSample({
      id: '3', levelIndex: 3, bitrateBps: 3_500_000, bytesDownloaded: 1_750_000,
      totalBytes: 1_750_000, durationSec: 4, ttfbMs: 260, downloadTimeMs: 6500, timestamp: 10700, aborted: false
    });

    expect(pred.trendSlopeBps).toBeLessThan(0);
    expect(pred.degradationAlert).toBe(true);
  });

  it('evita quality oscillation respeitando cooldown após queda de resolução', () => {
    const engine = new NexusIntelligenceEngine({ baseCooldownAfterDropMs: 8000 });
    engine.setLevels([...STANDARD_TEST_LADDER]);
    engine.setInitialLevelIndex(3);

    const hardware = {
      viewportWidth: 1920, viewportHeight: 1080, droppedFrameRatio: 0,
      deviceMemoryGb: 8, hardwareConcurrency: 8, isResourceConstrained: false
    };

    const dropDecision = engine.nexusQualityDecision({
      bufferAheadSec: 3,
      targetBufferSec: 20,
      segmentDurationSec: 4,
      prediction: {
        predictedBps: 1_000_000, conservativeBps: 850_000, ewmaBps: 1_000_000,
        trendSlopeBps: -300_000, estimatedRttMs: 150, jitterMs: 50,
        volatilityIndex: 0.4, networkStability: 0.45, degradationAlert: true
      },
      hardware,
      nowMs: 10_000
    });

    expect(dropDecision.selectedLevelIndex).toBeLessThan(3);

    // Tentativa de subida apenas 2 segundos depois (dentro do cooldown) deve ser bloqueada
    const bounceAttempt = engine.nexusQualityDecision({
      bufferAheadSec: 12,
      targetBufferSec: 20,
      segmentDurationSec: 4,
      prediction: {
        predictedBps: 15_000_000, conservativeBps: 14_000_000, ewmaBps: 15_000_000,
        trendSlopeBps: 500_000, estimatedRttMs: 30, jitterMs: 5,
        volatilityIndex: 0.1, networkStability: 0.95, degradationAlert: false
      },
      hardware,
      nowMs: 12_000
    });

    expect(bounceAttempt.selectedLevelIndex).toBeLessThanOrEqual(dropDecision.selectedLevelIndex);
  });

  it('executa benchmark comparativo completo no NEXUS LAB sem erros', () => {
    const runner = new BenchmarkRunner();
    const profile = PRESET_NETWORK_PROFILES[1]; // 4G Oscilante
    const results = runner.runAllComparisons(profile, 60, 4);

    expect(results).toHaveLength(4);
    expect(results[0].algorithmName).toBe('NEXUS Intelligence Engine');
    expect(results[0].timeToFirstFrameMs).toBeGreaterThan(0);
  });
});
