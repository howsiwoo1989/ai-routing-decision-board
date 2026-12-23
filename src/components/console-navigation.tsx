/** Plain same-origin links: no prefetch, tracking or remote dependencies. */
export default function ConsoleNavigation({
  active,
}: {
  active: "/" | "/governance";
}) {
  return (
    <nav className="console-tabs" aria-label="프로젝트 탭">
      <a href="/" aria-current={active === "/" ? "page" : undefined}>
        <span className="console-tab-number" aria-hidden="true">
          01
        </span>
        <span className="console-tab-label">라우팅·비용·품질</span>
      </a>
      <a
        href="/governance"
        aria-current={active === "/governance" ? "page" : undefined}
      >
        <span className="console-tab-number" aria-hidden="true">
          02
        </span>
        <span className="console-tab-label">거버넌스·HITL 샌드박스</span>
        <span className="console-tab-badge" aria-hidden="true">
          체험
        </span>
      </a>
    </nav>
  );
}
