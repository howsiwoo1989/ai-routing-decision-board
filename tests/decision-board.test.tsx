// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import DecisionBoard from "../src/components/decision-board";
import { makeTestDocument } from "./fixtures/real-eval";

afterEach(cleanup);
describe("static dataset switch", () => {
  it("disables real data and explains generation when no result exists", () => {
    render(<DecisionBoard />);
    expect(
      (
        screen.getByRole("button", {
          name: "로컬 실측(real-eval-v1.0)",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      screen.getByText(
        "로컬 실측 결과 미생성 — npm run eval:real -- --dry-run",
      ),
    ).toBeTruthy();
  });
  it("switches to test-only measured telemetry and back without creating a real artifact", () => {
    render(<DecisionBoard realEval={makeTestDocument()} />);
    expect(screen.getByTestId("monthly-cost").textContent).toBe("$41.408");
    fireEvent.click(
      screen.getByRole("button", { name: "로컬 실측(real-eval-v1.0)" }),
    );
    expect(document.querySelector(".synthetic-banner")?.textContent).toContain(
      "로컬 1회 실측 데이터",
    );
    expect(document.querySelector(".synthetic-banner")?.textContent).toContain(
      "fixture-small_llm-snapshot",
    );
    expect(document.querySelector(".synthetic-banner")?.textContent).toContain(
      "방문자 API 호출 0회",
    );
    fireEvent.change(screen.getByLabelText("조회 전략"), {
      target: { value: "all_frontier" },
    });
    expect(screen.getByTestId("monthly-cost").textContent).toBe("$10.80");
    expect(
      document.querySelector(".failure-comparison")?.textContent,
    ).not.toContain("같은 95%");
    fireEvent.click(screen.getByRole("button", { name: /SYN-001/ }));
    const detail = document.getElementById("detail-SYN-001")!;
    expect(
      within(detail).getByText("fixture-frontier_llm-snapshot"),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "합성 시나리오(synthetic-v1.0)" }),
    );
    expect(screen.getByTestId("monthly-cost").textContent).toBe("$102.00");
    expect(document.querySelector(".synthetic-banner")?.textContent).toContain(
      "완전 합성 데이터",
    );
  });
});
