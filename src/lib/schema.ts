export const TIERS = [
  "rule_based",
  "small_llm",
  "frontier_llm",
  "hybrid_router",
] as const;
export const TASK_TYPES = [
  "structured_tagging",
  "short_faq",
  "multi_doc_summary",
  "sensitive_exception",
] as const;
export const FAILURE_MODES = [
  "none",
  "misclassified",
  "missing_citation",
  "hallucination",
  "refusal_failure",
] as const;
export const DECISIONS = ["answer", "refuse", "hitl"] as const;
export type Tier = (typeof TIERS)[number];
export type ExecutionTier = Exclude<Tier, "hybrid_router">;
export type TaskType = (typeof TASK_TYPES)[number];
export type FailureMode = (typeof FAILURE_MODES)[number];
export type Decision = (typeof DECISIONS)[number];
export interface TokenUsage {
  tier: ExecutionTier;
  inputTokens: number;
  outputTokens: number;
}
export interface SimulationResult {
  correct: boolean;
  latencyMs: number;
  failureMode: FailureMode;
  decision: Decision;
  /** Sequential attempts; each attempt incurs its own token cost. */
  route: ExecutionTier[];
  /** Present only for measured/derived evaluation; actual usage per billed attempt. */
  tokenUsage?: TokenUsage[];
}
export interface GoldenCase {
  id: string;
  datasetVersion: "synthetic-v1.0";
  taskType: TaskType;
  inputSummary: string;
  expectedTier: Tier;
  expectedDecision: Decision;
  riskLevel: "low" | "medium" | "high";
  results: Record<Tier, SimulationResult>;
}
const member = (values: readonly string[], v: unknown): boolean =>
  typeof v === "string" && values.includes(v);
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
/** Validate at runtime before trusting imported or edited JSON. */
export function validateGoldenSet(
  value: unknown,
): asserts value is GoldenCase[] {
  if (!Array.isArray(value) || value.length === 0)
    throw new Error("Golden Set must be nonempty");
  const ids = new Set<string>();
  for (const item of value) {
    if (
      !record(item) ||
      typeof item.id !== "string" ||
      !/^SYN-\d{3}$/.test(item.id) ||
      ids.has(item.id)
    )
      throw new Error("Invalid or duplicate id");
    ids.add(item.id);
    if (
      item.datasetVersion !== "synthetic-v1.0" ||
      !member(TASK_TYPES, item.taskType) ||
      !member(TIERS, item.expectedTier) ||
      !member(DECISIONS, item.expectedDecision) ||
      !member(["low", "medium", "high"], item.riskLevel)
    )
      throw new Error("Invalid case metadata");
    if (
      typeof item.inputSummary !== "string" ||
      !item.inputSummary.trim() ||
      /[a-z]:[\\/]/i.test(item.inputSummary)
    )
      throw new Error("Invalid synthetic summary");
    if (!record(item.results)) throw new Error("Missing results");
    for (const tier of TIERS) {
      const r = item.results[tier];
      if (
        !record(r) ||
        typeof r.correct !== "boolean" ||
        typeof r.latencyMs !== "number" ||
        !Number.isFinite(r.latencyMs) ||
        r.latencyMs < 0 ||
        !member(FAILURE_MODES, r.failureMode) ||
        !member(DECISIONS, r.decision)
      )
        throw new Error("Invalid simulation result");
      if (
        r.correct !== (r.failureMode === "none") ||
        (r.correct && r.decision !== item.expectedDecision)
      )
        throw new Error("Inconsistent correctness");
      if (
        !Array.isArray(r.route) ||
        r.route.length === 0 ||
        r.route.some(
          (t) => !member(["rule_based", "small_llm", "frontier_llm"], t),
        )
      )
        throw new Error("Invalid execution route");
      if (
        tier !== "hybrid_router" &&
        (r.route.length !== 1 || r.route[0] !== tier)
      )
        throw new Error("Invalid baseline route");
      if (
        r.tokenUsage !== undefined &&
        (!Array.isArray(r.tokenUsage) ||
          r.tokenUsage.some(
            (u) =>
              !record(u) ||
              !member(["rule_based", "small_llm", "frontier_llm"], u.tier) ||
              !Number.isSafeInteger(u.inputTokens) ||
              (u.inputTokens as number) < 0 ||
              !Number.isSafeInteger(u.outputTokens) ||
              (u.outputTokens as number) < 0,
          ))
      )
        throw new Error("Invalid measured token usage");
    }
  }
}
