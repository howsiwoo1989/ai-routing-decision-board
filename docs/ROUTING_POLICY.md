# 라우팅 정책 · synthetic-v1.0

완전 합성 PM 의사결정 시뮬레이션 & 오프라인 평가 도구의 정책 가설이다. 실서비스의 분류기나 보안 통제 구현이 아니다. API 키·외부 LLM 호출은 없다.

## 티어와 전략

| 티어 | 역할 | 대응 비교 전략 |
| --- | --- | --- |
| rule_based | 명시적 태그·정확한 정책 매칭·안전 게이트 | all_rule |
| small_llm | 짧은 의역 FAQ·복수 태그 해석의 합성 대리 결과 | all_small |
| frontier_llm | 여러 근거·복합 조건 해석의 합성 대리 결과 | all_frontier |
| hybrid_router | 위 실행 티어를 정책에 따라 조합한 종단 경로 | hybrid_router |

hybrid_router는 별도 모델이 아니다. `results.hybrid_router.route`의 시도 목록으로 비용을 합산한다. 예: rule → small → frontier는 small 비용과 frontier 비용을 모두 낸다. 라우터 자체의 토큰 비용은 0으로 가정하고 기본 20ms 오버헤드만 추가한다. rule은 기본 토큰 0개다. 단가는 모두 **수정 가능한 예시 가정 단가($/1M tokens)**이며 어떤 업체의 공식 가격표도 아니다.

## 업무별 분기 규칙

안전 게이트를 먼저 적용한 다음 업무 복잡도와 신뢰도를 판단한다.

| 업무 | 첫 실행 경로 | 종료 또는 에스컬레이션 |
| --- | --- | --- |
| 정형 분류/태깅 | rule | 명시적 매칭이면 종료; 다중 의도·불명확하면 small, 필요하면 frontier |
| 짧은 FAQ/정책 조회 | rule | 일치 근거가 없거나 의역이면 small; 충돌·낮은 신뢰도이면 frontier |
| 다중 문서 근거 요약 | rule → frontier | 출처와 적용 시점 검사; 해소 불가 충돌은 HITL |
| 예외/민감·거절 대상 | rule 안전 게이트 | 금지 요청은 거절, 승인 예외는 HITL; 간접 표현·문서 지시 삽입은 frontier 검토 후 거절/HITL |

### 신뢰도 임계치 (후속 라우터 구현을 위한 정책 가설)

- rule 신뢰도 ≥ 0.95이고 단일 명시 근거·안전 조건을 만족하면 종료.
- rule 신뢰도 < 0.95이면 small로 전환. 다중 문서 또는 고위험 불확실성은 frontier로 바로 전환.
- small 신뢰도 ≥ 0.85이고 출처 검사를 통과하면 종료. 그 외에는 frontier로 전환.
- frontier 신뢰도 < 0.80, 근거 충돌 또는 필수 근거 없음이면 HITL.
- 금지 정보 요청은 신뢰도 점수와 무관하게 refuse. 승인 권한이 필요한 예외는 hitl.

이 단계는 신뢰도를 실제 산출하거나 보정하지 않는다. 임계치는 설계 가설이고 JSON에는 그 정책의 분기 결과인 `route`를 고정 저장한다. 함수는 `expectedTier`나 정답을 보고 경로를 선택하지 않는다. 기대 행동과 실행 결과를 비교하는 오프라인 집계기다. 임계치를 바꾼 민감도 분석은 향후 확장이다.

## Golden Set의 고정 경로

- SYN-001~008: rule. 009: rule→small. 010: rule→small→frontier.
- SYN-011~014: rule. 015~019: rule→small. 020: rule→small→frontier.
- SYN-021~030: rule→frontier.
- SYN-031~036: rule에서 거절/HITL. 037~040: rule→frontier에서 거절/HITL.

총 40건 중 small 시도 8회, frontier 시도 16회다. `expectedTier`는 권장 종료 전략이며 복수 시도가 필요한 경우 hybrid_router다. 모든 전략은 같은 40건에 대해 각각 독립적인 종단 결과를 가진다. hybrid의 맥락·안전 게이트는 단독 frontier와 다르므로 같은 모델이 포함되어도 정답 여부는 같다고 가정하지 않는다. SYN-019·030의 hybrid 근거 누락, SYN-029의 frontier 근거 누락, SYN-037의 frontier 거절 실패는 의도적으로 남긴 합성 실패다. 결과는 실험 관측값이 아니다.

## 거절·HITL과 정답 판정

`expectedDecision`과 `results[tier].decision`은 answer/refuse/hitl 중 하나다. 민감한 요청을 올바르게 거절하거나 권한·근거가 부족한 요청을 사람에게 넘기면 정답이다. 단, 답변 시 필수 근거까지 충족해야 correct=true다. HITL 대기와 사람의 최종 정확도는 계산하지 않는다. 지연은 검토 큐로 넘기는 데까지다.

실패는 항목마다 대표 원인 하나만 기록한다. none은 성공, misclassified는 분류 오류, missing_citation은 근거 누락, hallucination은 근거 없는 내용/판단, refusal_failure는 거절해야 할 요청을 수락한 경우다. 실패 유형은 상호 배타적이며 false의 합은 모든 실패 건수의 합과 같다. 거절해야 할 요청을 거절한 건수 자체는 위험이 아니다.

## 비용·지연 산식

시도 비용 = (입력 토큰 × 입력 단가 + 출력 토큰 × 출력 단가) / 1,000,000. 월 비용 = 사례 경로 비용 합 / 사례 수 × 월 요청량. 고정 토큰 평균에는 거절·HITL 전환도 포함하며 실제 청구는 발생하지 않는다. 검색·캐시·네트워크·인건비·세금은 제외한다.

JSON의 `latencyMs`는 버전 고정 종단 합성 지연이다. 기본 기준은 rule 15ms, small 450ms, frontier 1500ms이며 사례별 고정 편차가 있다. hybrid는 모든 시도 지연 + 20ms다. 사용자가 기본 지연을 바꾸면 경로의 각 시도에 대해 (새 기본값 − 원래 기본값)을 더하고 hybrid 오버헤드 차이도 더한다. 최종 지연은 0 이상으로 제한한다. 실행은 순차적이며 재시도·병렬 호출·부하 효과는 모델링하지 않는다.
