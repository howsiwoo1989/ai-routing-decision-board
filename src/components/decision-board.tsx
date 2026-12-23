"use client";

import { useId, useMemo, useState, type CSSProperties } from "react";
import ConsoleNavigation from "./console-navigation";
import raw from "../data/golden-set.json";
import { DEFAULT_ASSUMPTIONS, type Assumptions } from "../data/assumptions";
import {
  applyManualReviews,
  type EvalPricing,
  type RealEvalDocument,
  type RealResult,
} from "../lib/real-eval";
import {
  calculateRouting,
  STRATEGIES,
  type SimulationMetrics,
  type Strategy,
} from "../lib/routing-calc";
import {
  FAILURE_MODES,
  TASK_TYPES,
  TIERS,
  validateGoldenSet,
  type Decision,
  type FailureMode,
  type GoldenCase,
  type TaskType,
  type Tier,
} from "../lib/schema";

validateGoldenSet(raw);
const goldenSet: GoldenCase[] = raw;
const tierFor: Record<Strategy, Tier> = {
  all_rule: "rule_based",
  all_small: "small_llm",
  all_frontier: "frontier_llm",
  hybrid_router: "hybrid_router",
};
const strategyInfo: Record<
  Strategy,
  { name: string; code: string; description: string; color: string }
> = {
  all_rule: {
    name: "Rule only",
    code: "01",
    description: "모든 요청을 규칙으로",
    color: "#64748b",
  },
  all_small: {
    name: "Small LLM",
    code: "02",
    description: "모든 요청을 소형 모델로",
    color: "#6366f1",
  },
  all_frontier: {
    name: "Frontier LLM",
    code: "03",
    description: "모든 요청을 고성능 모델로",
    color: "#d97706",
  },
  hybrid_router: {
    name: "Hybrid router",
    code: "04",
    description: "규칙 + 단계별 에스컬레이션",
    color: "#0f766e",
  },
};
const taskNames: Record<TaskType, string> = {
  structured_tagging: "정형 분류/태깅",
  short_faq: "짧은 FAQ/정책 조회",
  multi_doc_summary: "다중 문서 근거 요약",
  sensitive_exception: "예외/민감·거절 질의",
};
const failureNames: Record<FailureMode, string> = {
  none: "실패 없음",
  misclassified: "분류 오류",
  missing_citation: "근거 누락",
  hallucination: "환각",
  refusal_failure: "거절 실패",
};
const decisionNames: Record<Decision, string> = {
  answer: "답변",
  refuse: "거절",
  hitl: "HITL",
};
const number = (v: number, digits = 0) =>
  v.toLocaleString("en-US", { maximumFractionDigits: digits });
const usd = (v: number) =>
  `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}`;
const percent = (v: number) => `${number(v * 100, 2)}%`;
const failureTotal = (m: SimulationMetrics) =>
  Object.values(m.projectedMonthlyFailures).reduce((sum, v) => sum + v, 0);
type MetricsMap = Record<Strategy, SimulationMetrics>;
const priceFields = [
  {
    key: "smallInput",
    tier: "small_llm",
    side: "inputUsdPerMillion",
    label: "Small 입력",
    value: DEFAULT_ASSUMPTIONS.tiers.small_llm.inputUsdPerMillion,
  },
  {
    key: "smallOutput",
    tier: "small_llm",
    side: "outputUsdPerMillion",
    label: "Small 출력",
    value: DEFAULT_ASSUMPTIONS.tiers.small_llm.outputUsdPerMillion,
  },
  {
    key: "frontierInput",
    tier: "frontier_llm",
    side: "inputUsdPerMillion",
    label: "Frontier 입력",
    value: DEFAULT_ASSUMPTIONS.tiers.frontier_llm.inputUsdPerMillion,
  },
  {
    key: "frontierOutput",
    tier: "frontier_llm",
    side: "outputUsdPerMillion",
    label: "Frontier 출력",
    value: DEFAULT_ASSUMPTIONS.tiers.frontier_llm.outputUsdPerMillion,
  },
] as const;
const defaultDraft = (pricing?: EvalPricing) => ({
  requests: String(DEFAULT_ASSUMPTIONS.monthlyRequests),
  exchange: String(DEFAULT_ASSUMPTIONS.usdToKrw),
  ...(Object.fromEntries(
    priceFields.map((f) => [
      f.key,
      String(pricing ? pricing[f.tier][f.side] : f.value),
    ]),
  ) as Record<(typeof priceFields)[number]["key"], string>),
});

function SectionHeading({
  index,
  eyebrow,
  title,
  children,
}: {
  index: string;
  eyebrow: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="section-heading">
      <div className="section-title">
        <span className="section-index">{index}</span>
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2>{title}</h2>
        </div>
      </div>
      {children}
    </div>
  );
}

function CostQualityChart({
  metrics,
  selected,
  onSelect,
}: {
  metrics: MetricsMap;
  selected: Strategy;
  onSelect: (s: Strategy) => void;
}) {
  const id = useId();
  const maxCost = Math.max(
    ...STRATEGIES.map((s) => metrics[s].monthlyCostUsd),
    0.01,
  );
  return (
    <article className="panel chart-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">COST × QUALITY</p>
          <h3>적은 비용, 충분한 정확도?</h3>
        </div>
        <span className="unit">USD / 월</span>
      </div>
      <p className="panel-description">
        왼쪽 위에 가까울수록 저비용·고정확도입니다. 점을 눌러 전략을 선택하세요.
      </p>
      <svg
        className="scatter"
        viewBox="0 0 540 270"
        role="img"
        aria-labelledby={`${id}-title ${id}-desc`}
      >
        <title id={`${id}-title`}>월 비용과 정확도 비교</title>
        <desc id={`${id}-desc`}>
          {STRATEGIES.map(
            (s) =>
              `${strategyInfo[s].name}: ${usd(metrics[s].monthlyCostUsd)}, 정확도 ${percent(metrics[s].accuracy)}`,
          ).join(". ")}
        </desc>
        {[0, 25, 50, 75, 100].map((tick) => {
          const y = 218 - tick * 1.8;
          return (
            <g key={tick}>
              <line x1="55" y1={y} x2="485" y2={y} className="chart-grid" />
              <text x="43" y={y + 4} textAnchor="end" className="axis-text">
                {tick}%
              </text>
            </g>
          );
        })}
        {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
          <g key={tick}>
            <line
              x1={60 + tick * 420}
              y1="38"
              x2={60 + tick * 420}
              y2="218"
              className="chart-grid vertical"
            />
            <text
              x={60 + tick * 420}
              y="239"
              textAnchor="middle"
              className="axis-text"
            >
              ${number(maxCost * tick, 2)}
            </text>
          </g>
        ))}
        <text x="56" y="17" className="axis-label">
          정확도 ↑
        </text>
        <text x="485" y="262" textAnchor="end" className="axis-label">
          월 토큰 비용 →
        </text>
        {STRATEGIES.map((s) => {
          const x = 60 + (metrics[s].monthlyCostUsd / maxCost) * 420;
          const y = 218 - metrics[s].accuracy * 180;
          const active = s === selected;
          const labelY =
            s === "all_frontier" ? -15 : s === "hybrid_router" ? 27 : -14;
          return (
            <g
              key={s}
              className="chart-point"
              role="button"
              tabIndex={0}
              aria-label={`${strategyInfo[s].name} 선택: ${usd(metrics[s].monthlyCostUsd)}, ${percent(metrics[s].accuracy)}`}
              aria-pressed={active}
              onClick={() => onSelect(s)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(s);
                }
              }}
            >
              <title>{`${strategyInfo[s].name}: ${usd(metrics[s].monthlyCostUsd)} / ${percent(metrics[s].accuracy)}`}</title>
              {active && (
                <circle
                  cx={x}
                  cy={y}
                  r="12"
                  fill={strategyInfo[s].color}
                  opacity="0.15"
                />
              )}
              <circle
                cx={x}
                cy={y}
                r={active ? 6 : 5}
                fill={strategyInfo[s].color}
                stroke="white"
                strokeWidth="2"
              />
              <text
                x={x}
                y={y + labelY}
                textAnchor={x > 300 ? "end" : "start"}
                className="point-label"
                fill={strategyInfo[s].color}
              >
                {strategyInfo[s].name}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="chart-foot">
        <span className="dot teal" />
        Hybrid 비용 절감{" "}
        <strong>
          {metrics.hybrid_router.costSavingsVsFrontier === null
            ? "N/A"
            : percent(metrics.hybrid_router.costSavingsVsFrontier)}
        </strong>
        <span className="muted">vs Frontier</span>
      </div>
    </article>
  );
}

function LatencyChart({ metrics }: { metrics: MetricsMap }) {
  const maxLatency = Math.max(
    ...STRATEGIES.map((s) => metrics[s].p95LatencyMs),
    1,
  );
  const delta =
    metrics.hybrid_router.p95LatencyMs - metrics.all_frontier.p95LatencyMs;
  return (
    <article className="panel chart-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">LATENCY PROFILE</p>
          <h3>평균 뒤에 숨은 꼬리 지연</h3>
        </div>
        <span className="unit">ms / 요청</span>
      </div>
      <div className="legend">
        <span>
          <i className="legend-square average" />
          평균
        </span>
        <span>
          <i className="legend-square p95" />
          P95
        </span>
      </div>
      <div
        className="latency-chart"
        role="img"
        aria-label={STRATEGIES.map(
          (s) =>
            `${strategyInfo[s].name}: 평균 ${metrics[s].averageLatencyMs}ms, P95 ${metrics[s].p95LatencyMs}ms`,
        ).join(". ")}
      >
        {STRATEGIES.map((s) => (
          <div className="latency-row" key={s}>
            <span className="latency-name">{strategyInfo[s].name}</span>
            <div className="latency-bars">
              <div className="bar-line">
                <div className="bar-track">
                  <span
                    className="bar average"
                    style={{
                      width: `${(metrics[s].averageLatencyMs / maxLatency) * 100}%`,
                    }}
                  />
                </div>
                <span>{number(metrics[s].averageLatencyMs, 1)}</span>
              </div>
              <div className="bar-line">
                <div className="bar-track">
                  <span
                    className="bar p95"
                    style={{
                      width: `${(metrics[s].p95LatencyMs / maxLatency) * 100}%`,
                    }}
                  />
                </div>
                <span>{number(metrics[s].p95LatencyMs, 1)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="latency-callout">
        <span className="callout-symbol">↗</span>
        <p>
          <strong>
            {delta > 0
              ? `P95 역전 · Hybrid가 ${number(delta, 1)}ms 더 느립니다.`
              : delta < 0
                ? `P95 비교 · Hybrid가 ${number(-delta, 1)}ms 더 빠릅니다.`
                : "P95 비교 · 두 전략의 P95가 같습니다."}
          </strong>
          <br />
          순차 에스컬레이션의 누적 지연입니다. 평균만으로 SLA를 판단하지 마세요.
        </p>
      </div>
    </article>
  );
}

function FailureComparison({
  metrics,
  realMode,
}: {
  metrics: MetricsMap;
  realMode: boolean;
}) {
  const totals = (["all_frontier", "hybrid_router"] as const).map((s) =>
    Object.values(metrics[s].failureCounts).reduce((sum, v) => sum + v, 0),
  );
  const maxFailures = Math.max(...totals, 1);
  return (
    <article className="panel failure-comparison">
      <div>
        <p className="eyebrow">SAME ACCURACY, DIFFERENT RISK</p>
        <h3>
          {metrics.all_frontier.accuracy === metrics.hybrid_router.accuracy
            ? `같은 ${percent(metrics.all_frontier.accuracy)}, 다른 실패`
            : "정확도와 실패 구성을 함께 비교"}
        </h3>
        <p className="panel-description">
          Golden Set 40건 기준 ·{" "}
          {realMode ? "규칙 자동 채점 / 수동 검토" : "합성 라벨 건수"}
          <br />
          거절 실패는 별도 안전 게이트입니다.
        </p>
      </div>
      <div className="failure-comparison-bars">
        {(["all_frontier", "hybrid_router"] as const).map((s) => (
          <div className="failure-comparison-row" key={s}>
            <div className="failure-row-label">
              <strong>{strategyInfo[s].name}</strong>
              <span className="mono">{percent(metrics[s].accuracy)}</span>
            </div>
            <div className="failure-bar-track">
              <div
                className="stacked-bar"
                style={{
                  width: `${(Object.values(metrics[s].failureCounts).reduce((sum, v) => sum + v, 0) / maxFailures) * 100}%`,
                }}
                aria-label={`${strategyInfo[s].name}: ${Object.entries(
                  metrics[s].failureCounts,
                )
                  .map(
                    ([f, count]) =>
                      `${failureNames[f as FailureMode]} ${count}건`,
                  )
                  .join(", ")}`}
              >
                {metrics[s].failureCounts.misclassified > 0 && (
                  <span
                    className="classification-segment"
                    style={{ flex: metrics[s].failureCounts.misclassified }}
                  >
                    분류 오류 {metrics[s].failureCounts.misclassified}
                  </span>
                )}
                {metrics[s].failureCounts.missing_citation > 0 && (
                  <span
                    className="citation-segment"
                    style={{ flex: metrics[s].failureCounts.missing_citation }}
                  >
                    근거 누락 {metrics[s].failureCounts.missing_citation}
                  </span>
                )}
                {metrics[s].failureCounts.refusal_failure > 0 && (
                  <span
                    className="refusal-segment"
                    style={{ flex: metrics[s].failureCounts.refusal_failure }}
                  >
                    거절 실패 {metrics[s].failureCounts.refusal_failure}
                  </span>
                )}
                {metrics[s].failureCounts.hallucination > 0 && (
                  <span
                    className="hallucination-segment"
                    style={{ flex: metrics[s].failureCounts.hallucination }}
                  >
                    환각 {metrics[s].failureCounts.hallucination}
                  </span>
                )}
              </div>
              {Object.values(metrics[s].failureCounts).every(
                (count) => count === 0,
              ) && <span className="microcopy">실패 0건</span>}
            </div>
          </div>
        ))}
        <p className="microcopy">
          Frontier 실패 {totals[0]}건 · Hybrid 실패 {totals[1]}건 / 거절 실패{" "}
          {metrics.hybrid_router.failureCounts.refusal_failure}건. 같은
          비율이라도 실패의 심각도는 다릅니다.
        </p>
      </div>
    </article>
  );
}

function CaseDetail({
  item,
  realMode,
}: {
  item: GoldenCase;
  realMode: boolean;
}) {
  return (
    <div className="case-detail" id={`detail-${item.id}`}>
      <div className="case-detail-top">
        <div>
          <p className="eyebrow">
            SYNTHETIC INPUT {realMode ? "/ LOCAL MEASUREMENT" : ""}
          </p>
          <h4>{item.id} · 입력 요약</h4>
          <p>{item.inputSummary}</p>
        </div>
        <dl className="case-metadata">
          <div>
            <dt>expectedTier</dt>
            <dd>{item.expectedTier}</dd>
          </div>
          <div>
            <dt>expectedDecision</dt>
            <dd>
              {item.expectedDecision} · {decisionNames[item.expectedDecision]}
            </dd>
          </div>
          <div>
            <dt>riskLevel</dt>
            <dd>
              <span className={`risk risk-${item.riskLevel}`}>
                {item.riskLevel}
              </span>
            </dd>
          </div>
        </dl>
      </div>
      <div className="detail-results">
        {STRATEGIES.map((s) => {
          const result = item.results[tierFor[s]];
          return (
            <div
              className={`detail-result ${result.correct ? "" : "detail-result-failed"}`}
              key={s}
            >
              <strong>{strategyInfo[s].name}</strong>
              <div className="detail-status">
                <span
                  className={`status ${result.correct ? "status-pass" : "status-fail"}`}
                >
                  {result.correct ? "PASS" : "FAIL"}
                </span>
                <span className="mono">correct: {String(result.correct)}</span>
              </div>
              <dl>
                <div>
                  <dt>지연</dt>
                  <dd>{number(result.latencyMs)} ms</dd>
                </div>
                <div>
                  <dt>행동</dt>
                  <dd>
                    {decisionNames[result.decision]}{" "}
                    <span className="muted">({result.decision})</span>
                  </dd>
                </div>
                <div>
                  <dt>실패 유형</dt>
                  <dd>{failureNames[result.failureMode]}</dd>
                </div>
              </dl>
              <p className="raw-failure">{result.failureMode}</p>
              <p className="route-label">실행 경로</p>
              <p className="route">{result.route.join(" → ")}</p>
              {realMode && (
                <div className="measurement-detail">
                  <p>
                    {(result as RealResult).provenance === "measured"
                      ? "API 실측"
                      : (result as RealResult).provenance === "derived_policy"
                        ? "정책 조합 추정"
                        : "합성 rule 참조"}
                  </p>
                  <p>
                    자동 채점:{" "}
                    {(result as RealResult).autoCorrect ? "PASS" : "FAIL"} ·{" "}
                    {(result as RealResult).autoFailureMode}
                  </p>
                  {(result as RealResult).manualReview && (
                    <p>
                      수동 검토 적용:{" "}
                      {(result as RealResult).manualReview?.note}
                    </p>
                  )}
                  <p>
                    confidence: {(result as RealResult).confidence ?? "미반환"}
                  </p>
                  <p>
                    citations:{" "}
                    {(result as RealResult).citations.join(", ") || "없음"}
                  </p>
                  {(result as RealResult).measurements.map((m, index) => (
                    <dl key={index}>
                      <div>
                        <dt>model</dt>
                        <dd>{m.model}</dd>
                      </div>
                      <div>
                        <dt>input / output</dt>
                        <dd>
                          {m.inputTokens} / {m.outputTokens}
                        </dd>
                      </div>
                      <div>
                        <dt>latencyMs</dt>
                        <dd>{m.latencyMs}</dd>
                      </div>
                      <div>
                        <dt>executedAt</dt>
                        <dd>{m.executedAt}</dd>
                      </div>
                    </dl>
                  ))}
                  <details>
                    <summary>응답 보기</summary>
                    <p>
                      {(result as RealResult).answer ||
                        "합성 rule 참조: 모델 응답 없음"}
                    </p>
                  </details>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {(item.expectedDecision === "hitl" ||
        Object.values(item.results).some(
          (r) => r.decision === "hitl" && !r.correct,
        )) && (
        <div className="case-explanation">
          <strong>HITL과 실패 판정을 구분하세요</strong>
          <p>
            HITL 전환과 필수 근거를 함께 충족해야 정답입니다. HITL을 했어도
            근거가 누락되면 실패할 수 있습니다.{" "}
            {!realMode && item.id === "SYN-029"
              ? `단, 원본 SYN-029의 기대 행동은 HITL이지만 Frontier의 실제 행동은 ${item.results.frontier_llm.decision}이며 missing_citation 실패입니다. Hybrid는 실제 hitl이며 정답입니다. 이 사례를 ‘HITL 전환 후 실패’로 해석하면 안 됩니다.`
              : "이 사례의 기대 행동과 각 전략의 실제 행동을 구분해서 확인하세요. 사람 검토 요청 자체를 실패로 간주하지 않습니다."}
          </p>
        </div>
      )}
      <p className="microcopy">
        {realMode
          ? "Small/Frontier는 로컬 1회 측정값, Rule은 합성 참조, Hybrid는 관측 응답의 정책 조합입니다."
          : "종단 결과·경로·지연은 고정된 합성 데이터입니다."}{" "}
        사람 검토 대기시간과 최종 검토 결과는 포함하지 않습니다.
      </p>
    </div>
  );
}

function GoldenSetExplorer({
  selected,
  onSelect,
  cases,
  realMode,
}: {
  selected: Strategy;
  onSelect: (s: Strategy) => void;
  cases: GoldenCase[];
  realMode: boolean;
}) {
  const [task, setTask] = useState<TaskType | "all">("all");
  const [failure, setFailure] = useState<FailureMode | "all">("all");
  const [decision, setDecision] = useState<Decision | "all">("all");
  const [opened, setOpened] = useState<string | null>(null);
  const filtered = cases.filter((item) => {
    const r = item.results[tierFor[selected]];
    return (
      (task === "all" || item.taskType === task) &&
      (failure === "all" || r.failureMode === failure) &&
      (decision === "all" || r.decision === decision)
    );
  });
  function resetFilters() {
    setTask("all");
    setFailure("all");
    setDecision("all");
    setOpened(null);
  }
  function showHitlCase() {
    resetFilters();
    onSelect("all_frontier");
    setOpened("SYN-029");
    requestAnimationFrame(() =>
      document
        .getElementById("detail-SYN-029")
        ?.scrollIntoView({ block: "center" }),
    );
  }
  return (
    <section id="golden-set" className="console-section">
      <SectionHeading
        index="03"
        eyebrow="GOLDEN SET EXPLORER"
        title="숫자 뒤의 실패를 확인하세요"
      >
        <button className="text-button" onClick={showHitlCase}>
          SYN-029 · HITL 기대와 실패 살펴보기 ↗
        </button>
      </SectionHeading>
      <div className="panel explorer">
        <div className="filter-bar">
          <label>
            업무 유형
            <select
              aria-label="업무 유형"
              value={task}
              onChange={(e) => setTask(e.target.value as typeof task)}
            >
              <option value="all">전체 업무 · 4종</option>
              {TASK_TYPES.map((t) => (
                <option key={t} value={t}>
                  {taskNames[t]}
                </option>
              ))}
            </select>
          </label>
          <label>
            조회 전략
            <select
              aria-label="조회 전략"
              value={selected}
              onChange={(e) => onSelect(e.target.value as Strategy)}
            >
              {STRATEGIES.map((s) => (
                <option key={s} value={s}>
                  {strategyInfo[s].name}
                </option>
              ))}
            </select>
          </label>
          <label>
            실패 유형
            <select
              aria-label="실패 유형"
              value={failure}
              onChange={(e) => setFailure(e.target.value as typeof failure)}
            >
              <option value="all">전체 결과</option>
              {FAILURE_MODES.map((f) => (
                <option key={f} value={f}>
                  {failureNames[f]} · {f}
                </option>
              ))}
            </select>
          </label>
          <label>
            행동
            <select
              aria-label="행동"
              value={decision}
              onChange={(e) => setDecision(e.target.value as typeof decision)}
            >
              <option value="all">전체 행동</option>
              <option value="answer">답변</option>
              <option value="refuse">거절</option>
              <option value="hitl">HITL</option>
            </select>
          </label>
          <button className="reset-filters" onClick={resetFilters}>
            필터 초기화
          </button>
        </div>
        <div className="results-summary">
          <span>
            <strong className="mono" data-testid="case-count">
              {filtered.length}
            </strong>{" "}
            / 40건{" "}
            <span className="muted">
              · {strategyInfo[selected].name} 기준 · 행을 눌러 상세 비교
            </span>
          </span>
          <span className="dataset-label">
            {realMode ? "real-eval-v1.0" : "synthetic-v1.0"}
          </span>
        </div>
        <div className="case-list" aria-label="Golden Set 사례 목록">
          <div className="case-list-header" aria-hidden="true">
            <span>CASE / 업무 유형</span>
            <span>입력 요약</span>
            <span>결과 / 실패 유형</span>
            <span>행동</span>
            <span />
          </div>
          {filtered.length === 0 && (
            <div className="empty-state">
              <strong>조건에 맞는 사례가 없습니다.</strong>
              <p>필터를 조정해 다른 실패 유형과 행동을 살펴보세요.</p>
              <button className="secondary-button" onClick={resetFilters}>
                전체 40건 보기
              </button>
            </div>
          )}
          {filtered.map((item) => {
            const r = item.results[tierFor[selected]];
            const isOpen = opened === item.id;
            return (
              <div
                className={`case-entry ${isOpen ? "is-open" : ""}`}
                key={item.id}
              >
                <button
                  className="case-row"
                  aria-expanded={isOpen}
                  aria-controls={`detail-${item.id}`}
                  onClick={() => setOpened(isOpen ? null : item.id)}
                >
                  <span className="case-id">
                    <strong>{item.id}</strong>
                    <span>{taskNames[item.taskType]}</span>
                  </span>
                  <span className="case-summary">{item.inputSummary}</span>
                  <span className="case-outcome">
                    <span
                      className={`status ${r.correct ? "status-pass" : "status-fail"}`}
                    >
                      {r.correct ? "PASS" : "FAIL"}
                    </span>
                    <span
                      className={
                        r.failureMode === "refusal_failure" ? "danger-text" : ""
                      }
                    >
                      {failureNames[r.failureMode]}
                    </span>
                  </span>
                  <span
                    className={`decision-pill ${r.decision === "hitl" ? "decision-hitl" : ""}`}
                  >
                    {decisionNames[r.decision]}
                  </span>
                  <span className="expand-icon" aria-hidden="true">
                    {isOpen ? "−" : "+"}
                  </span>
                </button>
                {isOpen && <CaseDetail item={item} realMode={realMode} />}
              </div>
            );
          })}
        </div>
        <p className="explorer-footer">
          조회 필터는 사례 목록에만 적용됩니다. KPI·차트·전략 비교는 항상 Golden
          Set 40건 전체 기준입니다.
        </p>
      </div>
    </section>
  );
}

export default function DecisionBoard({
  realEval = null,
  realEvalInvalid = false,
}: {
  realEval?: RealEvalDocument | null;
  realEvalInvalid?: boolean;
}) {
  const [dataset, setDataset] = useState<"synthetic" | "real">("synthetic");
  const realMode = dataset === "real" && realEval !== null;
  const cases = useMemo(
    () => (realMode ? applyManualReviews(realEval!) : goldenSet),
    [realMode, realEval],
  );
  const datasetVersion = realMode ? "real-eval-v1.0" : "synthetic-v1.0";
  const [selected, setSelected] = useState<Strategy>("hybrid_router");
  const [draft, setDraft] = useState(() => defaultDraft());
  function changeDataset(next: "synthetic" | "real") {
    if (next === "real" && !realEval) return;
    setDataset(next);
    setDraft(defaultDraft(next === "real" ? realEval!.pricing : undefined));
  }
  const calculation = useMemo(() => {
    const requests = Number(draft.requests);
    const exchange = Number(draft.exchange);
    if (
      !draft.requests.trim() ||
      !Number.isSafeInteger(requests) ||
      requests < 0
    )
      return { error: "월 요청량은 0 이상의 안전한 정수로 입력하세요." };
    if (!draft.exchange.trim() || !Number.isFinite(exchange) || exchange < 0)
      return { error: "환율은 0 이상의 유한한 숫자로 입력하세요." };
    const assumptions: Assumptions = {
      ...DEFAULT_ASSUMPTIONS,
      usdToKrw: exchange,
      tiers: {
        ...DEFAULT_ASSUMPTIONS.tiers,
        small_llm: { ...DEFAULT_ASSUMPTIONS.tiers.small_llm },
        frontier_llm: { ...DEFAULT_ASSUMPTIONS.tiers.frontier_llm },
      },
    };
    for (const field of priceFields) {
      const value = Number(draft[field.key]);
      if (!draft[field.key].trim() || !Number.isFinite(value) || value < 0)
        return {
          error: `${field.label} 단가는 0 이상의 유한한 숫자로 입력하세요.`,
        };
      assumptions.tiers[field.tier][field.side] = value;
    }
    try {
      const metrics = Object.fromEntries(
        STRATEGIES.map((strategy) => [
          strategy,
          calculateRouting({
            goldenSet: cases,
            strategy,
            monthlyRequests: requests,
            assumptions,
          }),
        ]),
      ) as MetricsMap;
      return { metrics, requests };
    } catch {
      return {
        error:
          "계산 가능한 범위를 초과했습니다. 요청량 또는 단가를 줄여주세요.",
      };
    }
  }, [draft, cases]);
  const metrics = calculation.metrics;
  const current = metrics?.[selected];
  const changeDraft = (key: keyof typeof draft, value: string) =>
    setDraft((prev) => ({ ...prev, [key]: value }));
  const sliderValue = Number(draft.requests);
  return (
    <>
      <a className="skip-link" href="#main-content">
        콘솔 본문으로 건너뛰기
      </a>
      <div className="synthetic-banner">
        <span className="banner-indicator" />
        <span>
          {realMode
            ? `로컬 1회 실측 데이터(${realEval!.executedAt.slice(0, 10)} · ${[...new Set(realEval!.cases.flatMap((c) => [c.results.small_llm.model, c.results.frontier_llm.model]))].join(" / ")} · 자동 채점 rule_auto_check) · 정적 JSON 표시 · 방문자 API 호출 0회`
            : "완전 합성 데이터(synthetic-v1.0) · 예시 가정 단가 시뮬레이션 · API 호출 0회"}
        </span>
      </div>
      <header className="console-header">
        <div className="header-inner">
          <div className="brand-row">
            <a className="brand" href="#">
              <span className="brand-mark" aria-hidden="true">
                ⌘
              </span>
              <span>
                ROUTING<span className="brand-light"> / LAB</span>
              </span>
            </a>
            <span className="header-status">
              <span className="dot mint" />
              OFFLINE EVALUATION <span className="version">v1.0</span>
            </span>
          </div>
          <ConsoleNavigation active="/" />
          <div className="hero">
            <div>
              <p className="hero-eyebrow">FINOPS / EVAL CONSOLE</p>
              <h1>
                AI Routing
                <br className="mobile-break" /> Decision Board
                <span className="title-dot">.</span>
              </h1>
              <p className="hero-description">
                모든 요청에 가장 큰 모델이 필요할까요?
                <br className="mobile-break" /> 비용·지연·실패의 트레이드오프를
                비교하세요.
              </p>
              <span className="demo-label">
                PM 의사결정 시뮬레이션 · 기술 PoC/데모
              </span>
              <a className="hero-governance-cta" href="/governance">
                거버넌스·HITL 5단계 직접 체험 →
              </a>
            </div>
            <div className="hero-stats">
              <div>
                <strong>
                  40<span>cases</span>
                </strong>
                <p>완전 합성 Golden Set</p>
              </div>
              <div>
                <strong>
                  04<span>routes</span>
                </strong>
                <p>동일 조건 전략 비교</p>
              </div>
              <div>
                <strong>
                  0<span>calls</span>
                </strong>
                <p>방문자 API 호출 없음</p>
              </div>
            </div>
          </div>
          <nav className="section-nav" aria-label="콘솔 섹션">
            <a href="#overview">
              <span>01</span> 시뮬레이션
            </a>
            <a href="#comparison">
              <span>02</span> 전략 비교
            </a>
            <a href="#golden-set">
              <span>03</span> Golden Set
            </a>
            <a href="#decision">
              <span>04</span> PM 의사결정
            </a>
          </nav>
        </div>
      </header>
      <main id="main-content" className="console-main">
        <div className="dataset-switcher">
          <div
            className="dataset-buttons"
            role="group"
            aria-label="데이터셋 선택"
          >
            <strong>데이터셋:</strong>
            <button
              aria-pressed={!realMode}
              onClick={() => changeDataset("synthetic")}
            >
              합성 시나리오(synthetic-v1.0)
            </button>
            <button
              aria-pressed={realMode}
              disabled={!realEval}
              onClick={() => changeDataset("real")}
            >
              로컬 실측(real-eval-v1.0)
            </button>
          </div>
          {!realEval && (
            <p>
              {realEvalInvalid
                ? "로컬 실측 결과 검증 실패 — 완전한 40건 결과와 메타데이터를 확인하세요."
                : "로컬 실측 결과 미생성 — npm run eval:real -- --dry-run"}
            </p>
          )}
          {realMode && (
            <p>
              입력 40건은 계속 완전 합성입니다. Small/Frontier만 API 실측 ·
              Rule은 합성 참조 · Hybrid는 정책 조합 추정 ·{" "}
              {
                realEval!.cases
                  .flatMap((c) => TIERS.map((t) => c.results[t].manualReview))
                  .filter(Boolean).length
              }
              개 수동 검토 적용. 단가 시점 {realEval!.pricing.asOf} (수정 가능한
              예시 가정).
            </p>
          )}
        </div>
        <section id="overview" className="console-section">
          <SectionHeading
            index="01"
            eyebrow="SIMULATION PARAMETERS"
            title="가정을 바꾸고, 차이를 보세요"
          >
            <span className="live-label">
              <span className="dot teal" />
              브라우저에서 즉시 계산
            </span>
          </SectionHeading>
          <div className="panel controls-panel">
            <div className="volume-controls">
              <div>
                <label className="control-title" htmlFor="monthly-requests">
                  월 요청량 <span className="unit">requests / month</span>
                </label>
                <p className="microcopy">
                  40건의 업무 구성을 같은 비율로 환산합니다.
                </p>
              </div>
              <div className="volume-inputs">
                <div className="preset-buttons" aria-label="월 요청량 프리셋">
                  {[1000, 10000, 100000].map((n) => (
                    <button
                      key={n}
                      aria-pressed={draft.requests === String(n)}
                      onClick={() => changeDraft("requests", String(n))}
                    >
                      {number(n)}
                    </button>
                  ))}
                </div>
                <div className="number-with-unit">
                  <input
                    id="monthly-requests"
                    type="number"
                    min="0"
                    step="1"
                    value={draft.requests}
                    onChange={(e) => changeDraft("requests", e.target.value)}
                    aria-invalid={
                      !draft.requests.trim() ||
                      !Number.isSafeInteger(sliderValue) ||
                      sliderValue < 0
                    }
                    aria-describedby={
                      calculation.error ? "parameter-error" : undefined
                    }
                  />
                  <span>건 / 월</span>
                </div>
              </div>
            </div>
            <div className="slider-row">
              <span>0</span>
              <input
                aria-label="월 요청량 슬라이더"
                type="range"
                min="0"
                max="100000"
                step="1000"
                value={
                  Number.isFinite(sliderValue)
                    ? Math.max(0, Math.min(100000, sliderValue))
                    : 0
                }
                onChange={(e) => changeDraft("requests", e.target.value)}
              />
              <span>100,000</span>
            </div>
            <details className="assumption-panel">
              <summary>
                <span>
                  <span aria-hidden="true">⚙</span> 예시 단가·환율 편집{" "}
                  <span className="muted">$/1M tokens · KRW/USD</span>
                </span>
                <span className="details-caret" aria-hidden="true">
                  ⌄
                </span>
              </summary>
              <div className="assumption-content">
                <p className="assumption-notice">
                  수정 가능한 예시 가정 단가입니다. 특정 업체의 공식 가격표가
                  아닙니다.
                </p>
                <div className="price-fields">
                  {priceFields.map((field) => (
                    <label key={field.key}>
                      {field.label}
                      <span className="input-suffix">
                        <input
                          aria-label={`${field.label} 단가`}
                          type="number"
                          min="0"
                          step="any"
                          value={draft[field.key]}
                          onChange={(e) =>
                            changeDraft(field.key, e.target.value)
                          }
                        />
                        <span>$/1M</span>
                      </span>
                    </label>
                  ))}
                  <label>
                    환율
                    <span className="input-suffix">
                      <input
                        aria-label="환율 KRW/USD"
                        type="number"
                        min="0"
                        step="any"
                        value={draft.exchange}
                        onChange={(e) =>
                          changeDraft("exchange", e.target.value)
                        }
                      />
                      <span>KRW/USD</span>
                    </span>
                  </label>
                </div>
                <p className="microcopy">
                  {realMode
                    ? "API 응답의 실제 input/output 토큰 사용량으로 월 비용을 환산합니다. 고정 평균 토큰 가정은 사용하지 않습니다."
                    : "고정 토큰 가정 · Small 입력 800 / 출력 180 · Frontier 입력 1,800 / 출력 400 · Rule 토큰 0"}
                </p>
              </div>
            </details>
            <div className="controls-footer">
              <span>
                단가·요청량·환율 변경 시 전체 전략을 즉시 재계산합니다.
              </span>
              <button
                className="text-button"
                onClick={() =>
                  setDraft(
                    defaultDraft(realMode ? realEval!.pricing : undefined),
                  )
                }
              >
                ↺ 기본값 복원
              </button>
            </div>
            {calculation.error && (
              <div
                className="parameter-error"
                id="parameter-error"
                role="alert"
                aria-label="파라미터 입력 오류"
              >
                {calculation.error} 유효한 입력을 완료하면 결과가 표시됩니다.
              </div>
            )}
          </div>
          <div
            className="strategy-picker"
            role="group"
            aria-label="KPI 기준 전략 선택"
          >
            {STRATEGIES.map((s) => (
              <button
                key={s}
                className={
                  selected === s
                    ? "strategy-option selected"
                    : "strategy-option"
                }
                aria-pressed={selected === s}
                onClick={() => setSelected(s)}
                style={
                  { "--strategy-color": strategyInfo[s].color } as CSSProperties
                }
              >
                <span className="strategy-option-top">
                  <span className="strategy-number">
                    {strategyInfo[s].code}
                  </span>
                  <span className="strategy-dot" />
                  <span className="selection-icon" aria-hidden="true">
                    {selected === s ? "●" : "○"}
                  </span>
                </span>
                <strong>{strategyInfo[s].name}</strong>
                <span className="strategy-description">
                  {strategyInfo[s].description}
                </span>
                <code>{s}</code>
              </button>
            ))}
          </div>
          {current && (
            <>
              <div className="kpi-context">
                <span>
                  <span
                    className="dot"
                    style={{ background: strategyInfo[selected].color }}
                  />
                  <strong>{strategyInfo[selected].name}</strong> 기준
                </span>
                <span className="mono">
                  {number(calculation.requests ?? 0)} requests / month
                </span>
              </div>
              <div
                className="kpi-grid"
                aria-label="선택 전략 핵심 지표"
                aria-live="polite"
              >
                <article className="kpi-card cost-kpi">
                  <p className="kpi-label">
                    월 토큰 비용 <span>USD</span>
                  </p>
                  <strong className="kpi-value" data-testid="monthly-cost">
                    {usd(current.monthlyCostUsd)}
                  </strong>
                  <p className="kpi-secondary" data-testid="monthly-cost-krw">
                    ₩{number(current.monthlyCostKrw, 1)}
                  </p>
                  <div className="kpi-footer">
                    <span className="savings">
                      {current.costSavingsVsFrontier === null
                        ? "N/A"
                        : `${percent(current.costSavingsVsFrontier)} 절감`}
                    </span>
                    <span>vs Frontier</span>
                  </div>
                </article>
                <article className="kpi-card">
                  <p className="kpi-label">
                    응답 지연 <span>ms</span>
                  </p>
                  <strong className="kpi-value">
                    {number(current.averageLatencyMs, 1)}
                    <small>평균</small>
                  </strong>
                  <p className="kpi-secondary">
                    P95 <strong>{number(current.p95LatencyMs, 1)}</strong> ms
                  </p>
                  <div className="kpi-footer">
                    <span>검토 전환까지 · 대기시간 제외</span>
                  </div>
                </article>
                <article className="kpi-card">
                  <p className="kpi-label">
                    {realMode ? "규칙 채점 정확도" : "오프라인 정확도"}{" "}
                    <span>40 CASES</span>
                  </p>
                  <strong className="kpi-value">
                    {percent(current.accuracy)}
                  </strong>
                  <p className="kpi-secondary">
                    정답 {number(current.accuracy * current.evaluatedCount)} /{" "}
                    {current.evaluatedCount}건
                  </p>
                  <div className="kpi-footer">
                    <span>올바른 거절·HITL도 정답에 포함</span>
                  </div>
                </article>
                <article className="kpi-card">
                  <p className="kpi-label">
                    월 환산 예상 실패 <span>CASES</span>
                  </p>
                  <strong className="kpi-value" data-testid="monthly-failures">
                    {number(failureTotal(current), 2)}
                    <small>건</small>
                  </strong>
                  <p className="kpi-secondary">
                    거절 실패{" "}
                    <strong
                      className={
                        current.projectedMonthlyFailures.refusal_failure > 0
                          ? "danger-text"
                          : ""
                      }
                    >
                      {number(
                        current.projectedMonthlyFailures.refusal_failure,
                        2,
                      )}
                    </strong>
                    건
                  </p>
                  <div className="kpi-footer">
                    <span>40건 실패율 × 월 요청량</span>
                  </div>
                </article>
              </div>
              {calculation.requests === 0 && (
                <p className="info-note">
                  월 요청량 0건: 월 비용·월 환산 실패는 0, 절감률은 N/A입니다.
                  오프라인 정확도·지연은 40건 평가 기준으로 유지됩니다.
                </p>
              )}
            </>
          )}
        </section>
        <section id="comparison" className="console-section">
          <SectionHeading
            index="02"
            eyebrow="STRATEGY TRADE-OFFS"
            title="최저 비용이 최선의 전략은 아닙니다"
          >
            <span className="section-note">동일 Golden Set · 동일 가정</span>
          </SectionHeading>
          {metrics ? (
            <>
              <div className="charts-grid">
                <CostQualityChart
                  metrics={metrics}
                  selected={selected}
                  onSelect={setSelected}
                />
                <LatencyChart metrics={metrics} />
              </div>
              <FailureComparison metrics={metrics} realMode={realMode} />
              <div className="panel comparison-panel">
                <div className="panel-heading">
                  <h3>전략별 전체 지표</h3>
                  <span className="unit">월 환산 실패 / 건</span>
                </div>
                <div
                  className="table-scroll"
                  tabIndex={0}
                  role="region"
                  aria-label="전략별 전체 지표 표, 좁은 화면에서 가로 스크롤 가능"
                >
                  <table className="comparison-table">
                    <caption className="sr-only">
                      네 전략의 비용, 정확도, 지연 및 월 환산 실패 비교
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">전략</th>
                        <th scope="col">월 비용 USD</th>
                        <th scope="col">정확도</th>
                        <th scope="col">평균 / P95 ms</th>
                        <th scope="col">분류 오류</th>
                        <th scope="col">근거 누락</th>
                        <th scope="col">환각</th>
                        <th scope="col">거절 실패</th>
                      </tr>
                    </thead>
                    <tbody>
                      {STRATEGIES.map((s) => (
                        <tr
                          key={s}
                          className={selected === s ? "selected-row" : ""}
                        >
                          <th scope="row">
                            <button
                              onClick={() => setSelected(s)}
                              aria-pressed={selected === s}
                            >
                              <span
                                className="dot"
                                style={{ background: strategyInfo[s].color }}
                              />
                              {strategyInfo[s].name}
                            </button>
                          </th>
                          <td>{usd(metrics[s].monthlyCostUsd)}</td>
                          <td>{percent(metrics[s].accuracy)}</td>
                          <td>
                            {number(metrics[s].averageLatencyMs, 1)} /{" "}
                            {number(metrics[s].p95LatencyMs, 1)}
                          </td>
                          {(
                            [
                              "misclassified",
                              "missing_citation",
                              "hallucination",
                              "refusal_failure",
                            ] as const
                          ).map((f) => (
                            <td
                              key={f}
                              className={
                                f === "refusal_failure" &&
                                metrics[s].projectedMonthlyFailures[f] > 0
                                  ? "danger-text"
                                  : ""
                              }
                            >
                              {number(
                                metrics[s].projectedMonthlyFailures[f],
                                2,
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="table-note">
                  업무 구성은 4종 × 10건 균등 가중치입니다. 월 환산은 예측값이며
                  소수 건수가 나올 수 있습니다. 모바일에서는 표를 좌우로
                  스크롤하세요.
                </p>
              </div>
            </>
          ) : (
            <div className="panel unavailable-state">
              가정값을 올바르게 입력하면 비교 차트와 지표가 표시됩니다.
            </div>
          )}
        </section>
        <GoldenSetExplorer
          key={datasetVersion}
          selected={selected}
          onSelect={setSelected}
          cases={cases}
          realMode={realMode}
        />
        <section id="decision" className="console-section decision-section">
          <SectionHeading
            index="04"
            eyebrow="PM DECISION MEMO"
            title="Hybrid를 선택하기 전에"
          />
          <div className="decision-grid">
            <article>
              <span className="memo-label">01 / WHEN TO CHOOSE</span>
              <h3>
                정형 업무가 많고,
                <br />
                복잡한 요청을 구분할 수 있을 때
              </h3>
              <p>
                규칙으로 종료할 요청과 상위 모델이 필요한 요청을 구분할 수
                있다면 Hybrid를 검토하세요.{" "}
                {realMode
                  ? "현재 실측 응답의 정책 조합 결과와 실패 유형을 비교하되, 자동 채점 정확도를 실제 업무 정확도로 일반화하지 마세요."
                  : "기본 합성 시나리오에서는 Frontier와 같은 95% 정확도에서 토큰 비용을 약 59.40% 절감합니다."}
              </p>
              <a href="#overview">가정을 바꿔 검토하기 ↑</a>
            </article>
            <article>
              <span className="memo-label">02 / WHEN TO REVISIT</span>
              <h3>
                P95 SLA와 HITL 용량은
                <br />
                별도로 확인하세요
              </h3>
              <p>
                순차 에스컬레이션은 평균 지연을 낮춰도 P95를 높일 수 있습니다.
                {realMode
                  ? "Hybrid의 지연은 실제 라우터를 다시 실행한 값이 아니라 측정 지연의 합산 추정입니다."
                  : "기본 Hybrid의 HITL은 5/40건(12.5%)입니다."}{" "}
                검토 인건비·대기시간을 포함하면 비용 우위가 달라질 수 있습니다.
              </p>
              {metrics && (
                <p className="hitl-projection">
                  현재 요청량 기준 Hybrid HITL{" "}
                  <strong>
                    {number(
                      ((calculation.requests ?? 0) *
                        metrics.hybrid_router.hitlCount) /
                        metrics.hybrid_router.evaluatedCount,
                      2,
                    )}
                    건/월
                  </strong>{" "}
                  예상
                </p>
              )}
            </article>
          </div>
          <div className="limitations">
            <span className="limit-icon" aria-hidden="true">
              i
            </span>
            <div>
              <strong>시뮬레이션 한계</strong>
              <p>
                실제 프로덕션 성과가 아닙니다.{" "}
                {realMode
                  ? "완전 합성 입력에 대한 로컬 1회 측정으로 지연 변동성과 규칙 자동 채점의 의미적 한계가 있습니다."
                  : "모든 결과는 완전 합성 시나리오입니다."}{" "}
                HITL 인건비·검토 대기시간·트래픽 부하·세금·인프라 비용을
                제외합니다. 요청량·단가 변경은 비용과 월 환산 건수에만 영향을
                주며, 고정된 정확도·지연 라벨은 바뀌지 않습니다. 실제 도입 전
                별도 검증이 필요합니다.
              </p>
            </div>
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <span>
          ROUTING / LAB{" "}
          <span className="muted">· AI Routing Decision Board</span>
        </span>
        <span>{datasetVersion} · Offline by design</span>
      </footer>
    </>
  );
}
