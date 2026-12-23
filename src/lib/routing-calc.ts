import { DEFAULT_ASSUMPTIONS, type Assumptions } from "../data/assumptions";
import {
  FAILURE_MODES,
  validateGoldenSet,
  type FailureMode,
  type GoldenCase,
  type Tier,
} from "./schema";
export const STRATEGIES = [
  "all_rule",
  "all_small",
  "all_frontier",
  "hybrid_router",
] as const;
export type Strategy = (typeof STRATEGIES)[number];
const strategyTier: Record<Strategy, Tier> = {
  all_rule: "rule_based",
  all_small: "small_llm",
  all_frontier: "frontier_llm",
  hybrid_router: "hybrid_router",
};
export interface SimulationInput {
  goldenSet: readonly GoldenCase[];
  strategy: Strategy;
  monthlyRequests?: number;
  assumptions?: Assumptions;
}
export interface SimulationMetrics {
  monthlyCostUsd: number;
  monthlyCostKrw: number;
  averageLatencyMs: number;
  p95LatencyMs: number;
  accuracy: number;
  failureCounts: Record<Exclude<FailureMode, "none">, number>;
  projectedMonthlyFailures: Record<Exclude<FailureMode, "none">, number>;
  refusalCount: number;
  hitlCount: number;
  evaluatedCount: number;
  costSavingsVsFrontier: number | null;
}
function validateAssumptions(a: Assumptions) {
  const values = [
    a.usdToKrw,
    a.hybridOverheadMs,
    ...Object.values(a.tiers).flatMap((t) => Object.values(t)),
  ];
  if (values.some((v) => !Number.isFinite(v) || v < 0))
    throw new Error("Assumptions must be finite and nonnegative");
  for (const tier of ["rule_based", "small_llm", "frontier_llm"] as const) {
    if (
      !a.tiers[tier] ||
      [
        "inputTokens",
        "outputTokens",
        "inputUsdPerMillion",
        "outputUsdPerMillion",
        "baseLatencyMs",
      ].some(
        (key) =>
          typeof a.tiers[tier][key as keyof (typeof a.tiers)[typeof tier]] !==
          "number",
      )
    )
      throw new Error("Missing tier assumption");
  }
}
/** Equal weight per case; no inference, network, randomness, I/O, or mutation. */
export function calculateRouting(input: SimulationInput): SimulationMetrics {
  const a = input.assumptions ?? DEFAULT_ASSUMPTIONS;
  const n = input.monthlyRequests ?? a.monthlyRequests;
  if (!Number.isSafeInteger(n) || n < 0)
    throw new Error("Monthly requests must be a nonnegative safe integer");
  if (!STRATEGIES.includes(input.strategy)) throw new Error("Unknown strategy");
  validateAssumptions(a);
  validateGoldenSet(input.goldenSet);
  const cases = input.goldenSet;
  const tier = strategyTier[input.strategy];
  const attemptCost = (t: keyof Assumptions["tiers"]) => {
    const x = a.tiers[t];
    return (
      (x.inputTokens * x.inputUsdPerMillion +
        x.outputTokens * x.outputUsdPerMillion) /
      1_000_000
    );
  };
  const results = cases.map((c) => c.results[tier]);
  const resultCost = (r: GoldenCase["results"][Tier]) =>
    r.tokenUsage === undefined
      ? r.route.reduce((sum, t) => sum + attemptCost(t), 0)
      : r.tokenUsage.reduce(
          (sum, u) =>
            sum +
            (u.inputTokens * a.tiers[u.tier].inputUsdPerMillion +
              u.outputTokens * a.tiers[u.tier].outputUsdPerMillion) /
              1_000_000,
          0,
        );
  const monthlyCostUsd =
    (results.reduce((sum, r) => sum + resultCost(r), 0) / cases.length) * n;
  const frontierCost =
    (cases.reduce((sum, c) => sum + resultCost(c.results.frontier_llm), 0) /
      cases.length) *
    n;
  // Preserve per-case synthetic variation while shifting latency reference parameters.
  const latencies = results
    .map((r) =>
      r.tokenUsage !== undefined
        ? r.latencyMs
        : Math.max(
            0,
            r.latencyMs +
              r.route.reduce(
                (s, t) =>
                  s +
                  a.tiers[t].baseLatencyMs -
                  DEFAULT_ASSUMPTIONS.tiers[t].baseLatencyMs,
                0,
              ) +
              (tier === "hybrid_router"
                ? a.hybridOverheadMs - DEFAULT_ASSUMPTIONS.hybridOverheadMs
                : 0),
          ),
    )
    .sort((x, y) => x - y);
  const failureCounts = Object.fromEntries(
    FAILURE_MODES.filter((f) => f !== "none").map((f) => [
      f,
      results.filter((r) => r.failureMode === f).length,
    ]),
  ) as SimulationMetrics["failureCounts"];
  const projectedMonthlyFailures = Object.fromEntries(
    Object.entries(failureCounts).map(([f, count]) => [
      f,
      (count / cases.length) * n,
    ]),
  ) as SimulationMetrics["projectedMonthlyFailures"];
  const metrics = {
    monthlyCostUsd,
    monthlyCostKrw: monthlyCostUsd * a.usdToKrw,
    averageLatencyMs: latencies.reduce((s, l) => s + l, 0) / cases.length,
    p95LatencyMs: latencies[Math.ceil(cases.length * 0.95) - 1],
    accuracy: results.filter((r) => r.correct).length / cases.length,
    failureCounts,
    projectedMonthlyFailures,
    refusalCount: results.filter((r) => r.decision === "refuse").length,
    hitlCount: results.filter((r) => r.decision === "hitl").length,
    evaluatedCount: cases.length,
    costSavingsVsFrontier:
      frontierCost === 0
        ? null
        : input.strategy === "all_frontier"
          ? 0
          : 1 - monthlyCostUsd / frontierCost,
  };
  if (
    [
      monthlyCostUsd,
      metrics.monthlyCostKrw,
      frontierCost,
      metrics.averageLatencyMs,
      metrics.p95LatencyMs,
    ].some((v) => !Number.isFinite(v))
  )
    throw new Error("Simulation overflow");
  return metrics;
}
