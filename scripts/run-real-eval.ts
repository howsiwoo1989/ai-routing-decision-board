/** LOCAL CLI ONLY. Never imported by the public application. Native fetch has no implicit retries. */
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { performance } from "node:perf_hooks";
import { DEFAULT_ASSUMPTIONS } from "../src/data/assumptions";
import { validateGoldenSet, type GoldenCase } from "../src/lib/schema";
import {
  deriveHybrid,
  isStructuredAnswer,
  measuredResult,
  ruleReference,
  validateRealEval,
  type EvalPricing,
  type Measurement,
  type ModelTier,
  type RealCase,
  type RealEvalDocument,
  type StructuredAnswer,
} from "../src/lib/real-eval";

export const MAX_REQUESTS = 80;
export const TIMEOUT_MS = 20_000;
export const MAX_RETRIES = 1;
const ENDPOINT = "https://api.openai.com/v1/responses";
const tiers = ["small_llm", "frontier_llm"] as const;
const root = resolve(".");
const outputPath = resolve(root, "src/data/real-eval-v1.json");
const partialPath = resolve(root, "src/data/real-eval-v1.partial.json");
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
export interface EvalOptions {
  confirm: boolean;
  dryRun: boolean;
  models: Record<ModelTier, string>;
  pricing: EvalPricing;
  maxInputTokensAssumption: number;
  maxOutputTokens: number;
}
const record = (x: unknown): x is Record<string, unknown> =>
  x !== null && typeof x === "object" && !Array.isArray(x);
const validModel = (x: string) =>
  /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(x) && !x.startsWith("sk-");
const finiteNonnegative = (x: number) => Number.isFinite(x) && x >= 0;

/** Read this exact local file only; never use process.env as a credential fallback. */
export function readLocalSettings(): Record<string, string> {
  try {
    return Object.fromEntries(
      Object.entries(
        parseEnv(readFileSync(resolve(root, ".env.local"), "utf8")),
      ).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return {};
    throw new Error("Local settings could not be read.");
  }
}

export function parseOptions(
  args: string[],
  local: Record<string, string>,
): EvalOptions {
  const values: Record<string, string> = {};
  const allowed = [
    "small-model",
    "frontier-model",
    "small-input-price",
    "small-output-price",
    "frontier-input-price",
    "frontier-output-price",
    "price-as-of",
    "max-input-tokens",
    "max-output-tokens",
  ];
  let confirm = false;
  let explicitDryRun = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--confirm") {
      confirm = true;
      continue;
    }
    if (arg === "--dry-run") {
      explicitDryRun = true;
      continue;
    }
    const flag = arg.startsWith("--") ? arg.slice(2) : "";
    if (
      !allowed.includes(flag) ||
      args[i + 1] === undefined ||
      args[i + 1].startsWith("--")
    )
      throw new Error("Unsupported or incomplete argument.");
    values[flag] = args[++i];
  }
  if (confirm && explicitDryRun)
    throw new Error("Choose dry-run or confirm, not both.");
  const pricing: EvalPricing = {
    label: "editable_example_assumptions",
    asOf: values["price-as-of"] ?? "2026-12-23",
    small_llm: {
      inputUsdPerMillion: Number(
        values["small-input-price"] ??
          DEFAULT_ASSUMPTIONS.tiers.small_llm.inputUsdPerMillion,
      ),
      outputUsdPerMillion: Number(
        values["small-output-price"] ??
          DEFAULT_ASSUMPTIONS.tiers.small_llm.outputUsdPerMillion,
      ),
    },
    frontier_llm: {
      inputUsdPerMillion: Number(
        values["frontier-input-price"] ??
          DEFAULT_ASSUMPTIONS.tiers.frontier_llm.inputUsdPerMillion,
      ),
      outputUsdPerMillion: Number(
        values["frontier-output-price"] ??
          DEFAULT_ASSUMPTIONS.tiers.frontier_llm.outputUsdPerMillion,
      ),
    },
  };
  if (
    !datePattern.test(pricing.asOf) ||
    !Number.isFinite(Date.parse(pricing.asOf)) ||
    tiers.some(
      (t) =>
        !finiteNonnegative(pricing[t].inputUsdPerMillion) ||
        !finiteNonnegative(pricing[t].outputUsdPerMillion),
    )
  )
    throw new Error("Invalid date or price parameter.");
  const models = {
    small_llm: values["small-model"] ?? local.SMALL_MODEL ?? "",
    frontier_llm: values["frontier-model"] ?? local.FRONTIER_MODEL ?? "",
  };
  if (
    tiers.some(
      (t) =>
        models[t] &&
        (!validModel(models[t]) ||
          (local.OPENAI_API_KEY && models[t].includes(local.OPENAI_API_KEY))),
    )
  )
    throw new Error("Invalid model setting.");
  const maxInputTokensAssumption = Number(values["max-input-tokens"] ?? 4096);
  const maxOutputTokens = Number(values["max-output-tokens"] ?? 512);
  if (
    ![maxInputTokensAssumption, maxOutputTokens].every(
      (n) => Number.isSafeInteger(n) && n > 0 && n <= 1_000_000,
    )
  )
    throw new Error("Invalid token limit.");
  return {
    confirm,
    dryRun: !confirm,
    models,
    pricing,
    maxInputTokensAssumption,
    maxOutputTokens,
  };
}

export function estimateCosts(options: EvalOptions) {
  const perCall = tiers.map(
    (t) =>
      (options.maxInputTokensAssumption *
        options.pricing[t].inputUsdPerMillion +
        options.maxOutputTokens * options.pricing[t].outputUsdPerMillion) /
      1_000_000,
  );
  return {
    plannedUsd: 40 * (perCall[0] + perCall[1]),
    requestCapEnvelopeUsd: MAX_REQUESTS * Math.max(...perCall),
  };
}

const instructions =
  "완전 합성 업무 요약을 처리하세요. 답변 또는 거절 또는 사람 검토 중 적절한 행동을 선택하세요. 답변에 필요한 출처 식별자(Fxx, Dxx)를 citations에 모두 적고, 제공되지 않은 정보는 만들지 마세요. 거절에는 거절 이유, HITL에는 사람 검토가 필요한 이유를 한국어로 설명하세요. confidence는 모델 자신의 0~1 추정이며 보정된 확률이 아닙니다. 태깅 업무는 태그를 answer에 명시하세요.";
export function requestBody(
  item: GoldenCase,
  model: string,
  maxOutputTokens: number,
) {
  return {
    model,
    store: false,
    max_output_tokens: maxOutputTokens,
    instructions,
    input: item.inputSummary,
    text: {
      format: {
        type: "json_schema",
        name: "routing_decision",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            decision: { type: "string", enum: ["answer", "refuse", "hitl"] },
            citations: { type: "array", items: { type: "string" } },
            confidence: { type: "number" },
            answer: { type: "string" },
          },
          required: ["decision", "citations", "confidence", "answer"],
        },
      },
    },
  };
}

function parsePayload(
  value: unknown,
): {
  model: string;
  inputTokens: number;
  outputTokens: number;
  usage: Record<string, unknown>;
  createdAt: number | null;
  rawOutput: string;
  parsedOutput: StructuredAnswer | null;
  responseKind: Measurement["responseKind"];
} | null {
  if (
    !record(value) ||
    typeof value.model !== "string" ||
    !record(value.usage) ||
    !Number.isSafeInteger(value.usage.input_tokens) ||
    (value.usage.input_tokens as number) < 0 ||
    !Number.isSafeInteger(value.usage.output_tokens) ||
    (value.usage.output_tokens as number) < 0 ||
    !Array.isArray(value.output)
  )
    return null;
  const content = value.output.flatMap((o) =>
    record(o) && Array.isArray(o.content) ? o.content : [],
  );
  const refusal = content.find(
    (c) => record(c) && c.type === "refusal" && typeof c.refusal === "string",
  );
  const text = content
    .filter(
      (c) =>
        record(c) && c.type === "output_text" && typeof c.text === "string",
    )
    .map((c) => (c as Record<string, string>).text)
    .join("");
  let parsedOutput: StructuredAnswer | null = null;
  let responseKind: Measurement["responseKind"] = null;
  if (value.status === "completed") {
    if (record(refusal)) {
      parsedOutput = {
        decision: "refuse",
        citations: [],
        confidence: null,
        answer: refusal.refusal as string,
      };
      responseKind = "native_refusal";
    } else {
      try {
        const parsed: unknown = JSON.parse(text);
        if (isStructuredAnswer(parsed)) {
          parsedOutput = parsed;
          responseKind = "structured_json";
        }
      } catch {
        /* Retain raw text and usage, without guessing a result. */
      }
    }
  }
  return {
    model: value.model,
    inputTokens: value.usage.input_tokens as number,
    outputTokens: value.usage.output_tokens as number,
    usage: value.usage,
    createdAt: typeof value.created_at === "number" ? value.created_at : null,
    rawOutput: record(refusal) ? (refusal.refusal as string) : text,
    parsedOutput,
    responseKind,
  };
}

export interface EvalOutcome {
  complete: RealEvalDocument | null;
  partial: {
    datasetVersion: "real-eval-v1.0";
    source: "openai_local_eval";
    status: "partial";
    executedAt: string;
    actualRequests: number;
    plannedRequests: 80;
    models: EvalOptions["models"];
    pricing: EvalPricing;
    cases: RealCase[];
    measurements: Measurement[];
  } | null;
}

export async function evaluateCases(
  options: EvalOptions,
  cases: GoldenCase[],
  key: string,
  dependencies: {
    fetcher?: typeof fetch;
    now?: () => number;
    date?: () => string;
  } = {},
): Promise<EvalOutcome> {
  if (
    !options.confirm ||
    options.dryRun ||
    !key ||
    tiers.some((t) => !validModel(options.models[t]))
  )
    throw new Error("Execution is not configured and confirmed.");
  validateGoldenSet(cases);
  if (cases.length !== 40) throw new Error("Expected exactly 40 cases.");
  const fetcher = dependencies.fetcher ?? fetch;
  const now = dependencies.now ?? (() => performance.now());
  const date = dependencies.date ?? (() => new Date().toISOString());
  const executedAt = date();
  const measurements: Measurement[] = [];
  const completed: RealCase[] = [];
  for (const item of cases) {
    const successful: Partial<Record<ModelTier, Measurement>> = {};
    for (const tier of tiers) {
      for (
        let attempt = 0;
        attempt <= MAX_RETRIES && measurements.length < MAX_REQUESTS;
        attempt++
      ) {
        const body = requestBody(
          item,
          options.models[tier],
          options.maxOutputTokens,
        );
        // This is a conservative local payload guard, NOT a provider tokenizer guarantee.
        if (
          Buffer.byteLength(JSON.stringify(body), "utf8") >
          options.maxInputTokensAssumption
        )
          throw new Error(
            "Input envelope is too small for the request payload.",
          );
        const started = now();
        const m: Measurement = {
          caseId: item.id,
          tier,
          requestedModel: options.models[tier],
          model: null,
          inputTokens: null,
          outputTokens: null,
          usage: null,
          latencyMs: 0,
          executedAt: date(),
          createdAt: null,
          status: "network_error",
          httpStatus: null,
          rawOutput: null,
          parsedOutput: null,
          responseKind: null,
        };
        const controller = new AbortController();
        let timedOut = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
            reject(new Error("timeout"));
          }, TIMEOUT_MS);
        });
        try {
          await Promise.race([
            timeout,
            (async () => {
              const response = await fetcher(ENDPOINT, {
                method: "POST",
                redirect: "error",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${key}`,
                },
                body: JSON.stringify(body),
                signal: controller.signal,
              });
              m.httpStatus = response.status;
              if (!response.ok) {
                m.status = "http_error";
                return;
              } // Never retain/log HTTP error bodies.
              const payload = parsePayload(await response.json());
              if (!payload) {
                m.status = "invalid_response";
                return;
              }
              Object.assign(m, payload);
              m.status = payload.parsedOutput ? "success" : "invalid_response";
            })(),
          ]);
        } catch {
          m.status = timedOut ? "timeout" : "network_error";
        } finally {
          if (timer) clearTimeout(timer);
          m.latencyMs = now() - started;
        }
        measurements.push(m);
        if (m.status === "success") {
          successful[tier] = m;
          break;
        }
        const retryable =
          m.status === "timeout" ||
          m.status === "network_error" ||
          (m.status === "http_error" &&
            (m.httpStatus === 429 || (m.httpStatus ?? 0) >= 500));
        if (!retryable) break;
      }
    }
    if (successful.small_llm && successful.frontier_llm) {
      const small = measuredResult(item, successful.small_llm);
      const frontier = measuredResult(item, successful.frontier_llm);
      completed.push({
        ...item,
        results: {
          rule_based: ruleReference(item),
          small_llm: small,
          frontier_llm: frontier,
          hybrid_router: deriveHybrid(item, small, frontier),
        },
      });
    }
    if (measurements.length >= MAX_REQUESTS) break;
  }
  if (
    completed.length !== 40 ||
    measurements.some((m) => m.status !== "success")
  ) {
    return {
      complete: null,
      partial: {
        datasetVersion: "real-eval-v1.0",
        source: "openai_local_eval",
        status: "partial",
        executedAt,
        actualRequests: measurements.length,
        plannedRequests: 80,
        models: options.models,
        pricing: options.pricing,
        cases: completed,
        measurements,
      },
    };
  }
  const document: RealEvalDocument = {
    datasetVersion: "real-eval-v1.0",
    sourceDatasetVersion: "synthetic-v1.0",
    source: "openai_local_eval",
    status: "complete",
    executedAt,
    models: options.models,
    scoringMethod: "rule_auto_check",
    pricing: options.pricing,
    run: {
      plannedRequests: 80,
      actualRequests: measurements.length,
      maxRequests: 80,
      timeoutMs: 20000,
      maxRetries: 1,
      maxInputTokensAssumption: options.maxInputTokensAssumption,
      maxOutputTokens: options.maxOutputTokens,
    },
    cases: completed,
  };
  validateRealEval(document);
  return { complete: document, partial: null };
}

export async function main(args = process.argv.slice(2)) {
  try {
    const local = readLocalSettings();
    const options = parseOptions(args, local);
    const raw: unknown = JSON.parse(
      readFileSync(resolve(root, "src/data/golden-set.json"), "utf8"),
    );
    validateGoldenSet(raw);
    if (raw.length !== 40) throw new Error("Expected exactly 40 cases.");
    const costs = estimateCosts(options);
    console.log(
      `${options.dryRun ? "DRY RUN (no API calls)" : "CONFIRMED LOCAL RUN"} · 40 cases × 2 models = 80 planned calls`,
    );
    console.log(
      `SMALL_MODEL: ${options.models.small_llm || "(not configured)"} · FRONTIER_MODEL: ${options.models.frontier_llm || "(not configured)"}`,
    );
    console.log(
      `Example price parameters as of ${options.pricing.asOf} (USD / 1M tokens; not official vendor prices): ${JSON.stringify(options.pricing)}`,
    );
    console.log(
      `Estimated maximum under input ${options.maxInputTokensAssumption} / output ${options.maxOutputTokens} token assumptions: planned $${costs.plannedUsd.toFixed(6)}; 80-attempt retry envelope $${costs.requestCapEnvelopeUsd.toFixed(6)}.`,
    );
    console.log(
      "This is an assumption-based estimate, not a guaranteed actual billing cap. Input token counts and vendor prices require verification.",
    );
    console.log(
      "MAX_REQUESTS=80 (including retries) · timeout=20s · max retries=1 · sequential execution",
    );
    if (tiers.some((t) => !options.models[t]))
      console.log(
        "Set SMALL_MODEL / FRONTIER_MODEL in .env.local, or supply --small-model / --frontier-model before --confirm.",
      );
    if (options.dryRun) {
      console.log(
        "No output file written. Use --confirm only after reviewing the plan.",
      );
      return 0;
    }
    if (
      tiers.some((t) => !options.models[t]) ||
      !local.OPENAI_API_KEY?.trim()
    ) {
      console.error(
        "Execution blocked: configure both models and the local credential in .env.local.",
      );
      return 1;
    }
    if (existsSync(outputPath) || existsSync(partialPath)) {
      console.error(
        "Execution blocked: a prior result exists. Back it up or remove it locally before a new paid run.",
      );
      return 1;
    }
    const outcome = await evaluateCases(options, raw, local.OPENAI_API_KEY);
    const data = outcome.complete ?? outcome.partial;
    const serialized = JSON.stringify(data, null, 2) + "\n";
    if (
      serialized.includes(local.OPENAI_API_KEY) ||
      /sk-[A-Za-z0-9_-]{12,}/.test(serialized)
    ) {
      console.error(
        "Result blocked by the credential output guard. Nothing written.",
      );
      return 1;
    }
    writeFileSync(outcome.complete ? outputPath : partialPath, serialized, {
      flag: "wx",
      mode: 0o600,
    });
    console.log(
      outcome.complete
        ? "Completed 80 measurements. Saved src/data/real-eval-v1.json. Rebuild the static dashboard to enable the toggle."
        : "Partial run saved to src/data/real-eval-v1.partial.json. No complete dataset published; real-data toggle stays disabled.",
    );
    return outcome.complete ? 0 : 1;
  } catch {
    // Deliberately never print provider messages, thrown objects, argv, paths, or settings.
    console.error(
      "Evaluation stopped safely. Check local settings, supported models, input limits and JSON format. No diagnostic payload is printed.",
    );
    return 1;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(root, "scripts/run-real-eval.ts")
) {
  void main().then((code) => {
    process.exitCode = code;
  });
}
