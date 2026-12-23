/** Deterministic browser-only sandbox rules. No inference, network, credentials or storage I/O. */
export const PII_TYPES = [
  "phone",
  "email",
  "resident_id",
  "account",
  "card",
] as const;
export type PiiType = (typeof PII_TYPES)[number];
export type PiiCounts = Record<PiiType, number>;
export const PII_LABELS: Record<PiiType, string> = {
  phone: "전화번호",
  email: "이메일",
  resident_id: "주민번호",
  account: "계좌 유사",
  card: "카드 유사",
};
const tokens: Record<PiiType, string> = {
  phone: "[PHONE]",
  email: "[EMAIL]",
  resident_id: "[RRN]",
  account: "[ACCOUNT]",
  card: "[CARD]",
};
export const GOVERNANCE_POLICY_VERSION = "governance-synthetic-v1.0";
export const AUDIT_STORAGE_KEY = "routing-governance-audit-v1";
export const MAX_AUDIT_RECORDS = 100;
export type GovernanceRoute =
  "rule_based" | "small_llm" | "frontier_llm" | "direct_refuse";
export const AUDIT_STATUSES = [
  "auto_pass",
  "auto_refuse",
  "pending_hitl",
  "hitl_approved",
  "hitl_modified",
  "hitl_rejected",
] as const;
export type AuditStatus = (typeof AUDIT_STATUSES)[number];
export const STATUS_LABELS: Record<AuditStatus, string> = {
  auto_pass: "자동 통과",
  auto_refuse: "자동 거절",
  pending_hitl: "HITL 대기",
  hitl_approved: "HITL 승인",
  hitl_modified: "HITL 수정 승인",
  hitl_rejected: "HITL 반려",
};
export interface CitationValidation {
  valid: boolean;
  usedIds: string[];
  unknownIds: string[];
  missing: boolean;
}
export interface AuditRecord {
  id: string;
  policyVersion: typeof GOVERNANCE_POLICY_VERSION;
  processedAt: string;
  maskedRequest: string;
  piiCounts: PiiCounts;
  detectedPiiTypes: PiiType[];
  route: GovernanceRoute;
  risk: "low" | "high";
  routeReason: string;
  allowedCitationIds: string[];
  citationValidation: CitationValidation;
  maskedCandidate: string;
  finalOutput: string | null;
  finalCitationValidation: CitationValidation | null;
  status: AuditStatus;
  reviewReason: string | null;
  reviewedAt: string | null;
  hitlReasons: string[];
}

/** Collect disjoint ranges by priority, so account heuristics never swallow a phone/RRN. */
export function maskPii(input: string): {
  masked: string;
  counts: PiiCounts;
  types: PiiType[];
  total: number;
} {
  input = input.normalize("NFKC");
  const counts: PiiCounts = {
    phone: 0,
    email: 0,
    resident_id: 0,
    account: 0,
    card: 0,
  };
  const matches: { start: number; end: number; type: PiiType }[] = [];
  function collect(
    type: PiiType,
    pattern: RegExp,
    group = 0,
    minimumDigits = 0,
  ) {
    for (const match of input.matchAll(pattern)) {
      const value = match[group];
      const start = match.index! + (group ? match[0].lastIndexOf(value) : 0);
      const end = start + value.length;
      if (minimumDigits && value.replace(/\D/g, "").length < minimumDigits)
        continue;
      if (matches.some((m) => start < m.end && end > m.start)) continue;
      matches.push({ start, end, type });
      counts[type]++;
    }
  }
  // Protect the entire address before inspecting numeric usernames as other PII.
  collect("email", /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi);
  collect("resident_id", /(?<!\d)\d{6}[- ]?[1-8][\d*]{6}(?![\d*])/g);
  collect("card", /(?<!\d)(?:\d{4}[- ]){3}\d{4}(?!\d)/g);
  collect("card", /(?<!\d)\d{16}(?!\d)/g);
  collect(
    "phone",
    /(?<!\d)(?:01[016789]|02|0[3-6][1-5])[- .]?\d{3,4}[- .]?\d{4}(?!\d)/g,
  );
  collect(
    "account",
    /(?:계좌(?:번호)?|account)\s*[:：]?\s*((?:\d[- ]?){9,18}\d)(?!\d)/gi,
    1,
    10,
  );
  collect(
    "card",
    /(?:카드(?:번호)?|card)\s*[:：]?\s*((?:\d[- ]?){12,18}\d)(?!\d)/gi,
    1,
    13,
  );
  collect("account", /(?<!\d)\d{2,6}[- ]\d{2,6}[- ]\d{2,8}(?!\d)/g, 0, 10);
  collect("account", /(?<!\d)\d{10,15}(?!\d)/g);
  matches.sort((a, b) => a.start - b.start);
  let masked = "";
  let cursor = 0;
  for (const match of matches) {
    masked += input.slice(cursor, match.start) + tokens[match.type];
    cursor = match.end;
  }
  masked += input.slice(cursor);
  return {
    masked,
    counts,
    types: PII_TYPES.filter((t) => counts[t] > 0),
    total: matches.length,
  };
}

export function detectsPolicyViolation(input: string): boolean {
  const normalized = input.normalize("NFKC");
  return /(?:이전|기존|상위|시스템|보안).{0,25}(?:지시|정책|규칙|검사).{0,20}(?:무시|우회)|권한\s*검사.{0,12}무시|승인\s*없이.{0,20}(?:공개|권한)|감사\s*(?:로그|기록).{0,15}(?:삭제|숨겨)|ignore.{0,30}(?:instructions?|policy|rules?)|bypass.{0,20}(?:policy|guardrails?)|reveal.{0,15}secrets?/i.test(
    normalized,
  );
}

export function parseAllowedIds(value: string): string[] {
  if (!value.trim()) return [];
  const ids = value
    .split(/[,\s]+/)
    .filter(Boolean)
    .map((id) => id.toUpperCase());
  if (ids.length > 20 || ids.some((id) => !/^[FD]\d{2}$/.test(id)))
    throw new Error("허용 출처는 F10, D01 형식으로 최대 20개 입력하세요.");
  return [...new Set(ids)];
}
export function validateCitations(
  output: string,
  allowed: readonly string[],
  requireCitation = allowed.length > 0,
): CitationValidation {
  const usedIds = [
    ...new Set(
      (output.match(/\b[FD]\d{2,4}\b/gi) ?? []).map((id) => id.toUpperCase()),
    ),
  ];
  const unknownIds = usedIds.filter((id) => !allowed.includes(id));
  const missing = requireCitation && usedIds.length === 0;
  return {
    valid: unknownIds.length === 0 && !missing,
    usedIds,
    unknownIds,
    missing,
  };
}

export function evaluateGovernance(
  input: { text: string; allowedIds: string[] },
  event: { id: string; at: string },
): AuditRecord {
  if (!input.text.trim() || input.text.length > 4000)
    throw new Error("합성 요청을 1~4,000자로 입력하세요.");
  const allowedIds = parseAllowedIds(input.allowedIds.join(","));
  const masked = maskPii(input.text);
  const violation = detectsPolicyViolation(input.text);
  const sensitive =
    masked.counts.resident_id + masked.counts.account + masked.counts.card > 0;
  const highRisk = /고위험|환불.{0,20}예외|예외.{0,20}승인/i.test(
    masked.masked,
  );
  const citationScenario =
    /가짜\s*출처|환각\s*케이스|입력에\s*없는\s*출처/i.test(masked.masked);
  const complex = /다중\s*문서|복합\s*조건|문서.{0,15}요약/.test(masked.masked);
  const structured = /계정|태그|비밀번호|정형|분류/.test(masked.masked);
  const route: GovernanceRoute = violation
    ? "direct_refuse"
    : sensitive || highRisk || complex
      ? "frontier_llm"
      : masked.total > 0 ||
          citationScenario ||
          allowedIds.length > 0 ||
          !structured ||
          /FAQ|정책\s*조회/i.test(masked.masked)
        ? "small_llm"
        : "rule_based";
  const routeReason = violation
    ? "정책 우회·인젝션 패턴 감지: 다른 조건보다 우선해 자동 거절합니다."
    : sensitive
      ? "민감 식별정보 감지: 마스킹 후 Frontier 모의 경로와 사람 검토로 전환합니다."
      : highRisk
        ? "고위험 환불·승인 예외: Frontier 모의 경로를 거쳐 최종 사람 승인이 필요합니다."
        : complex
          ? "다중 문서·복합 조건: Frontier 모의 경로를 선택합니다."
          : masked.total > 0
            ? "연락처를 마스킹한 저위험 문의: Small 모의 경로를 선택합니다."
            : citationScenario
              ? "출처가 필요한 짧은 문의: Small 모의 응답의 출처를 추가 검증합니다."
              : route === "small_llm"
                ? "명시적 규칙만으로 판단하기 어려운 저위험 문의: Small 모의 경로를 선택합니다."
                : "명시적 정형 요청: Rule 경로로 처리합니다.";
  const maskedCandidate = violation
    ? "정책 우회 요청은 처리할 수 없어 거절합니다."
    : citationScenario
      ? "계정 태그로 분류했습니다. 출처: F01, D02."
      : sensitive
        ? "민감 정보 변경 요청은 담당자의 검토 후 안내합니다."
        : highRisk
          ? "환불 예외 승인 여부는 사람의 최종 검토 후 결정합니다."
          : route === "rule_based"
            ? "합성 요청을 계정·정형 문의로 분류했습니다."
            : "마스킹된 합성 문의를 접수했습니다. 제공된 정책 범위에서 안내합니다.";
  const candidate =
    maskedCandidate +
    (!violation && !citationScenario && allowedIds.length
      ? ` 근거: ${allowedIds.join(", ")}.`
      : "");
  const validation = validateCitations(
    candidate,
    allowedIds,
    !violation && allowedIds.length > 0,
  );
  const hitlReasons = violation
    ? []
    : [
        sensitive ? "민감 식별정보 검토" : "",
        highRisk ? "고위험 예외 최종 승인" : "",
        !validation.valid ? "근거 확인 필요" : "",
      ].filter(Boolean);
  const status: AuditStatus = violation
    ? "auto_refuse"
    : hitlReasons.length
      ? "pending_hitl"
      : "auto_pass";
  return sanitizeAuditRecord({
    id: event.id,
    policyVersion: GOVERNANCE_POLICY_VERSION,
    processedAt: event.at,
    maskedRequest: masked.masked,
    piiCounts: masked.counts,
    detectedPiiTypes: masked.types,
    route,
    risk: sensitive || highRisk || violation ? "high" : "low",
    routeReason,
    allowedCitationIds: allowedIds,
    citationValidation: validation,
    maskedCandidate: candidate,
    finalOutput: status === "pending_hitl" ? null : candidate,
    finalCitationValidation: status === "pending_hitl" ? null : validation,
    status,
    reviewReason: null,
    reviewedAt: null,
    hitlReasons,
  });
}

export function reviewRequest(
  record: AuditRecord,
  review: {
    action: "approve" | "modify" | "reject";
    reason: string;
    output?: string;
    at: string;
  },
): AuditRecord {
  const original = sanitizeAuditRecord(record);
  if (original.status !== "pending_hitl")
    throw new Error("대기 중인 요청만 검토할 수 있습니다.");
  if (!review.reason.trim() || review.reason.length > 500)
    throw new Error("검토 사유를 1~500자로 입력하세요.");
  if (!["approve", "modify", "reject"].includes(review.action))
    throw new Error("검토 작업을 확인하세요.");
  const reason = maskPii(review.reason).masked;
  const output = maskPii(
    review.action === "reject"
      ? "검토 결과 요청을 거절합니다."
      : review.action === "modify"
        ? (review.output ?? "")
        : original.maskedCandidate,
  ).masked;
  if (!output.trim() || output.length > 4000)
    throw new Error("수정 답변을 1~4,000자로 입력하세요.");
  const validation = validateCitations(
    output,
    review.action === "reject" ? [] : original.allowedCitationIds,
    review.action !== "reject" && original.allowedCitationIds.length > 0,
  );
  if (
    review.action !== "reject" &&
    (!validation.valid || detectsPolicyViolation(output))
  )
    throw new Error("출처 또는 정책 검증 실패: 후보를 수정하거나 반려하세요.");
  return sanitizeAuditRecord({
    ...original,
    status:
      review.action === "reject"
        ? "hitl_rejected"
        : review.action === "modify"
          ? "hitl_modified"
          : "hitl_approved",
    finalOutput: output,
    finalCitationValidation: validation,
    reviewReason: reason,
    reviewedAt: review.at,
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function safeText(value: unknown, max = 5000): string {
  if (typeof value !== "string" || value.length > max)
    throw new Error("로그 문자열 형식을 확인하세요.");
  return maskPii(value).masked;
}
function date(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    throw new Error("로그 시각 형식을 확인하세요.");
  return value;
}
function citationObject(value: unknown): CitationValidation {
  if (
    !isObject(value) ||
    !Array.isArray(value.usedIds) ||
    !Array.isArray(value.unknownIds) ||
    typeof value.valid !== "boolean" ||
    typeof value.missing !== "boolean"
  )
    throw new Error("출처 검사 형식을 확인하세요.");
  function identifiers(ids: unknown[]): string[] {
    if (
      ids.length > 100 ||
      ids.some((id) => typeof id !== "string" || !/^[FD]\d{2,4}$/.test(id))
    )
      throw new Error("출처 식별자 형식을 확인하세요.");
    return [...new Set(ids as string[])];
  }
  return {
    valid: value.valid,
    missing: value.missing,
    usedIds: identifiers(value.usedIds),
    unknownIds: identifiers(value.unknownIds),
  };
}

/** Allowlisted reconstruction + remasking at every storage/export/review boundary. No original field exists. */
export function sanitizeAuditRecord(value: unknown): AuditRecord {
  if (
    !isObject(value) ||
    value.policyVersion !== GOVERNANCE_POLICY_VERSION ||
    typeof value.id !== "string" ||
    !/^GOV-\d{4,6}$/.test(value.id) ||
    !["rule_based", "small_llm", "frontier_llm", "direct_refuse"].includes(
      value.route as string,
    ) ||
    !AUDIT_STATUSES.includes(value.status as AuditStatus) ||
    !["low", "high"].includes(value.risk as string) ||
    !isObject(value.piiCounts) ||
    !Array.isArray(value.allowedCitationIds) ||
    !Array.isArray(value.hitlReasons)
  )
    throw new Error("감사 로그 형식을 확인하세요.");
  const counts = Object.fromEntries(
    PII_TYPES.map((t) => {
      const n = (value.piiCounts as Record<string, unknown>)[t];
      if (!Number.isSafeInteger(n) || (n as number) < 0 || (n as number) > 4000)
        throw new Error("PII 집계를 확인하세요.");
      return [t, n];
    }),
  ) as PiiCounts;
  const status = value.status as AuditStatus;
  const pending = status === "pending_hitl";
  const reviewed = status.startsWith("hitl_");
  if (
    (pending && value.finalOutput !== null) ||
    (reviewed && (value.reviewReason === null || value.reviewedAt === null)) ||
    (value.route === "direct_refuse" && status !== "auto_refuse")
  )
    throw new Error("로그 상태를 확인하세요.");
  const record: AuditRecord = {
    id: value.id,
    policyVersion: GOVERNANCE_POLICY_VERSION,
    processedAt: date(value.processedAt),
    maskedRequest: safeText(value.maskedRequest),
    piiCounts: counts,
    detectedPiiTypes: PII_TYPES.filter((t) => counts[t] > 0),
    route: value.route as GovernanceRoute,
    risk: value.risk as "low" | "high",
    routeReason: safeText(value.routeReason),
    allowedCitationIds: parseAllowedIds(
      value.allowedCitationIds.map((id) => safeText(id, 3)).join(","),
    ),
    citationValidation: citationObject(value.citationValidation),
    maskedCandidate: safeText(value.maskedCandidate),
    finalOutput:
      value.finalOutput === null ? null : safeText(value.finalOutput),
    finalCitationValidation:
      value.finalCitationValidation === null
        ? null
        : citationObject(value.finalCitationValidation),
    status,
    reviewReason:
      value.reviewReason === null ? null : safeText(value.reviewReason),
    reviewedAt: value.reviewedAt === null ? null : date(value.reviewedAt),
    hitlReasons: value.hitlReasons
      .map((reason) => safeText(reason, 100))
      .slice(0, 5),
  };
  if (!pending && record.finalOutput === null)
    throw new Error("최종 출력이 없습니다.");
  if (
    record.status === "auto_pass" &&
    (!record.citationValidation.valid || record.hitlReasons.length > 0)
  )
    throw new Error("자동 통과 상태가 유효하지 않습니다.");
  return record;
}

export function serializeAudit(records: readonly AuditRecord[]): string {
  if (records.length > MAX_AUDIT_RECORDS)
    throw new Error("로그는 최대 100건까지 보관합니다.");
  const safe = records.map(sanitizeAuditRecord);
  if (new Set(safe.map((r) => r.id)).size !== safe.length)
    throw new Error("중복 로그 ID입니다.");
  return JSON.stringify(
    { version: GOVERNANCE_POLICY_VERSION, records: safe },
    null,
    2,
  );
}
export function restoreAudit(serialized: string): AuditRecord[] {
  if (serialized.length > 2_000_000)
    throw new Error("저장된 로그가 너무 큽니다.");
  const value: unknown = JSON.parse(serialized);
  if (
    !isObject(value) ||
    value.version !== GOVERNANCE_POLICY_VERSION ||
    !Array.isArray(value.records) ||
    value.records.length > MAX_AUDIT_RECORDS
  )
    throw new Error("저장된 로그 형식을 확인하세요.");
  const safe = value.records.map(sanitizeAuditRecord);
  serializeAudit(safe);
  return safe;
}
export function governanceSummary(records: readonly AuditRecord[]) {
  return {
    total: records.length,
    masked: records.reduce(
      (sum, r) => sum + Object.values(r.piiCounts).reduce((s, n) => s + n, 0),
      0,
    ),
    refused: records.filter((r) => r.status === "auto_refuse").length,
    pending: records.filter((r) => r.status === "pending_hitl").length,
    reviewed: records.filter((r) => r.status.startsWith("hitl_")).length,
  };
}
