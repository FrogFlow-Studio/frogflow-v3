import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { operatorCheck, operatorLogout } from "@/app/operator/operator-auth.functions";
import { pendingRequestCountFn } from "@/app/operator/owner-messages.functions";
import { OPERATOR_MENU } from "@/app/operator/menu";
import { ThemeToggle } from "@/app/ui";

export const Route = createFileRoute("/operator/_authed")({
  beforeLoad: async () => {
    const { authed } = await operatorCheck();
    if (!authed) throw redirect({ to: "/operator/login" });
    return { pendingRequests: await pendingRequestCountFn().catch(() => null) };
  },
  component: Layout,
});

function Layout() {
  const navigate = useNavigate();
  const { pendingRequests } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const group = OPERATOR_MENU.find((g) =>
    g.items.some(
      (item) =>
        item.to !== "/operator" && (pathname === item.to || pathname.startsWith(item.to + "/")),
    ),
  );
  const sectionItems = group?.items.filter((i) => i.to !== "/operator") ?? [];
  const currentItem = sectionItems.find((item) => pathname === item.to);
  const selectValue =
    currentItem?.to ??
    (pathname.startsWith("/operator/clients/") ? "/operator/clients" : sectionItems[0]?.to);
  return (
    <div className="operator-workspace operator-studio">
      <div className="operator-shell">
        <aside className="operator-rail">
          <Link to="/operator" className="operator-brand">
            FrogFlow
            <small>Пульт оператора</small>
          </Link>
          <nav className="operator-primary-nav" aria-label="Рабочие области">
            <Link to="/operator" activeOptions={{ exact: true }}>
              Обзор
            </Link>
            {OPERATOR_MENU.map((g) => {
              const first = g.items.find((i) => i.to !== "/operator")!;
              return (
                <Link key={g.id} to={first.to} data-active={group?.id === g.id}>
                  {g.title}
                  {g.id === "support" && (pendingRequests ?? 0) > 0 && (
                    <span>{pendingRequests}</span>
                  )}
                </Link>
              );
            })}
          </nav>
          {group && (
            <div className="operator-context-nav">
              <p>{group.title}</p>
              <select
                className="operator-context-select input"
                aria-label="Раздел рабочей области"
                value={selectValue}
                onChange={(e) => {
                  const item = sectionItems.find((i) => i.to === e.target.value);
                  if (item) void navigate({ to: item.to });
                }}
              >
                {sectionItems.map((item) => (
                  <option key={item.to} value={item.to}>
                    {item.label}
                  </option>
                ))}
              </select>
              <nav aria-label={group.title}>
                {sectionItems.map((item) => (
                  <Link key={item.to} to={item.to} activeOptions={{ exact: true }}>
                    {item.label}
                    {item.badge && (pendingRequests ?? 0) > 0 && <span>{pendingRequests}</span>}
                  </Link>
                ))}
              </nav>
            </div>
          )}
          <div className="operator-account">
            <ThemeToggle />
            <button
              type="button"
              className="btn-ghost text-xs"
              onClick={() => {
                void operatorLogout().then(() => navigate({ to: "/operator/login" }));
              }}
            >
              Выйти
            </button>
          </div>
        </aside>
        <main className="operator-page-content" data-page={pathname.split("/")[2] ?? "overview"}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
