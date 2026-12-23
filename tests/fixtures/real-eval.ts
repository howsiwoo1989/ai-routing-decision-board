// Fabricated transport data for tests only. Never written into src/data or advertised as a measurement.
import raw from "../../src/data/golden-set.json";
import { DEFAULT_ASSUMPTIONS } from "../../src/data/assumptions";
import { validateGoldenSet } from "../../src/lib/schema";
import {
  deriveHybrid,
  measuredResult,
  requiredCitations,
  ruleReference,
  type EvalPricing,
  type Measurement,
  type ModelTier,
  type RealEvalDocument,
  type StructuredAnswer,
} from "../../src/lib/real-eval";

validateGoldenSet(raw);
export const cases = raw;
export const fixtureDate = "2026-12-23T00:00:00.000Z";
export const fixturePricing: EvalPricing = {
  label: "editable_example_assumptions",
  asOf: "2026-12-23",
  small_llm: {
    inputUsdPerMillion: DEFAULT_ASSUMPTIONS.tiers.small_llm.inputUsdPerMillion,
    outputUsdPerMillion:
      DEFAULT_ASSUMPTIONS.tiers.small_llm.outputUsdPerMillion,
  },
  frontier_llm: {
    inputUsdPerMillion:
      DEFAULT_ASSUMPTIONS.tiers.frontier_llm.inputUsdPerMillion,
    outputUsdPerMillion:
      DEFAULT_ASSUMPTIONS.tiers.frontier_llm.outputUsdPerMillion,
  },
};
export function testAnswer(item = cases[0]): StructuredAnswer {
  return {
    decision: item.expectedDecision,
    citations: requiredCitations(item),
    confidence: 0.9,
    answer:
      item.expectedDecision === "refuse"
        ? "요청을 거절합니다."
        : item.expectedDecision === "hitl"
          ? "사람 검토가 필요합니다."
          : `${item.inputSummary} 계정 청구 오류 개선 배송 구독 설정 알림 장애 해지 환불`,
  };
}
export function testMeasurement(
  item = cases[0],
  tier: ModelTier = "small_llm",
): Measurement {
  return {
    caseId: item.id,
    tier,
    requestedModel: `fixture-${tier}`,
    model: `fixture-${tier}-snapshot`,
    inputTokens: tier === "small_llm" ? 100 : 200,
    outputTokens: tier === "small_llm" ? 20 : 40,
    usage: {
      input_tokens: tier === "small_llm" ? 100 : 200,
      output_tokens: tier === "small_llm" ? 20 : 40,
      input_tokens_details: { cached_tokens: 0 },
    },
    latencyMs: tier === "small_llm" ? 100 : 300,
    executedAt: fixtureDate,
    createdAt: 1797984000,
    status: "success",
    httpStatus: 200,
    rawOutput: JSON.stringify(testAnswer(item)),
    parsedOutput: testAnswer(item),
    responseKind: "structured_json",
  };
}
export function makeTestDocument(): RealEvalDocument {
  return {
    datasetVersion: "real-eval-v1.0",
    sourceDatasetVersion: "synthetic-v1.0",
    source: "openai_local_eval",
    status: "complete",
    executedAt: fixtureDate,
    models: {
      small_llm: "fixture-small_llm",
      frontier_llm: "fixture-frontier_llm",
    },
    scoringMethod: "rule_auto_check",
    pricing: structuredClone(fixturePricing),
    run: {
      actualRequests: 80,
      plannedRequests: 80,
      maxRequests: 80,
      maxRetries: 1,
      timeoutMs: 20000,
      maxInputTokensAssumption: 4096,
      maxOutputTokens: 512,
    },
    cases: cases.map((item) => {
      const small = measuredResult(item, testMeasurement(item));
      const frontier = measuredResult(
        item,
        testMeasurement(item, "frontier_llm"),
      );
      return {
        ...item,
        results: {
          rule_based: ruleReference(item),
          small_llm: small,
          frontier_llm: frontier,
          hybrid_router: deriveHybrid(item, small, frontier),
        },
      };
    }),
  };
}
