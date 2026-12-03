import {
  DecisionAction,
  EngineConfig,
  EngineStateSnapshot,
  QualityDecision,
  QualityLevel,
} from '../types/abr.js';
import { HardwareProfile, NetworkPrediction } from '../types/telemetry.js';

const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  weightUtility: 1.0,
  weightRisk: 2.4,
  weightSwitch: 0.35,
  weightWaste: 0.45,
  criticalAbortRiskThreshold: 0.72,
  baseCooldownAfterDropMs: 6000,
};

export class NexusIntelligenceEngine {
  private readonly config: EngineConfig;
  private levels: QualityLevel[] = [];
  private currentLevelIndex: number = 0;
  private qualitySwitchesCount: number = 0;
  private lastSwitchTimestamp: number = 0;
  private lastSwitchDirection: 'UP' | 'DOWN' | 'NONE' = 'NONE';
  private lastDecision: QualityDecision | null = null;

  constructor(config: Partial<EngineConfig> = {}) {
    this.config = { ...DEFAULT_ENGINE_CONFIG, ...config };
  }

  public setLevels(levels: QualityLevel[]): void {
    this.levels = [...levels].sort((a, b) => a.bitrateBps - b.bitrateBps);
    this.currentLevelIndex = 0;
  }

  public getLevels(): readonly QualityLevel[] {
    return this.levels;
  }

  public getCurrentLevelIndex(): number {
    return this.currentLevelIndex;
  }

  public setInitialLevelIndex(index: number): void {
    if (index >= 0 && index < this.levels.length) {
      this.currentLevelIndex = index;
    }
  }

  public computeStallRisk(
    level: QualityLevel,
    segmentDurationSec: number,
    bufferAheadSec: number,
    prediction: NetworkPrediction
  ): number {
    const estimatedBytes = (level.bitrateBps * segmentDurationSec) / 8;
    const downloadTimeSec =
      (estimatedBytes * 8) / Math.max(50_000, prediction.conservativeBps) +
      prediction.estimatedRttMs / 1000;

    const ratio = downloadTimeSec / Math.max(0.25, bufferAheadSec);
    const gamma = 6.0;
    const risk = 1 / (1 + Math.exp(-gamma * (ratio - 0.65)));
    return Math.max(0, Math.min(1, risk));
  }

  public nexusQualityDecision(params: {
    bufferAheadSec: number;
    targetBufferSec: number;
    segmentDurationSec: number;
    prediction: NetworkPrediction;
    hardware: HardwareProfile;
    nowMs?: number;
    isInFlightCheck?: boolean;
  }): QualityDecision {
    const now = params.nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());

    if (this.levels.length === 0) {
      return {
        selectedLevelIndex: 0,
        action: 'MAINTAIN_QUALITY',
        riskScore: 0,
        stabilityScore: 1,
        utilityScore: 0,
        shouldAbortCurrent: false,
        reason: 'Nenhum nível de qualidade carregado.',
      };
    }

    const minBitrate = Math.max(1, this.levels[0].bitrateBps);
    const currentLevel = this.levels[this.currentLevelIndex] ?? this.levels[0];

    const bufferHealth = Math.min(1, params.bufferAheadSec / Math.max(1, params.targetBufferSec));
    const decoderHealth = Math.max(0, 1 - params.hardware.droppedFrameRatio * 4);
    const stabilityScore =
      0.45 * params.prediction.networkStability + 0.35 * bufferHealth + 0.20 * decoderHealth;

    const dynamicCooldownMs =
      this.config.baseCooldownAfterDropMs * (1 + params.prediction.volatilityIndex * 2);
    const timeSinceLastSwitch = now - this.lastSwitchTimestamp;
    const inUpwardCooldown =
      this.lastSwitchDirection === 'DOWN' && timeSinceLastSwitch < dynamicCooldownMs;

    let bestIndex = this.currentLevelIndex;
    let bestScore = -Infinity;
    let bestRisk = 0;

    for (let i = 0; i < this.levels.length; i++) {
      const candidate = this.levels[i];
      if (!candidate.supported) continue;

      if (params.hardware.isResourceConstrained && i > this.currentLevelIndex) {
        continue;
      }

      if (inUpwardCooldown && i > this.currentLevelIndex) {
        continue;
      }

      const perceptualUtility = Math.log2(Math.max(1, candidate.bitrateBps / minBitrate)) + 1;
      const risk = this.computeStallRisk(
        candidate,
        params.segmentDurationSec,
        params.bufferAheadSec,
        params.prediction
      );

      let switchPenalty = 0;
      if (i > this.currentLevelIndex) {
        switchPenalty = this.config.weightSwitch * (1 + (i - this.currentLevelIndex) * 0.25);
        if (params.prediction.degradationAlert) {
          switchPenalty += 2.0;
        }
      } else if (i < this.currentLevelIndex) {
        switchPenalty = this.config.weightSwitch * 0.15;
      }

      let wastePenalty = 0;
      if (params.hardware.viewportWidth > 0 && candidate.width > params.hardware.viewportWidth * 1.25) {
        const excessRatio = candidate.width / params.hardware.viewportWidth - 1.25;
        wastePenalty = this.config.weightWaste * excessRatio;
      }

      const totalScore =
        this.config.weightUtility * perceptualUtility -
        this.config.weightRisk * risk -
        switchPenalty -
        wastePenalty;

      if (totalScore > bestScore) {
        bestScore = totalScore;
        bestIndex = i;
        bestRisk = risk;
      }
    }

    const currentRisk = this.computeStallRisk(
      currentLevel,
      params.segmentDurationSec,
      params.bufferAheadSec,
      params.prediction
    );

    const shouldAbortCurrent =
      Boolean(params.isInFlightCheck) &&
      bestIndex < this.currentLevelIndex &&
      currentRisk >= this.config.criticalAbortRiskThreshold;

    let action: DecisionAction = 'MAINTAIN_QUALITY';
    let reason = `Mantendo ${currentLevel.height}p (risco ${(bestRisk * 100).toFixed(0)}%).`;

    if (bestIndex > this.currentLevelIndex) {
      action = 'INCREASE_QUALITY';
      reason = `Banda estável (${(params.prediction.conservativeBps / 1e6).toFixed(2)} Mbps) e buffer saudável (${params.bufferAheadSec.toFixed(1)}s): subindo para ${this.levels[bestIndex].height}p.`;
    } else if (bestIndex < this.currentLevelIndex) {
      action = 'DECREASE_QUALITY';
      reason = params.hardware.isResourceConstrained
        ? `Queda de quadros detectada no hardware: reduzindo para ${this.levels[bestIndex].height}p.`
        : `Risco de stall elevado (${(currentRisk * 100).toFixed(0)}%) ou queda de rede: reduzindo para ${this.levels[bestIndex].height}p.`;
    } else if (params.bufferAheadSec >= params.targetBufferSec * 0.95) {
      action = 'CONSERVE_BANDWIDTH';
      reason = `Buffer alvo atingido (${params.bufferAheadSec.toFixed(1)}s): economizando largura de banda.`;
    } else if (stabilityScore > 0.8 && params.bufferAheadSec < params.targetBufferSec * 0.6) {
      action = 'PREFETCH_NEXT';
      reason = `Rede estável: antecipando carregamento de segmentos para consolidar buffer.`;
    } else if (params.prediction.degradationAlert) {
      action = 'PRIORITIZE_STABILITY';
      reason = `Oscilação de rede prevista: priorizando estabilidade no nível ${currentLevel.height}p.`;
    }

    if (!params.isInFlightCheck && bestIndex !== this.currentLevelIndex) {
      this.lastSwitchDirection = bestIndex > this.currentLevelIndex ? 'UP' : 'DOWN';
      this.currentLevelIndex = bestIndex;
      this.qualitySwitchesCount += 1;
      this.lastSwitchTimestamp = now;
    }

    const decision: QualityDecision = {
      selectedLevelIndex: bestIndex,
      action,
      riskScore: bestRisk,
      stabilityScore,
      utilityScore: bestScore,
      shouldAbortCurrent,
      reason,
    };

    this.lastDecision = decision;
    return decision;
  }

  public getSnapshot(
    bufferAheadSec: number,
    targetBufferSec: number,
    maxBufferSec: number,
    playbackRate: number,
    isStalled: boolean,
    prediction: NetworkPrediction,
    hardware: HardwareProfile
  ): EngineStateSnapshot {
    return {
      currentLevelIndex: this.currentLevelIndex,
      bufferAheadSec,
      targetBufferSec,
      maxBufferSec,
      playbackRate,
      isStalled,
      qualitySwitchesCount: this.qualitySwitchesCount,
      lastSwitchTimestamp: this.lastSwitchTimestamp,
      lastSwitchDirection: this.lastSwitchDirection,
      prediction,
      hardware,
      lastDecision: this.lastDecision,
    };
  }

  public reset(): void {
    this.currentLevelIndex = 0;
    this.qualitySwitchesCount = 0;
    this.lastSwitchTimestamp = 0;
    this.lastSwitchDirection = 'NONE';
    this.lastDecision = null;
  }
}
