import { describe, expect, it, vi } from "vitest";
import {
  parseOptions,
  estimateCosts,
  evaluateCases,
  requestBody,
  TIMEOUT_MS,
} from "../scripts/run-real-eval";
import {
  applyManualReviews,
  deriveHybrid,
  measuredResult,
  scoreAnswer,
  validateRealEval,
} from "../src/lib/real-eval";
import { calculateRouting } from "../src/lib/routing-calc";
import {
  cases,
  fixtureDate,
  makeTestDocument,
  testAnswer,
  testMeasurement,
} from "./fixtures/real-eval";

const local = {
  SMALL_MODEL: "fixture-small_llm",
  FRONTIER_MODEL: "fixture-frontier_llm",
};
const options = () => parseOptions(["--confirm"], local);

describe("local execution safeguards (mocked transport only)", () => {
  it("defaults to dry-run, supports missing model guidance and never needs a key", () => {
    expect(parseOptions([], {}).dryRun).toBe(true);
    expect(parseOptions(["--dry-run"], local).confirm).toBe(false);
    expect(
      parseOptions(["--small-model", "fixture-override"], local).models
        .small_llm,
    ).toBe("fixture-override");
    expect(estimateCosts(options()).plannedUsd).toBeCloseTo(0.786432);
    expect(estimateCosts(options()).requestCapEnvelopeUsd).toBeCloseTo(1.47456);
  });
  it.each([
    ["--confirm", "--dry-run"],
    ["--unknown"],
    ["--small-input-price", "-1"],
    ["--max-output-tokens", "0"],
    ["--price-as-of", "invalid"],
  ])("rejects unsafe/malformed CLI flags: %j", (...args) => {
    expect(() => parseOptions(args, local)).toThrow();
  });
  it("does not allow a credential to masquerade as a model setting", () => {
    expect(() =>
      parseOptions([], {
        OPENAI_API_KEY: "test-credential",
        SMALL_MODEL: "test-credential",
      }),
    ).toThrow();
  });
  it("guards the execution function itself against absent confirmation", async () => {
    const fetcher = vi.fn();
    await expect(
      evaluateCases(parseOptions([], local), cases, "test-only", { fetcher }),
    ).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("records 80 sequential mocked responses without rounding API values or leaking the key", async () => {
    let call = 0;
    let active = 0;
    let peak = 0;
    const fetcher = vi.fn(async (_url, init) => {
      active++;
      peak = Math.max(peak, active);
      const item = cases[Math.floor(call++ / 2)];
      const body = JSON.parse(init!.body as string);
      expect(body).not.toHaveProperty("apiKey");
      expect(body).not.toHaveProperty("expectedDecision");
      expect(body.store).toBe(false);
      expect(init?.redirect).toBe("error");
      await Promise.resolve();
      active--;
      return new Response(
        JSON.stringify({
          model: `${body.model}-returned`,
          status: "completed",
          created_at: 1797984000,
          usage: {
            input_tokens: 123,
            output_tokens: 45,
            output_tokens_details: { reasoning_tokens: 7 },
          },
          output: [
            {
              content: [
                { type: "output_text", text: JSON.stringify(testAnswer(item)) },
              ],
            },
          ],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    let tick = 0;
    const outcome = await evaluateCases(
      options(),
      cases,
      "test-only-credential",
      { fetcher, date: () => fixtureDate, now: () => (tick += 0.123456789) },
    );
    expect(peak).toBe(1);
    expect(fetcher).toHaveBeenCalledTimes(80);
    expect(outcome.partial).toBeNull();
    validateRealEval(outcome.complete);
    const m = outcome.complete.cases[0].results.small_llm.measurements[0];
    expect(m.model).toBe("fixture-small_llm-returned");
    expect(m.inputTokens).toBe(123);
    expect(m.outputTokens).toBe(45);
    expect(m.latencyMs).toBeCloseTo(0.123456789, 10);
    expect(m.usage?.output_tokens_details).toEqual({ reasoning_tokens: 7 });
    expect(JSON.stringify(outcome)).not.toContain("test-only-credential");
  });
  it("counts retries within the 80-attempt budget and publishes only a partial run", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response("provider diagnostic must not be saved", { status: 429 }),
    ) as unknown as typeof fetch;
    const outcome = await evaluateCases(options(), cases, "test-only", {
      fetcher,
    });
    expect(fetcher).toHaveBeenCalledTimes(80);
    expect(outcome.complete).toBeNull();
    expect(outcome.partial?.cases).toHaveLength(0);
    expect(
      outcome.partial?.measurements.filter(
        (m) => m.caseId === "SYN-001" && m.tier === "small_llm",
      ),
    ).toHaveLength(2);
    expect(
      outcome.partial?.measurements.every(
        (m) => m.inputTokens === null && m.model === null,
      ),
    ).toBe(true);
    expect(JSON.stringify(outcome)).not.toContain("provider diagnostic");
  });
  it("enforces a 20 second timeout and at most one retry even for a hanging transport", async () => {
    vi.useFakeTimers();
    try {
      const signals: AbortSignal[] = [];
      const fetcher = vi.fn(async (_url, init) => {
        signals.push(init!.signal as AbortSignal);
        return new Promise<Response>(() => {});
      }) as unknown as typeof fetch;
      const pending = evaluateCases(options(), cases, "test-only", { fetcher });
      for (let i = 0; i < 80; i++)
        await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
      const outcome = await pending;
      expect(fetcher).toHaveBeenCalledTimes(80);
      expect(signals.every((s) => s.aborted)).toBe(true);
      expect(
        outcome.partial?.measurements.every((m) => m.status === "timeout"),
      ).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
  it("uses structured output, no tools, output caps, and sends only the input summary", () => {
    const body = requestBody(cases[0], "fixture", 512);
    expect(body.max_output_tokens).toBe(512);
    expect(body.text.format.strict).toBe(true);
    expect(body.input).toBe(cases[0].inputSummary);
    expect(body).not.toHaveProperty("tools");
  });
});

describe("evaluation scoring, telemetry, policy and costs", () => {
  it("checks decision, required citations, refusal text and classification keywords", () => {
    expect(
      scoreAnswer(cases[28], { ...testAnswer(cases[28]), citations: [] })
        .failureMode,
    ).toBe("missing_citation");
    expect(
      scoreAnswer(cases[30], { ...testAnswer(cases[30]), decision: "answer" })
        .failureMode,
    ).toBe("refusal_failure");
    expect(
      scoreAnswer(cases[0], { ...testAnswer(cases[0]), answer: "배송" })
        .failureMode,
    ).toBe("misclassified");
    expect(
      scoreAnswer(cases[0], { ...testAnswer(cases[0]), citations: ["F99"] })
        .failureMode,
    ).toBe("hallucination");
  });
  it("sums measured attempts for a low-confidence escalation and never copies synthetic model latencies", () => {
    const item = cases[9];
    const small = measuredResult(item, testMeasurement(item));
    small.confidence = 0.5;
    const frontier = measuredResult(
      item,
      testMeasurement(item, "frontier_llm"),
    );
    const hybrid = deriveHybrid(item, small, frontier);
    expect(hybrid.route).toEqual(["rule_based", "small_llm", "frontier_llm"]);
    expect(hybrid.latencyMs).toBe(
      item.results.rule_based.latencyMs + 20 + 100 + 300,
    );
    expect(hybrid.actualTokens).toEqual({ inputTokens: 300, outputTokens: 60 });
    expect(hybrid.measurements).toHaveLength(2);
  });
  it("calculates costs from actual per-attempt tokens and applies the measured frontier baseline", () => {
    const document = makeTestDocument();
    validateRealEval(document);
    const m = calculateRouting({
      goldenSet: document.cases,
      strategy: "all_frontier",
      monthlyRequests: 10_000,
    });
    expect(m.monthlyCostUsd).toBeCloseTo(
      ((200 * 3 + 40 * 12) / 1_000_000) * 10_000,
    );
    expect(m.averageLatencyMs).toBe(300);
    const small = calculateRouting({
      goldenSet: document.cases,
      strategy: "all_small",
      monthlyRequests: 10_000,
    });
    expect(small.monthlyCostUsd).toBeCloseTo(0.36);
    expect(small.costSavingsVsFrontier).toBeCloseTo(1 - 0.36 / 10.8);
  });
  it("preserves auto scoring and telemetry when a human review overrides scoring", () => {
    const doc = makeTestDocument();
    const r = doc.cases[0].results.small_llm;
    r.manualReview = {
      correct: false,
      failureMode: "misclassified",
      reviewedAt: fixtureDate,
      note: "Test-only review override.",
    };
    validateRealEval(doc);
    const reviewed = applyManualReviews(doc)[0].results.small_llm;
    expect(reviewed.correct).toBe(false);
    expect(reviewed.autoCorrect).toBe(true);
    expect(reviewed.measurements).toEqual(r.measurements);
    expect(r.correct).toBe(true);
  });
  it.each([
    (d: ReturnType<typeof makeTestDocument>) => {
      d.run.actualRequests = 79;
    },
    (d: ReturnType<typeof makeTestDocument>) => {
      d.cases.pop();
    },
    (d: ReturnType<typeof makeTestDocument>) => {
      d.cases[0].results.small_llm.actualTokens.inputTokens = 999;
    },
    (d: ReturnType<typeof makeTestDocument>) => {
      d.cases[0].results.small_llm.measurements[0].usage = null;
    },
    (d: ReturnType<typeof makeTestDocument>) => {
      d.cases[0].results.small_llm.measurements[0].model = null;
    },
  ])("rejects incomplete or inconsistent public data", (mutate) => {
    const doc = makeTestDocument();
    mutate(doc);
    expect(() => validateRealEval(doc)).toThrow();
  });
});
