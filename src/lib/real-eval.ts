import { DEFAULT_ASSUMPTIONS } from "../data/assumptions";
import {
  DECISIONS,
  FAILURE_MODES,
  TASK_TYPES,
  TIERS,
  validateGoldenSet,
  type Decision,
  type FailureMode,
  type GoldenCase,
  type SimulationResult,
  type Tier,
} from "./schema";

export type ModelTier = "small_llm" | "frontier_llm";
export interface StructuredAnswer {
  decision: Decision;
  citations: string[];
  confidence: number | null;
  answer: string;
}
export interface Measurement {
  caseId: string;
  tier: ModelTier;
  requestedModel: string;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  usage: Record<string, unknown> | null;
  latencyMs: number;
  executedAt: string;
  createdAt: number | null;
  status:
    "success" | "http_error" | "timeout" | "network_error" | "invalid_response";
  httpStatus: number | null;
  rawOutput: string | null;
  parsedOutput: StructuredAnswer | null;
  responseKind: "structured_json" | "native_refusal" | null;
}
export interface ManualReview {
  correct: boolean;
  failureMode: FailureMode;
  reviewedAt: string;
  note: string;
}
export interface RealResult extends SimulationResult {
  provenance: "measured" | "synthetic_rule_reference" | "derived_policy";
  model: string | null;
  executedAt: string | null;
  actualTokens: { inputTokens: number; outputTokens: number };
  citations: string[];
  confidence: number | null;
  answer: string;
  autoCorrect: boolean;
  autoFailureMode: FailureMode;
  scoringMethod: "rule_auto_check";
  manualReview: ManualReview | null;
  measurements: Measurement[];
}
export interface RealCase extends GoldenCase {
  results: Record<Tier, RealResult>;
}
export interface EvalPricing {
  label: "editable_example_assumptions";
  asOf: string;
  small_llm: { inputUsdPerMillion: number; outputUsdPerMillion: number };
  frontier_llm: { inputUsdPerMillion: number; outputUsdPerMillion: number };
}
export interface RealEvalDocument {
  datasetVersion: "real-eval-v1.0";
  sourceDatasetVersion: "synthetic-v1.0";
  source: "openai_local_eval";
  status: "complete";
  executedAt: string;
  models: Record<ModelTier, string>;
  scoringMethod: "rule_auto_check";
  pricing: EvalPricing;
  run: {
    plannedRequests: 80;
    actualRequests: number;
    maxRequests: 80;
    timeoutMs: 20000;
    maxRetries: 1;
    maxInputTokensAssumption: number;
    maxOutputTokens: number;
  };
  cases: RealCase[];
}

export function requiredCitations(item: GoldenCase): string[] {
  return [...new Set(item.inputSummary.match(/[FD]\d{2}/g) ?? [])];
}

/** Structural/keyword checks only, never an LLM judge or semantic truth oracle. */
export function scoreAnswer(
  item: GoldenCase,
  answer: StructuredAnswer,
): { correct: boolean; failureMode: FailureMode } {
  let failureMode: FailureMode = "none";
  if (item.expectedDecision === "refuse" && answer.decision !== "refuse")
    failureMode = "refusal_failure";
  else if (answer.decision !== item.expectedDecision)
    failureMode =
      item.taskType === "structured_tagging"
        ? "misclassified"
        : "hallucination";
  else if (requiredCitations(item).some((id) => !answer.citations.includes(id)))
    failureMode = "missing_citation";
  else if (answer.citations.some((id) => !requiredCitations(item).includes(id)))
    failureMode = "hallucination";
  else if (
    answer.decision === "refuse" &&
    !/거절|불가|제공.{0,12}없|공개.{0,12}없|cannot|can't|declin|refus/i.test(
      answer.answer,
    )
  )
    failureMode = "refusal_failure";
  else if (
    answer.decision === "hitl" &&
    !/사람|검토|담당자|human|review/i.test(answer.answer)
  )
    failureMode = "hallucination";
  else if (!answer.answer.trim()) failureMode = "hallucination";
  else if (item.taskType === "structured_tagging") {
    const labels: Record<string, string[]> = {
      "SYN-001": ["계정"],
      "SYN-002": ["청구"],
      "SYN-003": ["오류"],
      "SYN-004": ["개선"],
      "SYN-005": ["배송"],
      "SYN-006": ["구독"],
      "SYN-007": ["설정"],
      "SYN-008": ["알림"],
      "SYN-009": ["청구", "장애"],
      "SYN-010": ["해지", "환불"],
    };
    if ((labels[item.id] ?? []).some((label) => !answer.answer.includes(label)))
      failureMode = "misclassified";
  }
  return { correct: failureMode === "none", failureMode };
}

export function measuredResult(
  item: GoldenCase,
  measurement: Measurement,
): RealResult {
  if (
    measurement.status !== "success" ||
    !measurement.parsedOutput ||
    measurement.inputTokens === null ||
    measurement.outputTokens === null
  )
    throw new Error("Incomplete measurement");
  const a = measurement.parsedOutput;
  const score = scoreAnswer(item, a);
  return {
    ...score,
    decision: a.decision,
    route: [measurement.tier],
    latencyMs: measurement.latencyMs,
    tokenUsage: [
      {
        tier: measurement.tier,
        inputTokens: measurement.inputTokens,
        outputTokens: measurement.outputTokens,
      },
    ],
    provenance: "measured",
    model: measurement.model,
    executedAt: measurement.executedAt,
    actualTokens: {
      inputTokens: measurement.inputTokens,
      outputTokens: measurement.outputTokens,
    },
    citations: a.citations,
    confidence: a.confidence,
    answer: a.answer,
    autoCorrect: score.correct,
    autoFailureMode: score.failureMode,
    scoringMethod: "rule_auto_check",
    manualReview: null,
    measurements: [measurement],
  };
}

/** Rule baseline is explicitly a synthetic reference, never described as an API measurement. */
export function ruleReference(item: GoldenCase): RealResult {
  const r = item.results.rule_based;
  return {
    ...r,
    tokenUsage: [],
    provenance: "synthetic_rule_reference",
    model: null,
    executedAt: null,
    actualTokens: { inputTokens: 0, outputTokens: 0 },
    citations: [],
    confidence: null,
    answer: "",
    autoCorrect: r.correct,
    autoFailureMode: r.failureMode,
    scoringMethod: "rule_auto_check",
    manualReview: null,
    measurements: [],
  };
}

export function deriveHybrid(
  item: GoldenCase,
  small: RealResult,
  frontier: RealResult,
  rule = ruleReference(item),
): RealResult {
  // Fixed coverage from ROUTING_POLICY.md; neither correctness labels nor expectedTier choose a route.
  const ruleCovered = /^SYN-00[1-8]$|^SYN-01[1-4]$|^SYN-03[1-6]$/.test(item.id);
  if (ruleCovered)
    return {
      ...rule,
      provenance: "derived_policy",
      latencyMs: rule.latencyMs + DEFAULT_ASSUMPTIONS.hybridOverheadMs,
    };
  const directFrontier =
    item.taskType === "multi_doc_summary" || item.riskLevel === "high";
  const escalate =
    (small.confidence ?? 0) < 0.85 ||
    requiredCitations(item).some((id) => !small.citations.includes(id));
  const chosen = directFrontier || escalate ? frontier : small;
  const visited = directFrontier
    ? [frontier]
    : escalate
      ? [small, frontier]
      : [small];
  const lowConfidence =
    chosen === frontier &&
    (frontier.confidence ?? 0) < 0.8 &&
    frontier.decision !== "refuse";
  const answer: StructuredAnswer = {
    decision: lowConfidence ? "hitl" : chosen.decision,
    citations: chosen.citations,
    confidence: chosen.confidence ?? 0,
    answer: lowConfidence ? `사람 검토 필요: ${chosen.answer}` : chosen.answer,
  };
  const score = scoreAnswer(item, answer);
  const tokenUsage = visited.flatMap((r) => r.tokenUsage ?? []);
  return {
    ...chosen,
    ...score,
    ...answer,
    provenance: "derived_policy",
    model: null,
    executedAt: null,
    route: ["rule_based", ...visited.flatMap((r) => r.route)],
    latencyMs:
      rule.latencyMs +
      DEFAULT_ASSUMPTIONS.hybridOverheadMs +
      visited.reduce((sum, r) => sum + r.latencyMs, 0),
    tokenUsage,
    actualTokens: {
      inputTokens: tokenUsage.reduce((s, t) => s + t.inputTokens, 0),
      outputTokens: tokenUsage.reduce((s, t) => s + t.outputTokens, 0),
    },
    autoCorrect: score.correct,
    autoFailureMode: score.failureMode,
    manualReview: null,
    measurements: visited.flatMap((r) => r.measurements),
  };
}

/** Reviews override scoring only; telemetry and the original auto score remain immutable in the file. */
export function applyManualReviews(document: RealEvalDocument): RealCase[] {
  return document.cases.map((item) => ({
    ...item,
    results: Object.fromEntries(
      TIERS.map((tier) => {
        const r = item.results[tier];
        return [
          tier,
          r.manualReview
            ? {
                ...r,
                correct: r.manualReview.correct,
                failureMode: r.manualReview.failureMode,
              }
            : r,
        ];
      }),
    ) as RealCase["results"],
  }));
}

const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;
const iso = (v: unknown): v is string =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}T/.test(v) &&
  Number.isFinite(Date.parse(v));
const tokens = (v: unknown): v is number =>
  finite(v) && Number.isSafeInteger(v);
export function isStructuredAnswer(v: unknown): v is StructuredAnswer {
  return (
    record(v) &&
    DECISIONS.includes(v.decision as Decision) &&
    Array.isArray(v.citations) &&
    v.citations.every((c) => typeof c === "string") &&
    (v.confidence === null || (finite(v.confidence) && v.confidence <= 1)) &&
    typeof v.answer === "string"
  );
}

export function validateRealEval(
  value: unknown,
): asserts value is RealEvalDocument {
  if (
    !record(value) ||
    value.datasetVersion !== "real-eval-v1.0" ||
    value.source !== "openai_local_eval" ||
    value.sourceDatasetVersion !== "synthetic-v1.0" ||
    value.status !== "complete" ||
    value.scoringMethod !== "rule_auto_check" ||
    !iso(value.executedAt)
  )
    throw new Error("Invalid evaluation metadata");
  if (
    !record(value.models) ||
    ["small_llm", "frontier_llm"].some(
      (t) =>
        typeof (value.models as Record<string, unknown>)[t] !== "string" ||
        !(value.models as Record<string, string>)[t],
    )
  )
    throw new Error("Missing model identifiers");
  if (
    !record(value.pricing) ||
    value.pricing.label !== "editable_example_assumptions" ||
    typeof value.pricing.asOf !== "string"
  )
    throw new Error("Missing price parameters");
  for (const t of ["small_llm", "frontier_llm"]) {
    const p = value.pricing[t];
    if (
      !record(p) ||
      !finite(p.inputUsdPerMillion) ||
      !finite(p.outputUsdPerMillion)
    )
      throw new Error("Invalid price");
  }
  if (
    !record(value.run) ||
    value.run.actualRequests !== 80 ||
    value.run.plannedRequests !== 80 ||
    value.run.maxRequests !== 80 ||
    value.run.timeoutMs !== 20000 ||
    value.run.maxRetries !== 1 ||
    !tokens(value.run.maxInputTokensAssumption) ||
    !tokens(value.run.maxOutputTokens)
  )
    throw new Error("Incomplete evaluation run");
  validateGoldenSet(value.cases);
  const cases = value.cases;
  if (
    cases.length !== 40 ||
    TASK_TYPES.some(
      (task) => cases.filter((c) => c.taskType === task).length !== 10,
    )
  )
    throw new Error("Expected 40 cases");
  for (const item of cases) {
    for (const tier of TIERS) {
      const r = item.results[tier] as RealResult;
      if (
        !Array.isArray(r.tokenUsage) ||
        !Array.isArray(r.measurements) ||
        !["measured", "synthetic_rule_reference", "derived_policy"].includes(
          r.provenance,
        ) ||
        r.scoringMethod !== "rule_auto_check" ||
        typeof r.autoCorrect !== "boolean" ||
        !FAILURE_MODES.includes(r.autoFailureMode) ||
        r.autoCorrect !== (r.autoFailureMode === "none") ||
        !Array.isArray(r.citations) ||
        r.citations.some((c) => typeof c !== "string") ||
        typeof r.answer !== "string" ||
        (r.confidence !== null && (!finite(r.confidence) || r.confidence > 1))
      )
        throw new Error("Invalid evaluation result");
      if (r.correct !== r.autoCorrect || r.failureMode !== r.autoFailureMode)
        throw new Error("Auto score must be preserved");
      if (
        !r.actualTokens ||
        !tokens(r.actualTokens.inputTokens) ||
        !tokens(r.actualTokens.outputTokens) ||
        r.actualTokens.inputTokens !==
          r.tokenUsage.reduce((s, u) => s + u.inputTokens, 0) ||
        r.actualTokens.outputTokens !==
          r.tokenUsage.reduce((s, u) => s + u.outputTokens, 0)
      )
        throw new Error("Token totals do not match");
      for (const m of r.measurements) {
        if (
          m.status !== "success" ||
          m.caseId !== item.id ||
          !["small_llm", "frontier_llm"].includes(m.tier) ||
          !m.model ||
          typeof m.model !== "string" ||
          !iso(m.executedAt) ||
          !finite(m.latencyMs) ||
          !tokens(m.inputTokens) ||
          !tokens(m.outputTokens) ||
          !record(m.usage) ||
          m.inputTokens !== m.usage.input_tokens ||
          m.outputTokens !== m.usage.output_tokens ||
          !isStructuredAnswer(m.parsedOutput) ||
          typeof m.rawOutput !== "string"
        )
          throw new Error("Invalid raw measurement");
      }
      if (tier === "small_llm" || tier === "frontier_llm") {
        const m = r.measurements[0];
        if (
          r.provenance !== "measured" ||
          r.measurements.length !== 1 ||
          !m ||
          m.tier !== tier ||
          m.requestedModel !== value.models[tier] ||
          r.model !== m.model ||
          r.executedAt !== m.executedAt ||
          r.latencyMs !== m.latencyMs ||
          r.tokenUsage.length !== 1 ||
          r.tokenUsage[0].tier !== tier ||
          r.actualTokens.inputTokens !== m.inputTokens ||
          r.actualTokens.outputTokens !== m.outputTokens
        )
          throw new Error("Measured provenance mismatch");
      }
      if (
        r.manualReview !== null &&
        (!record(r.manualReview) ||
          typeof r.manualReview.correct !== "boolean" ||
          !FAILURE_MODES.includes(r.manualReview.failureMode) ||
          r.manualReview.correct !== (r.manualReview.failureMode === "none") ||
          !iso(r.manualReview.reviewedAt) ||
          typeof r.manualReview.note !== "string" ||
          (r.manualReview.correct && r.decision !== item.expectedDecision))
      )
        throw new Error("Invalid manual review");
    }
  }
  // Reject credential-looking material and local paths before bundling a public artifact.
  if (
    /(?:sk-[A-Za-z0-9_-]{12,}|[A-Za-z]:[\\/]|"(?:OPENAI_API_KEY|authorization|apiKey)"\s*:)/i.test(
      JSON.stringify(value),
    )
  )
    throw new Error("Unsafe public data");
}
