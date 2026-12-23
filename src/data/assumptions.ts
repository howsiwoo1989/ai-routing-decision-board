import type { ExecutionTier } from '../lib/schema';
export interface TierAssumption {
  inputTokens: number;
  outputTokens: number;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  baseLatencyMs: number;
}
export interface Assumptions {
  monthlyRequests: number;
  usdToKrw: number;
  hybridOverheadMs: number;
  tiers: Record<ExecutionTier, TierAssumption>;
}
/** EXAMPLE ASSUMPTIONS ONLY: editable parameters, not any vendor's official prices.
 * No actual API is called or billed. Tokens are fixed averages per attempt.
 * baseLatencyMs supplies the reference used to author synthetic-v1.0 latencies.
 */
export const DEFAULT_ASSUMPTIONS: Assumptions = {
  monthlyRequests: 10_000,
  usdToKrw: 1_400,
  hybridOverheadMs: 20,
  tiers: {
    rule_based: { inputTokens: 0, outputTokens: 0, inputUsdPerMillion: 0, outputUsdPerMillion: 0, baseLatencyMs: 15 },
    small_llm: { inputTokens: 800, outputTokens: 180, inputUsdPerMillion: 0.2, outputUsdPerMillion: 0.8, baseLatencyMs: 450 },
    frontier_llm: { inputTokens: 1800, outputTokens: 400, inputUsdPerMillion: 3, outputUsdPerMillion: 12, baseLatencyMs: 1500 },
  },
};
