import { QualityLevel } from '../types/abr.js';

export interface ReferenceAbrAlgorithm {
  readonly name: string;
  selectLevel(params: {
    levels: readonly QualityLevel[];
    currentLevelIndex: number;
    lastThroughputBps: number;
    bufferAheadSec: number;
  }): number;
}

/**
 * 1. Estratégia clássica baseada puramente em Throughput (com fator de segurança 0.75)
 */
export class ThroughputBasedAbr implements ReferenceAbrAlgorithm {
  public readonly name = 'Throughput-Based ABR';

  public selectLevel(params: {
    levels: readonly QualityLevel[];
    currentLevelIndex: number;
    lastThroughputBps: number;
    bufferAheadSec: number;
  }): number {
    const safeBps = params.lastThroughputBps * 0.75;
    let chosen = 0;
    for (let i = 0; i < params.levels.length; i++) {
      if (params.levels[i].bitrateBps <= safeBps) {
        chosen = i;
      }
    }
    return chosen;
  }
}

/**
 * 2. Estratégia inspirada em BOLA (Buffer-Based ABR)
 */
export class BufferBasedAbr implements ReferenceAbrAlgorithm {
  public readonly name = 'Buffer-Based (BOLA-like)';

  public selectLevel(params: {
    levels: readonly QualityLevel[];
    currentLevelIndex: number;
    lastThroughputBps: number;
    bufferAheadSec: number;
  }): number {
    const minBuf = 4;
    const maxBuf = 28;
    const ratio = Math.max(0, Math.min(1, (params.bufferAheadSec - minBuf) / (maxBuf - minBuf)));
    const targetIdx = Math.floor(ratio * (params.levels.length - 1));
    return targetIdx;
  }
}

/**
 * 3. Estratégia Híbrida de Referência (Throughput + limiares fixos de buffer)
 */
export class HybridReferenceAbr implements ReferenceAbrAlgorithm {
  public readonly name = 'Hybrid Reference ABR';

  public selectLevel(params: {
    levels: readonly QualityLevel[];
    currentLevelIndex: number;
    lastThroughputBps: number;
    bufferAheadSec: number;
  }): number {
    if (params.bufferAheadSec < 4) return 0;
    const factor = params.bufferAheadSec > 16 ? 0.85 : 0.65;
    const budget = params.lastThroughputBps * factor;
    let chosen = 0;
    for (let i = 0; i < params.levels.length; i++) {
      if (params.levels[i].bitrateBps <= budget) {
        chosen = i;
      }
    }
    return chosen;
  }
}
