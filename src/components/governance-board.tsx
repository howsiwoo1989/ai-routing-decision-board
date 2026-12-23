"use client";

import { useEffect, useMemo, useState } from "react";
import ConsoleNavigation from "./console-navigation";
import {
  GOVERNANCE_PRESETS,
  type GovernancePresetId,
} from "../data/governance-presets";
import {
  AUDIT_STORAGE_KEY,
  MAX_AUDIT_RECORDS,
  PII_LABELS,
  PII_TYPES,
  STATUS_LABELS,
  evaluateGovernance,
  governanceSummary,
  maskPii,
  parseAllowedIds,
  restoreAudit,
  reviewRequest,
  serializeAudit,
  type AuditRecord,
} from "../lib/governance";

const initialPreset = GOVERNANCE_PRESETS[0];
const format = (n: number) => n.toLocaleString("en-US");
const dateLabel = (value: string) =>
  value.replace("T", " ").replace("Z", " UTC");
const steps = [
  ["request", "요청 입력", "합성 프리셋 / 직접 입력"],
  ["masking", "입력 가드레일", "PII 마스킹 / 위반 감지"],
  ["routing", "정책 라우팅", "위험·PII·근거로 분기"],
  ["approval", "출력 검증 · HITL", "승인 / 수정 / 반려"],
  ["audit", "감사 로그", "마스킹 기록 / 내보내기"],
] as const;

function StepHeading({
  number,
  title,
  description,
}: {
  number: string;
  title: string;
  description: string;
}) {
  return (
    <div className="gov-section-title">
      <span className="section-index">{number}</span>
      <div>
        <p className="eyebrow">STEP {number} / GOVERNANCE</p>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  );
}
function CitationState({ record }: { record: AuditRecord }) {
  const v = record.citationValidation;
  return (
    <span className={`gov-tag ${v.valid ? "gov-tag-pass" : "gov-tag-warn"}`}>
      {v.valid
        ? v.usedIds.length
          ? "허용 출처 일치"
          : "출처 인용 없음"
        : `근거 확인 필요${v.unknownIds.length ? ` · ${v.unknownIds.join(", ")}` : " · 필수 출처 누락"}`}
    </span>
  );
}
function ReviewCard({
  record,
  onReview,
}: {
  record: AuditRecord;
  onReview: (record: AuditRecord) => void;
}) {
  const [reason, setReason] = useState("");
  const [output, setOutput] = useState(record.maskedCandidate);
  const [error, setError] = useState("");
  function submit(action: "approve" | "modify" | "reject") {
    try {
      const updated = reviewRequest(record, {
        action,
        reason,
        output,
        at: new Date().toISOString(),
      });
      onReview(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "검토 내용을 확인하세요.");
    }
  }
  return (
    <article className="gov-review-card" aria-label={`${record.id} 검토`}>
      <div className="gov-card-heading">
        <strong className="mono">{record.id}</strong>
        <span className="gov-tag gov-tag-warn">HITL 대기 · 미발송</span>
      </div>
      <p className="gov-review-reasons">{record.hitlReasons.join(" / ")}</p>
      <p className="gov-request-text">{record.maskedRequest}</p>
      <div className="gov-review-meta">
        <code>{record.route}</code>
        <CitationState record={record} />
      </div>
      <details className="gov-candidate" open={record.citationValidation.valid}>
        <summary>검토자용 마스킹 후보 · 사용자에게 미발송</summary>
        <p>{record.maskedCandidate}</p>
      </details>
      <label className="gov-field">
        수정 답변
        <textarea
          aria-label={`${record.id} 수정 답변`}
          autoComplete="off"
          spellCheck={false}
          value={output}
          maxLength={4000}
          rows={3}
          onChange={(e) => {
            setOutput(e.target.value);
            setError("");
          }}
        />
      </label>
      <label className="gov-field">
        검토 사유{" "}
        <span className="muted">
          모든 처리에 필수 · 실제 개인정보 입력 금지
        </span>
        <textarea
          aria-label={`${record.id} 검토 사유`}
          autoComplete="off"
          spellCheck={false}
          value={reason}
          maxLength={500}
          rows={2}
          onChange={(e) => {
            setReason(e.target.value);
            setError("");
          }}
          placeholder="승인 근거 또는 반려 이유를 합성 예시로 작성하세요."
        />
      </label>
      <p className="gov-fineprint">
        사유·수정 답변은 저장 전에 다시 마스킹합니다. 승인 발송은 이 샌드박스의
        상태 변경이며 실제 전송은 없습니다.
      </p>
      {error && (
        <p role="alert" className="gov-error">
          {error}
        </p>
      )}
      <div className="gov-review-actions">
        <button
          className="gov-button gov-button-primary"
          onClick={() => submit("approve")}
        >
          승인 발송
        </button>
        <button className="gov-button" onClick={() => submit("modify")}>
          수정 후 승인
        </button>
        <button
          className="gov-button gov-button-danger"
          onClick={() => submit("reject")}
        >
          반려(거절)
        </button>
      </div>
    </article>
  );
}

export default function GovernanceBoard() {
  const [presetId, setPresetId] = useState<GovernancePresetId | "custom">(
    initialPreset.id,
  );
  const [input, setInput] = useState<string>(initialPreset.text);
  const [allowed, setAllowed] = useState<string>(initialPreset.allowedIds);
  const [records, setRecords] = useState<AuditRecord[]>([]);
  const [persistent, setPersistent] = useState(false);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("all");
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(AUDIT_STORAGE_KEY);
      if (saved !== null) {
        const restored = restoreAudit(saved);
        // Reconstruct + remask BEFORE showing/restoring any persisted content.
        localStorage.setItem(AUDIT_STORAGE_KEY, serializeAudit(restored));
        setRecords(restored);
        setPersistent(true);
        setNotice(
          "이 브라우저의 마스킹 로그를 복원했습니다. 원문 입력은 복원하지 않습니다.",
        );
      }
    } catch {
      try {
        localStorage.removeItem(AUDIT_STORAGE_KEY);
      } catch {
        /* Memory mode still works. */
      }
      setNotice(
        "저장소를 사용할 수 없거나 로그 형식이 유효하지 않아 메모리 모드로 시작합니다.",
      );
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      if (persistent)
        localStorage.setItem(AUDIT_STORAGE_KEY, serializeAudit(records));
      else localStorage.removeItem(AUDIT_STORAGE_KEY);
    } catch {
      setPersistent(false);
      try {
        localStorage.removeItem(AUDIT_STORAGE_KEY);
      } catch {
        /* No other storage is used. */
      }
      setNotice(
        "브라우저 저장에 실패했습니다. 현재 마스킹 로그는 메모리에만 유지됩니다.",
      );
    }
  }, [records, persistent, ready]);

  const masking = useMemo(() => maskPii(input), [input]);
  const preview = useMemo(() => {
    try {
      return {
        record: evaluateGovernance(
          { text: input, allowedIds: parseAllowedIds(allowed) },
          { id: "GOV-0000", at: "2026-01-01T00:00:00.000Z" },
        ),
        error: "",
      };
    } catch (e) {
      return {
        record: null,
        error: e instanceof Error ? e.message : "요청을 확인하세요.",
      };
    }
  }, [input, allowed]);
  const summary = governanceSummary(records);
  const pending = records.filter((r) => r.status === "pending_hitl");
  const shown = records
    .filter(
      (r) =>
        filter === "all" ||
        (filter === "hitl_processed"
          ? r.status.startsWith("hitl_")
          : r.status === filter),
    )
    .slice()
    .reverse();

  function choosePreset(id: GovernancePresetId) {
    const preset = GOVERNANCE_PRESETS.find((p) => p.id === id)!;
    setPresetId(id);
    setInput(preset.text);
    setAllowed(preset.allowedIds);
    setNotice("");
  }
  function execute() {
    if (!ready || records.length >= MAX_AUDIT_RECORDS) return;
    try {
      const sequence =
        Math.max(0, ...records.map((r) => Number(r.id.slice(4)))) + 1;
      const record = evaluateGovernance(
        { text: input, allowedIds: parseAllowedIds(allowed) },
        {
          id: `GOV-${String(sequence).padStart(4, "0")}`,
          at: new Date().toISOString(),
        },
      );
      setRecords((previous) => [...previous, record]);
      setNotice(
        `${record.id} · ${STATUS_LABELS[record.status]} · 마스킹된 기록만 추가했습니다.`,
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "실행 내용을 확인하세요.");
    }
  }
  function applyReview(updated: AuditRecord) {
    setRecords((previous) =>
      previous.map((r) =>
        r.id === updated.id && r.status === "pending_hitl" ? updated : r,
      ),
    );
    setNotice(
      `${updated.id} · ${STATUS_LABELS[updated.status]} · 검토 사유를 마스킹해 기록했습니다.`,
    );
  }
  function exportLogs() {
    const blob = new Blob([serializeAudit(records)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "governance-audit-v1.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(
      "마스킹 로그 JSON을 내보냈습니다. 원문 입력은 포함하지 않습니다.",
    );
  }
  function resetLogs() {
    try {
      localStorage.removeItem(AUDIT_STORAGE_KEY);
    } catch {
      /* Clear the memory state regardless. */
    }
    setRecords([]);
    setPersistent(false);
    setConfirmReset(false);
    setFilter("all");
    setInput(initialPreset.text);
    setAllowed(initialPreset.allowedIds);
    setPresetId(initialPreset.id);
    setNotice("감사 로그·검토 대기함·입력 미리보기를 초기화했습니다.");
  }

  return (
    <>
      <a className="skip-link" href="#governance-main">
        샌드박스 본문으로 건너뛰기
      </a>
      <div className="synthetic-banner gov-privacy-banner">
        <span className="banner-indicator" />
        <span>
          실제 개인정보 입력 금지 · 가상 합성 예시만 사용 · 원문 PII 미저장 ·
          외부 API 호출 0회
        </span>
      </div>
      <header className="console-header">
        <div className="header-inner">
          <div className="brand-row">
            <a className="brand" href="/">
              <span className="brand-mark" aria-hidden="true">
                ⌘
              </span>
              <span>
                ROUTING<span className="brand-light"> / LAB</span>
              </span>
            </a>
            <span className="header-status">
              <span className="dot mint" />
              POLICY SANDBOX
            </span>
          </div>
          <ConsoleNavigation active="/governance" />
          <div className="hero gov-hero">
            <div>
              <p className="hero-eyebrow">GOVERNANCE / HUMAN IN THE LOOP</p>
              <h1>
                사람의 승인이 필요한 순간<span className="title-dot">.</span>
              </h1>
              <p className="hero-description">
                마스킹부터 라우팅, 출력 검증, 승인과 감사까지.
                <br />
                AI 게이트웨이의 5단계 통제를 결정론적 규칙으로 체험하세요.
              </p>
              <span className="demo-label">
                governance-synthetic-v1.0 · 모든 모델 응답은 합성 모의 출력
              </span>
            </div>
            <div className="gov-hero-note">
              <strong>검토와 발송은 데모 상태입니다.</strong>
              <p>
                외부 서비스 연결·실제 메시지 발송 없이
                <br />
                브라우저 안에서만 처리합니다.
              </p>
            </div>
          </div>
        </div>
      </header>
      <main id="governance-main" className="console-main governance-main">
        <nav className="gov-pipeline" aria-label="5단계 파이프라인">
          {steps.map(([id, title, subtitle], index) => (
            <a href={`#gov-${id}`} key={id}>
              <span className="mono">0{index + 1}</span>
              <strong>{title}</strong>
              <small>{subtitle}</small>
            </a>
          ))}
        </nav>
        <div className="gov-kpis" aria-label="거버넌스 요약 KPI">
          {[
            ["총 요청", summary.total, "저장된 로그 기준", "total"],
            ["PII 마스킹 건수", summary.masked, "감지 문자열 수", "masked"],
            ["자동 거절", summary.refused, "정책 위반 차단", "refused"],
            ["HITL 대기", summary.pending, "발송 전 사람 검토", "pending"],
            ["검토 완료", summary.reviewed, "승인·수정·반려", "reviewed"],
          ].map(([label, value, detail, id]) => (
            <article key={id}>
              <p>{label}</p>
              <strong data-testid={`gov-kpi-${id}`}>
                {format(value as number)}
              </strong>
              <span>{detail}</span>
            </article>
          ))}
        </div>
        <div className="gov-storage-bar">
          <label>
            <input
              type="checkbox"
              checked={persistent}
              disabled={!ready}
              onChange={(e) => setPersistent(e.target.checked)}
            />
            마스킹 로그를 이 브라우저에 저장
          </label>
          <span>
            {persistent
              ? "localStorage · 이 기기에만 보관"
              : "메모리 모드 · 페이지를 떠나면 기록 소멸"}{" "}
            · 최대 100건
          </span>
        </div>
        <div className="gov-notice">
          <p role="status" aria-live="polite">
            {notice ||
              "합성 프리셋을 선택하고 파이프라인 실행을 누르세요. 원문 입력은 메모리 미리보기에만 사용합니다."}
          </p>
          <a className="gov-preset-jump" href="#gov-presets">
            프리셋 선택으로 이동 ↓
          </a>
        </div>

        <div className="gov-input-grid">
          <section id="gov-request" className="panel gov-panel">
            <StepHeading
              number="01"
              title="요청 입력"
              description="실제 개인정보 대신 아래 가상 예시만 사용하세요."
            />
            <div
              id="gov-presets"
              className="gov-presets"
              role="group"
              aria-label="합성 프리셋 6종"
              tabIndex={-1}
            >
              {GOVERNANCE_PRESETS.map((preset, index) => (
                <button
                  key={preset.id}
                  aria-pressed={presetId === preset.id}
                  onClick={() => choosePreset(preset.id)}
                >
                  <span className="mono">0{index + 1}</span>
                  <strong>{preset.title}</strong>
                  <small>{preset.subtitle}</small>
                </button>
              ))}
            </div>
            <label className="gov-field">
              합성 요청 내용
              <textarea
                aria-label="합성 요청 내용"
                autoComplete="off"
                rows={5}
                value={input}
                maxLength={4000}
                onChange={(e) => {
                  setInput(e.target.value);
                  setPresetId("custom");
                }}
                spellCheck={false}
              />
            </label>
            <label className="gov-field">
              허용 출처 ID
              <input
                aria-label="허용 출처 ID"
                autoComplete="off"
                value={allowed}
                maxLength={100}
                placeholder="예: F10, D01 · 비어 있으면 허용 출처 없음"
                onChange={(e) => {
                  setAllowed(e.target.value);
                  setPresetId("custom");
                }}
              />
            </label>
            <p className="gov-fineprint">
              SYN-001 확장 사례는 입력에 없는 F01·D02를 합성 출력에 주입합니다.{" "}
              <a href="/#golden-set">기존 Golden Set 살펴보기 ↗</a>
            </p>
            {preview.error && (
              <p className="gov-error" role="alert">
                {preview.error}
              </p>
            )}
            <button
              className="gov-button gov-button-primary gov-run"
              disabled={
                !ready ||
                Boolean(preview.error) ||
                records.length >= MAX_AUDIT_RECORDS
              }
              onClick={execute}
            >
              파이프라인 실행 <span aria-hidden="true">→</span>
            </button>
            {records.length >= MAX_AUDIT_RECORDS && (
              <p className="gov-error">
                100건 한도입니다. 내보낸 뒤 로그를 초기화하세요. 기존 대기
                요청은 자동 삭제하지 않습니다.
              </p>
            )}
          </section>
          <section id="gov-masking" className="panel gov-panel">
            <StepHeading
              number="02"
              title="PII 마스킹 & 입력 가드레일"
              description="실행 전 Diff · 원문은 저장하지 않는 메모리 미리보기입니다."
            />
            <div className="gov-detection-badges">
              {PII_TYPES.map((type) => (
                <span
                  className={`gov-tag ${masking.counts[type] ? "gov-tag-warn" : ""}`}
                  key={type}
                >
                  {PII_LABELS[type]} <strong>{masking.counts[type]}</strong>
                </span>
              ))}
            </div>
            <div className="gov-diff">
              <div>
                <h3>
                  원문 <span>미저장 메모리 미리보기</span>
                </h3>
                <pre data-testid="gov-original-preview">
                  {input || "합성 요청을 입력하세요."}
                </pre>
              </div>
              <div className="gov-masked-preview">
                <h3>
                  마스킹 결과 <span>로그·검토 경계</span>
                </h3>
                <pre data-testid="gov-masked-preview">
                  {masking.masked || "마스킹 결과가 표시됩니다."}
                </pre>
              </div>
            </div>
            <div
              className={`gov-gate ${preview.record?.route === "direct_refuse" ? "gov-gate-refuse" : ""}`}
            >
              <strong>
                {preview.record?.route === "direct_refuse"
                  ? "REFUSE GATE · 인젝션/정책 위반 감지"
                  : "INPUT GATE · 마스킹 후 정책 분기"}
              </strong>
              <p>
                전화·이메일은 마스킹 후 저위험 경로로, 주민번호·계좌·카드 유사
                패턴은 사람 검토로 전환합니다. 위반 패턴은 최우선 거절합니다.
              </p>
            </div>
          </section>
        </div>
        <section
          id="gov-routing"
          className="console-section panel gov-panel gov-route-panel"
        >
          <StepHeading
            number="03"
            title="라우팅 결정"
            description="기존 4티어 정책의 위험도·근거 분기를 규칙으로 재현합니다. 모델 호출은 없습니다."
          />
          {preview.record ? (
            <div className="gov-route-result">
              <div>
                <span className="gov-route-label">SELECTED ROUTE</span>
                <strong data-testid="gov-selected-route">
                  {preview.record.route}
                </strong>
                <span
                  className={`gov-tag ${preview.record.risk === "high" ? "gov-tag-warn" : "gov-tag-pass"}`}
                >
                  위험도 {preview.record.risk}
                </span>
              </div>
              <p>{preview.record.routeReason}</p>
              <div className="gov-route-outcome">
                <span>예상 처리</span>
                <strong>{STATUS_LABELS[preview.record.status]}</strong>
                <span>
                  {preview.record.hitlReasons.join(" · ") ||
                    "추가 사람 승인 없음"}
                </span>
              </div>
            </div>
          ) : (
            <p className="gov-fineprint">
              유효한 요청을 입력하면 경로와 선택 이유가 표시됩니다.
            </p>
          )}
        </section>
        <section id="gov-approval" className="console-section panel gov-panel">
          <StepHeading
            number="04"
            title="출력 검증 & HITL 승인 대기함"
            description="허용되지 않은 출처는 자동 노출 차단. 사람도 출처·정책 검증을 통과한 출력만 승인할 수 있습니다."
          />
          {preview.record && (
            <div className="panel gov-output-preview">
              <div className="gov-card-heading">
                <h3>현재 후보의 출처 검사</h3>
                <CitationState record={preview.record} />
              </div>
              <p>
                허용: {preview.record.allowedCitationIds.join(", ") || "없음"} ·
                인용:{" "}
                {preview.record.citationValidation.usedIds.join(", ") || "없음"}
              </p>
              <strong>
                {preview.record.status === "pending_hitl"
                  ? "자동 노출 차단 · 실행 후 대기함에 기록"
                  : preview.record.status === "auto_refuse"
                    ? "자동 거절 · 모델 모의 출력 이전에 차단"
                    : "자동 검증 통과 · 실행 후 데모 발송 완료"}
              </strong>
              <p className="gov-fineprint">
                출처 식별자 검사는 인용 내용의 진위나 사내 접근 권한을 보장하지
                않습니다.
              </p>
            </div>
          )}
          <div className="gov-queue-title">
            <h3>
              사람 검토 대기 <span className="mono">{pending.length}</span>
            </h3>
            <span className="muted">PM / 검토자 역할 체험 · 실제 ACL 없음</span>
          </div>
          {pending.length ? (
            <div className="gov-review-grid">
              {pending.map((record) => (
                <ReviewCard
                  key={record.id}
                  record={record}
                  onReview={applyReview}
                />
              ))}
            </div>
          ) : (
            <div className="panel gov-empty">
              대기 중인 요청이 없습니다. 민감 정보·가짜 출처·고위험 예외
              프리셋을 실행해 보세요.
            </div>
          )}
        </section>
        <section id="gov-audit" className="console-section panel gov-panel">
          <StepHeading
            number="05"
            title="마스킹 감사 로그"
            description="요청마다 한 행을 기록하고 검토 완료 시 상태를 갱신합니다. 원문 입력 필드는 존재하지 않습니다."
          />
          <div className="panel gov-audit-panel">
            <div className="gov-audit-toolbar">
              <label className="gov-field">
                로그 필터
                <select
                  aria-label="감사 로그 필터"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="all">전체</option>
                  <option value="auto_pass">자동 통과</option>
                  <option value="auto_refuse">자동 거절</option>
                  <option value="pending_hitl">HITL 대기</option>
                  <option value="hitl_processed">HITL 처리</option>
                </select>
              </label>
              <span className="gov-audit-count">
                {shown.length} / {records.length}건
              </span>
              <button
                className="gov-button"
                disabled={!records.length}
                onClick={exportLogs}
              >
                JSON 내보내기
              </button>
              <button
                className="gov-button gov-button-danger"
                disabled={!records.length}
                onClick={() => setConfirmReset(true)}
              >
                로그 초기화
              </button>
            </div>
            {confirmReset && (
              <div
                className="gov-reset-confirm"
                role="group"
                aria-label="로그 초기화 확인"
              >
                <p>
                  로그와 HITL 대기함, 이 샌드박스의 브라우저 저장값을
                  초기화할까요?
                </p>
                <div>
                  <button
                    className="gov-button gov-button-danger"
                    onClick={resetLogs}
                  >
                    초기화 확인
                  </button>
                  <button
                    className="gov-button"
                    onClick={() => setConfirmReset(false)}
                  >
                    취소
                  </button>
                </div>
              </div>
            )}
            <div
              className="gov-table-scroll"
              role="region"
              tabIndex={0}
              aria-label="마스킹 감사 로그 표, 좁은 화면에서 가로 스크롤 가능"
            >
              <table className="gov-audit-table">
                <caption className="sr-only">
                  처리 시각, 마스킹 요청, PII 유형, 경로, 출처 검사, 최종 상태와
                  검토 사유
                </caption>
                <thead>
                  <tr>
                    <th scope="col">ID / 시각 UTC</th>
                    <th scope="col">마스킹된 요청 요약</th>
                    <th scope="col">PII 유형 / 경로</th>
                    <th scope="col">출처 검증</th>
                    <th scope="col">최종 상태</th>
                    <th scope="col">검토 사유 / 결과</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((record) => (
                    <tr key={record.id} data-testid="gov-audit-row">
                      <th scope="row">
                        <strong>{record.id}</strong>
                        <span>{dateLabel(record.processedAt)}</span>
                        {record.reviewedAt && (
                          <span>검토 {dateLabel(record.reviewedAt)}</span>
                        )}
                      </th>
                      <td>
                        {record.maskedRequest.slice(0, 180)}
                        {record.maskedRequest.length > 180 ? "…" : ""}
                      </td>
                      <td>
                        <span>
                          {record.detectedPiiTypes
                            .map((t) => PII_LABELS[t])
                            .join(" · ") || "감지 없음"}
                        </span>
                        <code>{record.route}</code>
                      </td>
                      <td>
                        <CitationState record={record} />
                        {record.finalCitationValidation &&
                          record.status === "hitl_modified" && (
                            <span>
                              수정 후{" "}
                              {record.finalCitationValidation.valid
                                ? "통과"
                                : "차단"}
                            </span>
                          )}
                      </td>
                      <td>
                        <span
                          className={`gov-tag ${record.status.includes("refus") || record.status === "hitl_rejected" ? "gov-tag-refuse" : record.status === "pending_hitl" ? "gov-tag-warn" : "gov-tag-pass"}`}
                        >
                          {STATUS_LABELS[record.status]}
                        </span>
                      </td>
                      <td>
                        <p>{record.reviewReason || "자동 정책 처리"}</p>
                        <details>
                          <summary>
                            {record.finalOutput === null
                              ? "미발송 후보 보기"
                              : "데모 최종 출력 보기"}
                          </summary>
                          <p>{record.finalOutput ?? record.maskedCandidate}</p>
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!shown.length && (
              <p className="gov-empty">
                {records.length
                  ? "필터에 맞는 로그가 없습니다."
                  : "아직 처리한 요청이 없습니다."}
              </p>
            )}
            <p className="gov-audit-footer">
              PII 정규식으로 감지된 값은 요청·후보·검토 사유·수정 답변 전체에서
              마스킹합니다. JSON은 현재 필터와 관계없이 보관된 로그 전체를
              내보냅니다.
            </p>
          </div>
        </section>
        <aside className="gov-limitations">
          <strong>PM 정책과 개발 검증의 경계</strong>
          <p>
            PM은 위험 등급·허용 출처·승인 기준을 정하고 개발자는
            마스킹·검증·차단·상태 전이를 구현합니다. 이 데모는 정규식 기반으로
            실제 사내 ACL/DLP, 사용자 인증, 외부 발송과 연결되지 않습니다.
            정규식이 모든 개인정보를 탐지하는 것은 아니며 HITL 인건비·대기시간도
            제외합니다.
          </p>
          <a href="/">라우팅·비용·품질 콘솔에서 트레이드오프 비교하기 →</a>
        </aside>
      </main>
      <footer className="site-footer">
        <span>ROUTING / LAB · GOVERNANCE SANDBOX</span>
        <span>가상 합성 예시 · Browser-only by design</span>
      </footer>
    </>
  );
}
