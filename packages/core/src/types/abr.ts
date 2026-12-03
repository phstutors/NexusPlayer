import { HardwareProfile, NetworkPrediction } from './telemetry.js';

export interface QualityLevel {
  readonly index: number;
  readonly width: number;
  readonly height: number;
  readonly bitrateBps: number;
  readonly codecs: string;
  readonly frameRate: number;
  hardwareAccelerated: boolean;
  supported: boolean;
}

export type DecisionAction =
  | 'INCREASE_QUALITY'
  | 'DECREASE_QUALITY'
  | 'MAINTAIN_QUALITY'
  | 'PREFETCH_NEXT'
  | 'CONSERVE_BANDWIDTH'
  | 'PRIORITIZE_STABILITY';

export interface QualityDecision {
  readonly selectedLevelIndex: number;
  readonly action: DecisionAction;
  readonly riskScore: number;
  readonly stabilityScore: number;
  readonly utilityScore: number;
  readonly shouldAbortCurrent: boolean;
  readonly reason: string;
}

export interface EngineStateSnapshot {
  readonly currentLevelIndex: number;
  readonly bufferAheadSec: number;
  readonly targetBufferSec: number;
  readonly maxBufferSec: number;
  readonly playbackRate: number;
  readonly isStalled: boolean;
  readonly qualitySwitchesCount: number;
  readonly lastSwitchTimestamp: number;
  readonly lastSwitchDirection: 'UP' | 'DOWN' | 'NONE';
  readonly prediction: NetworkPrediction;
  readonly hardware: HardwareProfile;
  readonly lastDecision: QualityDecision | null;
}

export interface EngineConfig {
  readonly weightUtility: number;
  readonly weightRisk: number;
  readonly weightSwitch: number;
  readonly weightWaste: number;
  readonly criticalAbortRiskThreshold: number;
  readonly baseCooldownAfterDropMs: number;
}
