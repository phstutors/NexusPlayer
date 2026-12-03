export type NetworkRegime = 'FAST_STABLE' | 'FAST_VOLATILE' | 'SLOW_STABLE' | 'CRITICAL_POOR';

export interface BufferAllocationPlan {
  readonly regime: NetworkRegime;
  readonly minResumeBufferSec: number;
  readonly targetBufferSec: number;
  readonly maxBufferSec: number;
  readonly backBufferRetentionSec: number;
  readonly shouldPauseLoading: boolean;
  readonly shouldPrefetch: boolean;
}
