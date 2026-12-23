import { expect, test, type Page } from "@playwright/test";
import { loadRealEval } from "../../src/lib/load-real-eval";

const realEvaluation = loadRealEval().data;

async function assertFits(page: Page) {
  const measurements = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    return {
      viewport,
      pageWidth: document.documentElement.scrollWidth,
      outside: [
        ...document.querySelectorAll<HTMLElement>(
          ".panel, .kpi-card, .strategy-option, .case-row, .detail-result, .decision-grid, .filter-bar select, .number-with-unit, .input-suffix",
        ),
      ]
        .filter((el) => el.getBoundingClientRect().height > 0)
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.left < -1 || r.right > viewport + 1;
        })
        .map((el) => el.className || el.tagName),
    };
  });
  expect(measurements.pageWidth).toBeLessThanOrEqual(measurements.viewport);
  expect(measurements.outside).toEqual([]);
}

test("static export renders without external requests, errors, or responsive overflow", async ({
  page,
}) => {
  const errors: string[] = [];
  const external: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (new URL(r.url()).origin !== "http://127.0.0.1:3100")
      external.push(r.url());
  });
  await page.goto("/");
  const realToggle = page.getByRole("button", {
    name: "로컬 실측(real-eval-v1.0)",
  });
  if (realEvaluation) await expect(realToggle).toBeEnabled();
  else {
    await expect(realToggle).toBeDisabled();
    await expect(
      page.getByText("로컬 실측 결과 미생성 — npm run eval:real -- --dry-run"),
    ).toBeVisible();
  }
  await expect(page.getByTestId("monthly-cost")).toHaveText("$41.408");
  await expect(page.getByTestId("monthly-failures")).toHaveText("500건");
  await expect(page.getByTestId("case-count")).toHaveText("40");
  await expect(
    page.getByText("P95 역전 · Hybrid가 44ms 더 느립니다."),
  ).toBeVisible();
  await assertFits(page);
  await page.locator(".assumption-panel summary").click();
  await assertFits(page);
  await page.locator(".case-row").filter({ hasText: "SYN-010" }).click();
  await expect(page.locator("#detail-SYN-010 .detail-result")).toHaveCount(4);
  await assertFits(page);
  await page.locator("#decision").scrollIntoViewIfNeeded();
  await expect(page.locator(".synthetic-banner")).toBeInViewport();
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

test("existing real data switches locally with no external requests and fits both layouts", async ({
  page,
}) => {
  test.skip(
    !realEvaluation,
    "Complete real evaluation data has not been generated.",
  );
  const external: string[] = [];
  const errors: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).origin !== "http://127.0.0.1:3100")
      external.push(request.url());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "로컬 실측(real-eval-v1.0)" }).click();
  await expect(page.locator(".synthetic-banner")).toContainText(
    "로컬 1회 실측 데이터",
  );
  await expect(page.locator(".synthetic-banner")).toContainText(
    "방문자 API 호출 0회",
  );
  await expect(page.getByTestId("case-count")).toHaveText("40");
  await expect(page.getByTestId("monthly-cost")).toHaveText("$6.766");
  await expect(page.locator(".kpi-grid")).toContainText("82.5%");
  await assertFits(page);
  await page.locator(".case-row").filter({ hasText: "SYN-002" }).click();
  await expect(page.locator("#detail-SYN-002")).toContainText(
    "gpt-4o-mini-2024-07-18",
  );
  await expect(page.locator("#detail-SYN-002")).toContainText("hallucination");
  await assertFits(page);
  await page.locator("#decision").scrollIntoViewIfNeeded();
  await expect(page.locator(".synthetic-banner")).toBeInViewport();
  await page
    .getByRole("button", { name: "합성 시나리오(synthetic-v1.0)" })
    .click();
  await expect(page.getByTestId("monthly-cost")).toHaveText("$41.408");
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test("volume, editable prices and exchange rate recalculate all strategies and restore defaults", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "100,000", exact: true }).click();
  await expect(page.getByTestId("monthly-cost")).toHaveText("$414.08");
  await expect(page.getByTestId("monthly-failures")).toHaveText("5,000건");
  await expect(
    page
      .locator(".comparison-table tbody tr")
      .filter({ hasText: "Frontier LLM" }),
  ).toContainText("$1,020.00");
  await page.getByLabel("월 요청량 requests / month").fill("10000");
  await page.locator(".assumption-panel summary").click();
  await page.getByLabel("Small 입력 단가").fill("0.4");
  await expect(page.getByTestId("monthly-cost")).toHaveText("$41.728");
  await page.getByLabel("Frontier 입력 단가").fill("6");
  await expect(page.getByTestId("monthly-cost")).toHaveText("$63.328");
  await page.getByLabel("환율 KRW/USD").fill("1000");
  await expect(page.getByTestId("monthly-cost-krw")).toHaveText("₩63,328");
  await expect(
    page.locator(".comparison-table tbody tr").filter({ hasText: "Small LLM" }),
  ).toContainText("$4.64");
  await expect(page.getByTestId("monthly-failures")).toHaveText("500건");
  await page.getByRole("button", { name: "기본값 복원" }).click();
  await expect(page.getByTestId("monthly-cost")).toHaveText("$41.408");
  await expect(page.getByTestId("monthly-cost-krw")).toHaveText("₩57,971.2");
  await page.getByRole("slider", { name: "월 요청량 슬라이더" }).fill("1000");
  await expect(page.getByTestId("monthly-cost")).toHaveText("$4.141");
  await expect(page.getByTestId("monthly-failures")).toHaveText("50건");
});

test("combined filters preserve full-set metrics and distinguish expected HITL from actual behavior", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("조회 전략").selectOption("all_frontier");
  await expect(page.getByTestId("monthly-cost")).toHaveText("$102.00");
  await expect(
    page.locator('.strategy-option[aria-pressed="true"]'),
  ).toContainText("Frontier LLM");
  await page
    .getByLabel("업무 유형", { exact: true })
    .selectOption("multi_doc_summary");
  await expect(page.getByTestId("case-count")).toHaveText("10");
  await page
    .getByLabel("실패 유형", { exact: true })
    .selectOption("missing_citation");
  await page.getByLabel("행동", { exact: true }).selectOption("hitl");
  await expect(page.getByTestId("case-count")).toHaveText("0");
  await page.getByLabel("행동", { exact: true }).selectOption("answer");
  await expect(page.getByTestId("case-count")).toHaveText("1");
  await page.locator(".case-row").filter({ hasText: "SYN-029" }).click();
  await expect(page.locator("#detail-SYN-029")).toContainText(
    "HITL과 실패 판정을 구분하세요",
  );
  await expect(page.locator("#detail-SYN-029 .case-explanation")).toContainText(
    "Frontier의 실제 행동은 answer",
  );
  await expect(
    page
      .locator("#detail-SYN-029 .detail-result")
      .filter({ hasText: "Frontier LLM" }),
  ).toContainText("correct: false");
  await expect(
    page
      .locator("#detail-SYN-029 .detail-result")
      .filter({ hasText: "Frontier LLM" }),
  ).toContainText("missing_citation");
  await expect(page.getByTestId("monthly-cost")).toHaveText("$102.00");
  await assertFits(page);
  await page
    .getByLabel("실패 유형", { exact: true })
    .selectOption("refusal_failure");
  await expect(page.getByText("조건에 맞는 사례가 없습니다.")).toBeVisible();
  await page.getByRole("button", { name: "전체 40건 보기" }).click();
  await expect(page.getByTestId("case-count")).toHaveText("40");
  await page
    .getByRole("button", { name: "SYN-029 · HITL 기대와 실패 살펴보기" })
    .click();
  await expect(page.locator("#detail-SYN-029")).toBeVisible();
});

test("zero traffic, zero frontier prices, empty and invalid inputs have explicit states", async ({
  page,
}) => {
  await page.goto("/");
  const requests = page.getByLabel("월 요청량 requests / month");
  await requests.fill("0");
  await expect(page.getByTestId("monthly-cost")).toHaveText("$0.00");
  await expect(page.getByTestId("monthly-failures")).toHaveText("0건");
  await expect(page.locator(".kpi-grid")).toContainText("N/A");
  await expect(page.locator(".kpi-grid")).toContainText("95%");
  await assertFits(page);
  await requests.fill("");
  await expect(
    page.getByRole("alert", { name: "파라미터 입력 오류" }),
  ).toContainText("월 요청량");
  await expect(page.getByTestId("monthly-cost")).toHaveCount(0);
  await requests.fill("-1");
  await expect(
    page.getByRole("alert", { name: "파라미터 입력 오류" }),
  ).toBeVisible();
  await requests.fill("1.5");
  await expect(
    page.getByRole("alert", { name: "파라미터 입력 오류" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "기본값 복원" }).click();
  await page.locator(".assumption-panel summary").click();
  await page.getByLabel("Frontier 입력 단가").fill("0");
  await page.getByLabel("Frontier 출력 단가").fill("0");
  await expect(page.locator(".kpi-grid")).toContainText("N/A");
  await assertFits(page);
  await page.getByLabel("Small 입력 단가").fill("-1");
  await expect(
    page.getByRole("alert", { name: "파라미터 입력 오류" }),
  ).toContainText("Small 입력");
});
