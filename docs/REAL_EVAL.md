# 로컬 1회성 API 평가 · real-eval-v1.0

공개 앱은 계속 정적 JSON만 표시한다. API 호출 코드는 `scripts/run-real-eval.ts`에만 있고 브라우저 번들에 포함되지 않는다. 저장소에는 2026-12-23 UTC에 로컬에서 수집한 80/80회 완료 결과가 포함돼 있다. 최종 공개 점검은 이 기존 파일을 사용하며 API를 다시 호출하지 않는다. 테스트용 모의 응답은 실측 파일에 저장하지 않는다.

측정 모델은 gpt-4o-mini / gpt-4o이며 실제 반환 snapshot은 각 결과의 model에 보존돼 있다. 실제 토큰에 저장된 예시 단가를 적용한 1회 평가 수집 비용은 $0.0570248이다. 이는 실제 영수증 금액이나 공식 가격을 뜻하지 않는다. 요약 지표는 [README](../README.md)에 정리했다.

입력은 기존 **완전 합성 `synthetic-v1.0` 40건**이다. 실측이란 이 합성 입력에 대한 두 모델의 응답·토큰·로컬 지연 측정이며, 실제 회사 데이터나 프로덕션 성과를 뜻하지 않는다.

## 로컬 준비

Node.js 22 이상에서 `npm ci`를 실행한다. `.env.example`을 `.env.local`로 복사하고, 로컬 편집기에서 세 빈 항목을 채운다. 키를 명령줄 인자로 전달하거나 공유 문서에 붙이지 않는다.

- `OPENAI_API_KEY`: 해당 프로젝트에서 사용할 로컬 키. **이 파일에서만** 읽는다. 시스템 환경 변수로 대체하지 않는다.
- `SMALL_MODEL`, `FRONTIER_MODEL`: 본인 계정에서 사용할 수 있고 Responses API 및 Structured Outputs를 지원하는 모델 ID. 기본 모델을 임의로 선택하지 않는다.

`.gitignore`는 `.env*`와 `.env.local`을 제외하고 빈 `.env.example`만 허용한다. 키나 HTTP 오류 본문·헤더·예외 객체는 로그와 결과에 출력하지 않는다. 응답 결과에도 키가 포함되는지 저장 전 검사한다. 모델 ID만 `--small-model` / `--frontier-model`로 재정의할 수 있고 키 플래그는 지원하지 않는다.

## 실행 순서

프로젝트 루트에서 실행한다. 첫 명령 또는 플래그 생략 시에는 API 호출과 결과 파일 쓰기가 모두 없다.

```sh
npm run eval:real -- --dry-run
npm run eval:real -- --confirm
```

Windows PowerShell에서 npm이 인자 플래그를 전달하지 않는 환경은 위 두 명령의 `npm`을 `npm.cmd`로 바꾼다. 실제 실행은 시작 안내에 **CONFIRMED LOCAL RUN**이 표시되어야 한다. 모델이나 키가 없으면 실제 실행 전에 중단한다. dry-run은 키 없이도 대상 40 × 2 = 80회, 설정 모델 또는 미설정 안내, 단가 가정과 예상 비용을 표시한다.

요청은 순차 실행하며 `store: false`, 도구 사용 없음, 단건 20초 타임아웃, 최대 재시도 1회다. 네트워크 오류·타임아웃·429·5xx만 한 번 더 시도한다. 리다이렉트는 거부하며 SDK의 숨은 자동 재시도를 사용하지 않는다. **MAX_REQUESTS=80은 재시도까지 포함한 실제 전송 횟수의 상한**이다.

따라서 한 번이라도 재시도하면 80개의 고유 평가를 모두 채우지 못할 수 있다. 누락·시간초과·구조 오류·미완료 응답은 실패 정답 라벨이나 0토큰으로 꾸미지 않는다. 이때 `src/data/real-eval-v1.partial.json`에 부분 측정과 미반환 필드의 null을 기록하며 공개 실측 데이터로 사용하지 않는다. 기존 완전/부분 파일이 있으면 재과금 실수를 막기 위해 호출 전에 중단한다. 다시 실행하려면 이전 파일을 로컬에서 백업하거나 제거한다. 자동 재개는 제공하지 않는다.

## 단가와 예상 비용

모든 단가는 **수정 가능한 예시 가정($/1M tokens)**이며 공식 업체 가격을 나타내지 않는다. 기본 입력은 small $0.2/$0.8, frontier $3/$12(입력/출력), `--price-as-of 2026-12-23`, 입력 토큰 상한 가정 4,096, 실제 요청의 출력 제한 512다. 날짜는 이 예시 파라미터의 기준일이며 가격 검증 날짜를 자동 인증하는 값이 아니다.

확인한 시점의 모델별 단가로 아래 인자를 수정한 **같은 옵션을 dry-run과 confirm 양쪽에** 전달한다.

```sh
npm run eval:real -- --dry-run --price-as-of 2026-12-23 --small-input-price 0.2 --small-output-price 0.8 --frontier-input-price 3 --frontier-output-price 12 --max-input-tokens 4096 --max-output-tokens 512
```

시도당 비용 가정 = (입력 상한 가정 × 입력 단가 + 출력 제한 × 출력 단가) / 1,000,000. 정상 80회 예상 최대 = small 40회 + frontier 40회. 재시도 포함 보수적 비용 봉투 = 80 × 더 비싼 모델의 시도당 비용 가정. 기본값은 각각 **$0.786432 / $1.474560**이다.

이는 **가정에 따른 예상 최대값**이며 실제 청구 금액의 강제 상한이 아니다. 입력 토큰은 공급자 토크나이저·스키마 오버헤드와 가격 차이로 달라질 수 있다. 로컬 JSON payload 바이트 크기를 입력 상한 가정과 비교하는 사전 가드는 토크나이저 보장이 아니다. 실패/시간초과된 요청도 공급자에서 과금되었을 수 있고 토큰을 반환하지 않은 경우 비용은 미상이다. 캐시 할인·특수 과금·환율·세금은 별도 확인해야 한다.

완료 후 대시보드는 고정 토큰 평균 대신 API의 실제 `input_tokens` / `output_tokens`와 편집 단가로 월 비용을 환산한다. 이 값도 영수증상 청구 금액이 아니라 같은 업무 구성을 가정한 비용 시뮬레이션이다.

## 결과 계약과 채점

80개 평가가 모두 정상 완료되면 **`src/data/real-eval-v1.json`**을 저장한다(파일 이름에는 v1, 데이터셋 버전에는 v1.0 사용). 최상위는 `datasetVersion`, `sourceDatasetVersion`, `source: openai_local_eval`, `executedAt`, `models`, `scoringMethod: rule_auto_check`, `pricing`, `run`, `cases`다. `cases`는 기존 Golden Set과 같은 40개 ID·taskType·inputSummary·expectedTier·expectedDecision·riskLevel·4개 티어 results 구조를 유지한다. 사례의 원래 `datasetVersion: synthetic-v1.0`은 **입력 출처**이고 최상위 `real-eval-v1.0`은 평가 버전이다. 기존 Golden Set은 수정하지 않는다.

- 각 모델 결과 `measurements`에 실제 반환 `model`, `usage` 전체와 `inputTokens`, `outputTokens`, `createdAt`을 보존한다. 모델 alias를 요청한 경우에도 실제 응답 model을 별도로 기록한다.
- `latencyMs`는 HTTP 전송부터 본문 수신/파싱까지의 로컬 단조 시계 경과값, `executedAt`은 해당 시도의 로컬 UTC 시작시각이다. 이 두 필드는 API가 반환하는 필드가 아니므로 **직접 측정**하고 반올림하지 않는다. 공급자 `created_at`은 별도 `createdAt`에 원값으로 남긴다.
- `decision`, `citations`, `confidence`, `answer`, 원문 `rawOutput`을 보존한다. 모델이 JSON 대신 네이티브 거절을 반환하면 `responseKind: native_refusal`, `decision: refuse`, 미반환 confidence는 null이다. JSON 미완료·형식 오류는 정상 정답 결과로 추정하지 않는다.
- 자동 채점은 기대 행동 일치, Fxx/Dxx 식별자 포함과 미제공 식별자, 거절/HITL 표현, 태그 키워드만 검사한다. 응답 의미의 정확성이나 인용 내용의 진위를 판정하는 LLM judge는 없다.
- `autoCorrect` / `autoFailureMode`와 `correct` / `failureMode`를 처음에는 동일하게 저장한다. `actualTokens`는 집계 편의 필드, `tokenUsage`는 시도별 비용 산정 자료다. 원 측정은 `measurements`에서 확인한다.

### 수동 검토

해당 결과의 `manualReview: null`만 아래 객체로 바꿀 수 있다. 자동 점수, 실제 행동, 토큰, 지연은 수정하지 않는다. 대시보드는 검토값을 우선 적용하고 자동 점수도 상세에 남긴다.

```json
{
  "correct": false,
  "failureMode": "missing_citation",
  "reviewedAt": "2026-12-23T12:00:00.000Z",
  "note": "필수 근거 연결이 충분하지 않음"
}
```

성공이면 failureMode는 none, 실패이면 none 이외 값이어야 한다. 기대 행동과 다른 응답을 정답으로 덮어쓸 수 없다. 사람이 직접 검토한 모델 결과는 최종 품질 점수에 반영되지만 이미 저장된 hybrid 경로를 재실행하지 않는다.

### Hybrid와 rule의 출처

`small_llm` / `frontier_llm`만 API 실측이다. `rule_based`는 기존 합성 기준 결과를 `synthetic_rule_reference`로 표시한다. `hybrid_router`는 `derived_policy`이며 **추가 API 호출 0회**다.

명시적 규칙 커버리지(SYN-001~008, 011~014, 031~036)는 rule에서 종료한다. 다중 문서·고위험 불확실성은 frontier, 나머지는 small부터 시작한다. small confidence < 0.85 또는 필수 식별자 누락이면 frontier로 전환한다. frontier confidence < 0.80이면 금지 요청 거절을 유지하면서 나머지 불확실한 응답은 HITL로 전환한다. 경로는 정답 라벨로 선택하지 않는다.

에스컬레이션 시 small + frontier의 **실측 지연과 실제 토큰 비용을 모두 합산**한다. 여기에 rule 합성 지연과 20ms 라우터 가정을 더한다. 따라서 hybrid 지연은 실제 라우터 종단 측정이 아닌 조합 추정이다. 모델 두 개의 측정 수집 비용과 정책 적용 시 예상 월 비용은 서로 다르다.

## 정적 대시보드 반영

완료 JSON 또는 수동 검토를 저장한 뒤 `npm run build`로 다시 빌드하거나 로컬 개발 서버를 재시작한다. 빌드 시 파일 존재·메타데이터·40건·실측 토큰 일관성을 검증한다. 누락이면 실측 토글은 비활성화되고 지정된 dry-run 안내가 보인다. 잘못된 파일/부분 결과도 실측으로 활성화하지 않는다.

실측 전환 시 고정 배너에 날짜·실제 반환 모델명·자동 채점 방식·정적 JSON·방문자 API 호출 0회를 표시한다. 단가 초기값은 결과에 저장된 파라미터를 사용한다. 전환 시 파라미터를 해당 데이터셋 기본값으로 복원하고 사례 필터를 초기화한다. 모든 차트·사례·월 환산은 선택 데이터셋을 사용하며 합성 95%나 실패 2건을 실측값처럼 표시하지 않는다.

## 한계와 검증 범위

원 Golden Set은 완전한 원문 문서가 아니라 **행동 지침이 포함된 합성 입력 요약**이다. 답을 암시할 수 있어 정확도는 낙관적일 수 있고, 인용 식별자 존재 검사는 근거의 의미적 검증이 아니다. 실제 지식 검색/RAG 성능 평가로 해석하지 않는다. confidence는 모델 자기 보고이며 보정된 신뢰도가 아니다. 1회 지연은 콜드 스타트·네트워크·서비스 부하에 민감하고 통계적 성능 보장이 없다. 실제 업무 구성·HITL 인건비·검토 대기·트래픽 큐잉은 제외한다.

테스트는 모의 HTTP 응답만 사용하고 실측 fixture는 테스트 디렉터리에만 둔다. 실제 결과 JSON으로 위장해 생성하지 않는다. `npm test`, `npm run typecheck`, `npm run build`, `npm run test:ui`, `npm run eval:real -- --dry-run`으로 검증한다.

요청 형식 참고: [OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create.md), [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs). API JSON 스키마 요청과 네이티브 거절/미완료 처리는 이 문서를 따른다.
