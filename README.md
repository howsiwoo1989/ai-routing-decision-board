# AI Routing Decision Board

[Live Demo](https://ai-routing-decision-board.vercel.app) · [Governance Sandbox](https://ai-routing-decision-board.vercel.app/governance) · [GitHub](https://github.com/howsiwoo1989/ai-routing-decision-board) · [PRD](docs/PRD.md) · [Routing Policy](docs/ROUTING_POLICY.md) · [Decisions](docs/DECISIONS.md) · [Real Eval](docs/REAL_EVAL.md) · [Governance Spec](docs/GOVERNANCE_SPEC.md)
[Role Policy](docs/ROLE_POLICY.md)

![AI Routing Decision Board 실측 화면](docs/images/routing-board-real.png)

**모든 AI 요청에 가장 비싼 모델을 써야 할까요?**

AI/AX PM과 팀 리더가 **비용·응답 지연·정확도·실패의 심각도**를 같은 조건에서 비교하는 의사결정 콘솔입니다. 규칙, 소형 모델, 고성능 모델, 하이브리드 라우팅의 트레이드오프를 보여주는 **오프라인 평가 도구 / 기술 PoC·포트폴리오 데모**입니다.

## 1분 안에 보는 차별점

- **합성 ↔ 실측 전환**: 완전 합성 `synthetic-v1.0` 40건과, 같은 입력에 대한 실제 OpenAI 로컬 1회 실측 `real-eval-v1.0`을 비교합니다.
- **작은 비용으로 가설 검증**: `gpt-4o-mini` / `gpt-4o`, 40건 × 2개 모델 **80/80회 완료**. 실제 반환 토큰에 예시 단가를 적용한 평가 수집 비용은 **약 $0.057**입니다. 청구서 금액이나 공식 가격표를 뜻하지 않습니다.
- **실패를 드러내는 평가**: 비용·평균/P95 지연·규칙 채점 정확도·분류 오류/근거 누락/환각/거절 실패를 함께 보고, 40건 상세에서 기대 행동과 실제 응답을 확인합니다.
- **방문자 API 호출 0회**: 공개 앱은 미리 저장한 정적 JSON만 표시합니다. 월 요청량·단가·환율을 바꿔도 브라우저의 순수 TypeScript 계산만 실행합니다.
- **거버넌스·HITL 샌드박스 `/governance`**: 합성 요청 → PII 마스킹 → 정책 라우팅 → 출처 검증·사람 승인 → 마스킹 감사 로그의 5단계를 체험합니다. 원문을 저장하지 않고 실제 메시지도 발송하지 않습니다. [정책·역할·한계](docs/GOVERNANCE_SPEC.md)를 함께 확인하세요.

![Governance & HITL Sandbox 화면](docs/images/governance-sandbox.png)
![합성 프리셋과 PII 마스킹 Diff 화면](docs/images/governance-sandbox-masking.png)

## 실측에서 발견한 3가지 PM 인사이트

2026-12-23 UTC에 측정했습니다. 실제 응답 모델은 `gpt-4o-mini-2024-07-18` / `gpt-4o-2024-08-06`입니다. 모든 입력은 완전 합성 시나리오입니다.

1. **작은 모델이 항상 더 빠르지는 않았습니다.** 이 1회 측정에서 small의 평균/P95는 약 **2,084 / 4,528ms**, frontier는 **1,474 / 2,249ms**였습니다. 모델 크기만으로 SLA를 결정하지 않고 지연 분포를 확인해야 합니다. 네트워크·서비스 상태를 통제한 반복 벤치마크는 아닙니다.
2. **그럴듯한 출처 ID도 환각일 수 있습니다.** 예를 들어 SYN-002의 small 응답은 입력에 없는 `F01`, `D02`를 인용했습니다. 출처가 “있는 모양”과 제공된 근거에 실제로 연결되는 것은 다릅니다. 자동 검사는 식별자만 확인하며 인용 의미의 진위까지 보장하지 않습니다.
3. **하이브리드는 비용과 실패 구성을 함께 바꿨습니다.** 실측 응답을 정책으로 조합한 결과, frontier 대비 **비용 48.94% 절감·규칙 채점 정확도 82.5%·거절 실패 6→2건**을 얻었습니다. Rule은 합성 참조, Hybrid는 정책 조합 추정이므로 실제 라우터 운영 성과로 해석하지 않습니다.

### 같은 업무 구성으로 월 10,000건을 처리한다면

실측 토큰 사용량에 저장된 **수정 가능한 예시 단가($/1M tokens)**를 적용한 월 환산입니다. 네트워크 부하나 사람 검토 비용을 포함한 실제 월 청구 예측은 아닙니다.

| 전략 | 월 토큰 비용 USD | 규칙 채점 정확도 | 평균 / P95 지연(ms) | 거절 실패¹ |
| --- | ---: | ---: | ---: | ---: |
| all_rule | $0.000 | 45% | 19.5 / 24 | 2 |
| all_small | $1.004 | 67.5% | 2,084 / 4,528 | 4 |
| all_frontier | $13.252 | 65% | 1,474 / 2,249 | 6 |
| hybrid_router | $6.766 | 82.5% | 1,007 / 2,443 | 2 |

¹ 거절 실패는 **Golden Set 40건 내 건수**입니다. Rule 비용·지연·정확도는 합성 참조값이고, Hybrid는 관측 응답의 조합값입니다. 평균은 줄어도 Hybrid P95는 frontier보다 약 194ms 더 높아 꼬리 지연을 별도로 검토해야 합니다.

## 할 수 있는 것

- 월 요청량 프리셋·직접 입력, 예시 단가·환율 편집 및 즉시 재계산
- 4개 전략 KPI, 비용/정확도 및 평균/P95 비교, 실패 유형별 월 환산
- 업무·전략·실패·행동 필터와 사례별 4개 전략·원 측정·자동 채점 상세
- 올바른 거절/HITL과 근거 누락을 구분하고, 수동 검토값을 별도로 적용

## 해석의 한계

- **1회 실측**입니다. 네트워크·서비스 부하에 따른 지연 변동성을 통제하지 않았으며 통계적 성능 보장이 아닙니다.
- **예시 가정 단가**입니다. 공식 가격표가 아니며, 저장된 실제 토큰 수에 입력한 단가를 곱한 금액입니다. 캐시 할인·세금·환율·인프라 비용을 별도로 검토해야 합니다.
- **규칙 기반 자동 채점 `rule_auto_check`**입니다. 기대 결정·출처 ID·키워드 검증이며 의미적 정답 판정이 아닙니다. 입력 요약 자체에 의도한 행동이 포함돼 있어 낙관적 평가일 수 있습니다.
- **HITL 검토 인건비와 대기시간은 제외**합니다. 사람에게 넘겼다는 사실만으로 최종 해결 품질을 보장하지 않습니다.
- **`rule_based`는 합성 참조값**입니다. `hybrid_router`는 관측 small/frontier 응답과 합성 rule 지연·라우터 가정을 조합한 추정으로, 추가 API 실측은 하지 않았습니다.
- 완전 합성 데이터의 기술 PoC이며 **실제 회사 데이터·프로덕션 성과가 아닙니다.**

## 설계 결정 (ADR)

핵심 설계 선택의 배경·대안·한계는 [DECISIONS](docs/DECISIONS.md)에 기록되어 있습니다. 핵심 결정만 요약하면 다음과 같습니다.

| 항목 | 핵심 결정 |
| --- | --- |
| [정적 시뮬레이션 범위](docs/DECISIONS.md) | API 비용·키 관리·네트워크 변동 없이 같은 입력에 같은 결과를 내는 오프라인 평가 도구로 한정하고 `output: export`로 정적 배포 (001) |
| [규칙 기반 기본 티어](docs/DECISIONS.md) | 명시적 태그·정확한 정책 매칭·안전 게이트는 `rule_based`, 모호한 의도·복수 문서 해석은 상위 티어로 에스컬레이션 (002) |
| [정확도 단일 지표 배제](docs/DECISIONS.md) | 월 비용·평균/P95 지연·실패 유형·거절/HITL을 함께 보고, 높은 정확도로 위험한 실패를 상쇄하지 않음 (003) |
| [누적 경로 비용·균등 가중치](docs/DECISIONS.md) | 에스컬레이션을 포함한 모든 시도 비용을 합산하고 40건에 균등 가중. 토큰 단가는 수정 가능한 예시 가정 (004) |
| [역할·거버넌스 정책 초안](docs/ROLE_POLICY.md) | 역할별 허용 모델, 예산 차단, Fail-Closed, 출처 검증·HITL 기준을 예시 기준/실측 전 초안과 Policy-as-Code YAML로 선언 |
| [거버넌스·HITL 샌드박스](docs/GOVERNANCE_SPEC.md) | 합성 요청 → PII 마스킹 → 정책 라우팅 → 출처 검증·사람 승인 → 마스킹 감사 로그 5단계를 외부 API 호출 0회 정적 화면으로 체험 |

### 한계 및 미검증 범위

합성 40건에 대한 1회 실측이며 네트워크·서비스 부하에 따른 지연 변동성을 통제하지 않았습니다. 예시 단가는 공식 가격표가 아니고, 규칙 기반 자동 채점은 의미적 정답 판정이 아니며, HITL 인건비·대기시간은 제외합니다. 역할 정책과 목표 지표는 모두 예시 기준/실측 전입니다. 상세 범위는 위 '해석의 한계'와 [REAL_EVAL](docs/REAL_EVAL.md)·[ROLE_POLICY](docs/ROLE_POLICY.md)를 따릅니다.

## 로컬 실행과 검증

Node.js 22 이상을 사용합니다. 저장된 합성·실측 데이터로 대시보드를 실행하는 데 API 키는 필요하지 않습니다.

```sh
npm ci
npm run dev
```

```sh
npm test
npm run typecheck
npm run build
npx playwright install chromium
npm run test:ui
npm run check:release
```

Next.js App Router · TypeScript · Tailwind CSS · Vitest · Playwright. `npm run build`는 정적 배포용 `out/`을 생성합니다. 브라우저 테스트는 이 export에서 1440px·390px 레이아웃, 데이터셋 전환, 재계산·필터·상세, 외부 요청 0회를 확인합니다.

새 로컬 API 측정은 별도 유료 작업입니다. [Real Eval 실행 가이드](docs/REAL_EVAL.md)의 로컬 설정과 dry-run을 먼저 확인하세요. `--confirm`이 없으면 API를 호출하지 않고, 기존 결과 파일이 있으면 덮어쓰거나 다시 과금하지 않습니다.

## 구조와 의사결정 근거

| 위치 | 역할 |
| --- | --- |
| `src/data/` | 합성 40건, 로컬 실측 JSON, 수정 가능한 가정 |
| `src/lib/` | 순수 비용·지연 집계, 스키마·규칙 채점·정책 조합 |
| `src/components/decision-board.tsx` | 정적 데이터 기반 인터랙티브 콘솔 |
| `scripts/run-real-eval.ts` | 공개 앱과 분리된 로컬 1회성 API 측정 |
| `docs/` | 문제 정의, 라우팅 정책, 설계 결정, 평가 한계 |

시작 질문과 범위는 [PRD](docs/PRD.md), 정책은 [Routing Policy](docs/ROUTING_POLICY.md), 선택 근거는 [Decisions](docs/DECISIONS.md), 측정 절차·결과 계약은 [Real Eval](docs/REAL_EVAL.md)에서 확인할 수 있습니다.

공개 파일 점검 기준과 검증 절차는 [첫 공개 준비 기록](docs/RELEASE.md)에 정리했습니다.

## License

[MIT](LICENSE). 의존 라이브러리와 외부 서비스에는 각각의 라이선스·이용 조건이 적용됩니다.
