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
import type { FormEvent } from "react";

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
  const group =
    OPERATOR_MENU.find((g) =>
      g.items.some(
        (item) =>
          item.to !== "/operator" && (pathname === item.to || pathname.startsWith(item.to + "/")),
      ),
    ) ?? (pathname === "/operator" ? OPERATOR_MENU[0] : undefined);
  const find = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get("q") ?? "").trim();
    void navigate({ to: "/operator/clients", search: { q: q || undefined } });
  };
  return (
    <div className="operator-sheet">
      <header className="operator-sheet-bar">
        <Link to="/operator" className="operator-sheet-mark">
          FrogFlow
        </Link>
        <form className="operator-sheet-find" onSubmit={find}>
          <input name="q" aria-label="Найти магазин" placeholder="Найти магазин" />
        </form>
        <div className="operator-sheet-account">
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
      </header>
      <nav className="operator-sheet-families" aria-label="Рабочие области">
        {OPERATOR_MENU.map((g) => {
          const first = g.items.find((i) => i.to !== "/operator") ?? g.items[0]!;
          return (
            <Link key={g.id} to={first.to} data-active={group?.id === g.id ? "true" : undefined}>
              {g.title}
              {g.id === "support" && (pendingRequests ?? 0) > 0 ? (
                <span>{pendingRequests}</span>
              ) : null}
            </Link>
          );
        })}
      </nav>
      {group ? (
        <nav className="operator-sheet-pages" aria-label={group.title}>
          {group.items.map((item) => (
            <Link key={item.to} to={item.to} activeOptions={{ exact: item.exact ?? false }}>
              {item.label}
              {item.badge && (pendingRequests ?? 0) > 0 ? <span>{pendingRequests}</span> : null}
            </Link>
          ))}
        </nav>
      ) : null}
      <main className="operator-sheet-main">
        <Outlet />
      </main>
    </div>
  );
}
