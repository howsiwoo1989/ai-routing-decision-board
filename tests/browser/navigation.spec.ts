import { expect, test } from "@playwright/test";

test("mode pills, hero CTA and preset shortcut are visible, keyboard accessible and local", async ({
  page,
}) => {
  const external: string[] = [];
  const errors: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).origin !== "http://127.0.0.1:3100")
      external.push(request.url());
  });
  page.on("pageerror", (error) => errors.push(error.name));
  await page.goto("/");
  const tabs = page.getByRole("navigation", { name: "프로젝트 탭" });
  const routing = tabs.getByRole("link", {
    name: "라우팅·비용·품질",
    exact: true,
  });
  const governance = tabs.getByRole("link", {
    name: "거버넌스·HITL 샌드박스",
    exact: true,
  });
  await expect(routing).toHaveAttribute("aria-current", "page");
  await expect(tabs.locator(".console-tab-number")).toHaveText(["01", "02"]);
  await expect(governance.locator(".console-tab-badge")).toHaveText("체험");
  const singleLineLabels = await tabs
    .locator(".console-tab-label")
    .evaluateAll((labels) =>
      labels.every((label) => {
        const style = getComputedStyle(label);
        return (
          label.scrollWidth <= label.clientWidth &&
          label.getBoundingClientRect().height <=
            parseFloat(style.lineHeight) + 1
        );
      }),
    );
  expect(singleLineLabels).toBe(true);
  const cta = page.getByRole("link", {
    name: "거버넌스·HITL 5단계 직접 체험 →",
    exact: true,
  });
  await expect(cta).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.keyboard.press("Tab");
  await routing.focus();
  await expect(routing).toBeFocused();
  await expect(routing).toHaveCSS("outline-style", "solid");
  await cta.click();
  await expect(page).toHaveURL(/\/governance$/);
  await expect(
    page
      .getByRole("navigation", { name: "프로젝트 탭" })
      .getByRole("link", { name: "거버넌스·HITL 샌드박스", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page
    .getByRole("link", { name: "프리셋 선택으로 이동 ↓", exact: true })
    .click();
  await expect(page).toHaveURL(/\/governance#gov-presets$/);
  const presets = page.getByRole("group", { name: "합성 프리셋 6종" });
  await expect
    .poll(async () => {
      const target = await presets.boundingBox();
      const banner = await page.locator(".gov-privacy-banner").boundingBox();
      return (
        target !== null &&
        banner !== null &&
        target.y >= banner.y + banner.height - 1 &&
        target.y + target.height <= page.viewportSize()!.height + 1
      );
    })
    .toBe(true);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    ),
  ).toBe(false);
  await page
    .getByRole("navigation", { name: "프로젝트 탭" })
    .getByRole("link", { name: "라우팅·비용·품질", exact: true })
    .click();
  await expect(page.getByTestId("monthly-cost")).toHaveText("$41.408");
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});
