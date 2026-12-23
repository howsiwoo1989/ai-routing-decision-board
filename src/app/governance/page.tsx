import type { Metadata } from "next";
import GovernanceBoard from "../../components/governance-board";
import "./governance.css";

export const metadata: Metadata = {
  title: "Governance & HITL Sandbox | AI Routing Decision Board",
  description:
    "완전 합성 프리셋으로 PII 마스킹·정책 라우팅·HITL 승인·마스킹 감사 로그를 확인하는 정적 샌드박스",
};
export default function GovernancePage() {
  return <GovernanceBoard />;
}
