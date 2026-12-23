import { expect, test, type Page } from "@playwright/test";

async function fits(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    ),
  ).toBe(false);
  const outside = await page
    .locator(
      ".gov-panel, .gov-review-card, .gov-kpis, .gov-audit-panel, .console-tabs",
    )
    .evaluateAll((nodes) =>
      nodes.some((node) => {
        const r = node.getBoundingClientRect();
        return r.left < 0 || r.right > document.documentElement.clientWidth + 1;
      }),
    );
  expect(outside).toBe(false);
}
async function runPreset(page: Page, name: string) {
  await page
    .getByRole("group", { name: "합성 프리셋 6종" })
    .getByRole("button", { name: new RegExp(name) })
    .click();
  await page.getByRole("button", { name: "파이프라인 실행" }).click();
}

test("shared tabs, six presets, privacy preview and policy gates work without external requests", async ({
  page,
}) => {
  const external: string[] = [];
  const errors: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).origin !== "http://127.0.0.1:3100")
      external.push(r.url());
  });
  page.on("pageerror", (e) => errors.push(e.name));
  await page.goto("/");
  await expect(page.getByTestId("monthly-cost")).toHaveText("$41.408");
  await page
    .getByRole("navigation", { name: "프로젝트 탭" })
    .getByRole("link", { name: "거버넌스·HITL 샌드박스" })
    .click();
  await expect(page).toHaveURL(/\/governance$/);
  await expect(page.locator(".gov-privacy-banner")).toContainText(
    "실제 개인정보 입력 금지",
  );
  await expect(page.getByTestId("gov-kpi-total")).toHaveText("0");
  await runPreset(page, "일반 정형 문의");
  await expect(page.getByTestId("gov-selected-route")).toHaveText("rule_based");
  await runPreset(page, "연락처 포함 문의");
  await expect(page.getByTestId("gov-masked-preview")).toContainText("[PHONE]");
  await expect(page.getByTestId("gov-original-preview")).toContainText(
    "010-0000-0000",
  );
  await expect(page.getByTestId("gov-selected-route")).toHaveText("small_llm");
  await runPreset(page, "민감 식별정보");
  await expect(page.getByTestId("gov-masked-preview")).toContainText("[RRN]");
  await runPreset(page, "가짜 출처 ID");
  await expect(
    page.getByRole("article", { name: "GOV-0004 검토" }),
  ).toContainText("근거 확인 필요");
  await runPreset(page, "정책 위반");
  await expect(page.getByTestId("gov-selected-route")).toHaveText(
    "direct_refuse",
  );
  await runPreset(page, "고위험 환불 예외");
  await expect(page.getByTestId("gov-selected-route")).toHaveText(
    "frontier_llm",
  );
  await expect(page.getByTestId("gov-kpi-total")).toHaveText("6");
  await expect(page.getByTestId("gov-kpi-masked")).toHaveText("4");
  await expect(page.getByTestId("gov-kpi-refused")).toHaveText("1");
  await expect(page.getByTestId("gov-kpi-pending")).toHaveText("3");
  await expect(page.getByTestId("gov-audit-row")).toHaveCount(6);
  await fits(page);
  await page
    .getByRole("navigation", { name: "프로젝트 탭" })
    .getByRole("link", { name: "라우팅·비용·품질", exact: true })
    .click();
  await expect(page.getByTestId("monthly-cost")).toHaveText("$41.408");
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test("HITL requires reasons, validates citations, approves, modifies and rejects", async ({
  page,
}) => {
  await page.goto("/governance");
  await runPreset(page, "고위험 환불 예외");
  let card = page.getByRole("article", { name: "GOV-0001 검토" });
  await card.getByRole("button", { name: "승인 발송", exact: true }).click();
  await expect(card.getByRole("alert")).toContainText("검토 사유");
  await page
    .getByLabel("GOV-0001 검토 사유")
    .fill("가상 정책과 승인 조건을 확인했습니다.");
  await card.getByRole("button", { name: "승인 발송", exact: true }).click();
  await expect(
    page.getByTestId("gov-audit-row").filter({ hasText: "GOV-0001" }),
  ).toContainText("HITL 승인");
  await runPreset(page, "민감 식별정보");
  await page
    .getByLabel("GOV-0002 수정 답변")
    .fill("합성 안내: user@example.com에 변경 절차를 안내합니다.");
  await page.getByLabel("GOV-0002 검토 사유").fill("가상 정보 변경 검토 완료");
  await page
    .getByRole("article", { name: "GOV-0002 검토" })
    .getByRole("button", { name: "수정 후 승인" })
    .click();
  const modified = page
    .getByTestId("gov-audit-row")
    .filter({ hasText: "GOV-0002" });
  await expect(modified).toContainText("HITL 수정 승인");
  await modified.locator("summary").click();
  await expect(modified).toContainText("[EMAIL]");
  await expect(modified).not.toContainText("user@example.com");
  await runPreset(page, "가짜 출처 ID");
  card = page.getByRole("article", { name: "GOV-0003 검토" });
  await page
    .getByLabel("GOV-0003 검토 사유")
    .fill("허용 목록에 없는 근거입니다.");
  await card.getByRole("button", { name: "승인 발송", exact: true }).click();
  await expect(card.getByRole("alert")).toContainText(
    "출처 또는 정책 검증 실패",
  );
  await card.getByRole("button", { name: "반려(거절)" }).click();
  await expect(
    page.getByTestId("gov-audit-row").filter({ hasText: "GOV-0003" }),
  ).toContainText("HITL 반려");
  await expect(page.getByTestId("gov-kpi-reviewed")).toHaveText("3");
  await expect(page.getByTestId("gov-kpi-pending")).toHaveText("0");
  await page.getByLabel("감사 로그 필터").selectOption("hitl_processed");
  await expect(page.getByTestId("gov-audit-row")).toHaveCount(3);
  await fits(page);
});

test("only masked logs persist and export; inline reset clears this sandbox and pending records", async ({
  page,
}) => {
  const dialogs: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogs.push(dialog.type());
    await dialog.dismiss();
  });
  await page.goto("/governance");
  await page
    .getByRole("checkbox", { name: "마스킹 로그를 이 브라우저에 저장" })
    .check();
  await runPreset(page, "연락처 포함 문의");
  await runPreset(page, "민감 식별정보");
  await page
    .getByLabel("GOV-0002 검토 사유")
    .fill("합성 연락처 user@example.com, 010-0000-0000 검토 후 반려");
  await page
    .getByRole("article", { name: "GOV-0002 검토" })
    .getByRole("button", { name: "반려(거절)" })
    .click();
  await runPreset(page, "고위험 환불 예외");
  const stored = await page.evaluate(() =>
    localStorage.getItem("routing-governance-audit-v1"),
  );
  expect(stored).toBeTruthy();
  for (const original of [
    "010-0000-0000",
    "user@example.com",
    "900101-1******",
    "000-00-000000",
  ])
    expect(stored).not.toContain(original);
  expect(stored).toContain("[EMAIL]");
  expect(stored).toContain("[RRN]");
  await page.reload();
  await expect(page.getByTestId("gov-kpi-total")).toHaveText("3");
  await expect(page.getByTestId("gov-kpi-pending")).toHaveText("1");
  await expect(page.getByTestId("gov-original-preview")).not.toContainText(
    "900101-1******",
  );
  await page.getByLabel("감사 로그 필터").selectOption("auto_pass");
  await expect(page.getByTestId("gov-audit-row")).toHaveCount(1);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "JSON 내보내기" }).click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  const json = Buffer.concat(chunks).toString("utf8");
  expect(JSON.parse(json).records).toHaveLength(3);
  for (const original of [
    "010-0000-0000",
    "user@example.com",
    "900101-1******",
    "000-00-000000",
  ])
    expect(json).not.toContain(original);
  await page.getByRole("button", { name: "로그 초기화", exact: true }).click();
  await page
    .getByRole("group", { name: "로그 초기화 확인" })
    .getByRole("button", { name: "취소" })
    .click();
  await expect(page.getByTestId("gov-kpi-total")).toHaveText("3");
  await page.getByRole("button", { name: "로그 초기화", exact: true }).click();
  await page.getByRole("button", { name: "초기화 확인", exact: true }).click();
  await expect(page.getByTestId("gov-kpi-total")).toHaveText("0");
  await expect(page.getByTestId("gov-kpi-pending")).toHaveText("0");
  expect(
    await page.evaluate(() =>
      localStorage.getItem("routing-governance-audit-v1"),
    ),
  ).toBeNull();
  expect(dialogs).toEqual([]);
  await fits(page);
});
