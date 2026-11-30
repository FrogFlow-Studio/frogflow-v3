import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { adminSearchFn } from "@/app/admin/customers.functions";
import { v4AssistantFn } from "@/app/admin/v4-assistant.functions";
import { v4SearchFn } from "@/app/admin/v4-search.functions";
import { adminT } from "@/app/i18n/admin";
import type { Locale } from "@/core/i18n/locale";
import { formatMoneyUi } from "@/core/money/money";
import { searchSettings } from "@/app/admin/settings/palette";
import type { SettingsShop } from "@/app/admin/settings/registry";
import { searchSections } from "@/core/search/search-sections";

type Results = Awaited<ReturnType<typeof adminSearchFn>>;
type Results4 = Awaited<ReturnType<typeof v4SearchFn>>;
type Item = { label: string; hint: string; go: () => void; keepOpen?: boolean };
type Turn = { who: "me" | "ai"; text: string; confirm?: boolean; failed?: boolean };

/**
 * Поиск по админке: ⌘K / Ctrl+K — заказ по номеру или имени, товар,
 * покупатель; стрелки и Enter, Esc — закрыть. Запрос — с паузой 200 мс.
 * В магазине v4 — ещё и «Спросить помощника» (план 2А): ответ в той же палитре,
 * у предложений из 4 случаев — кнопки «Да» / «Нет».
 */
export function CommandPalette({
  locale,
  sections,
  shop,
  actions = [],
  assistant = false,
  v4 = false,
}: {
  locale: Locale;
  /** Разделы, доступные этой роли (из меню): поиск по названию раздела. */
  sections: Array<{ label: string; to: string; hash?: string }>;
  /** Роль и модули магазина: какие настройки показать в поиске. */
  shop: SettingsShop;
  /** «Создать» (Ж5): новый заказ, товар, рассылка… — только то, что роль и модули позволяют. */
  actions?: Array<{ label: string; to: string; params?: Record<string, string> }>;
  /** Магазин на v4 и роль не бухгалтер: в палитре есть помощник. */
  assistant?: boolean;
  /** Магазин на v4 или страница v4 (магазин в тени): поиск по базе v4 (055), переходы на страницы v4. */
  v4?: boolean;
}) {
  const t = adminT(locale);
  const searchEntities = shop.vertical !== "print3d";
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Results | null>(null);
  const [res4, setRes4] = useState<Results4 | null>(null);
  const [sel, setSel] = useState(0);
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [chat, setChat] = useState<Turn[] | null>(null);
  const [busy, setBusy] = useState(false);

  const askAssistant = async (text: string) => {
    const said = text.trim();
    if (!said || busy) return;
    setChat((c) => [...(c ?? []), { who: "me", text: said }]);
    setQ("");
    setBusy(true);
    try {
      const r = await v4AssistantFn({ data: { text: said, lang: locale } });
      const turn: Turn =
        r.state === "reply"
          ? { who: "ai", text: r.text, confirm: r.confirm }
          : {
              who: "ai",
              text: t(
                r.state === "off"
                  ? "palette.assistantOff"
                  : r.state === "not_v4"
                    ? "palette.assistantNotV4"
                    : "palette.assistantNoAccess",
              ),
            };
      setChat((c) => [...(c ?? []), turn]);
    } catch {
      setChat((c) => [
        ...(c ?? []),
        { who: "ai", text: t("palette.assistantFailed"), failed: true },
      ]);
    } finally {
      setBusy(false);
      setTimeout(() => input.current?.focus(), 0);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    };
    // Кнопка «Поиск» на телефоне (admin._authed) открывает палитру этим событием.
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("admin:search", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("admin:search", onOpen);
    };
  }, []);
  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 0);
    else {
      setQ("");
      setRes(null);
      setFailed(false);
      setChat(null);
    }
  }, [open]);
  useEffect(() => {
    if (!searchEntities || !q.trim() || chat) {
      setFailed(false);
      setRes4(null);
      return setRes(null);
    }
    let live = true;
    const timer = setTimeout(() => {
      if (v4)
        v4SearchFn({ data: { q } })
          .then((r) => live && (setRes4(r), setFailed(false), setSel(0)))
          .catch(() => live && (setRes4(null), setFailed(true)));
      else
        adminSearchFn({ data: { q } })
          .then((r) => live && (setRes(r), setFailed(false), setSel(0)))
          .catch(() => live && (setRes(null), setFailed(true)));
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, searchEntities, chat, v4]);

  const close = () => setOpen(false);
  const sectionItems: Item[] = searchSections(sections, q).map((x) => ({
    label: x.label,
    hint: t("palette.section"),
    go: () => void navigate({ to: x.to as never, hash: x.hash }),
  }));
  // Настройка открывается сразу на своей теме: якорь `#id` страница настроек разворачивает сама.
  const settingItems: Item[] = searchSettings(shop, q, t).map((x) => ({
    label: x.label,
    hint: `${t("palette.setting")} · ${x.theme}`,
    go: () => void navigate({ to: x.to as never, hash: x.hash }),
  }));
  // Пустой запрос — все действия «Создать»; с запросом — подходящие по названию, выше всего прочего.
  const needle = q.trim().toLowerCase();
  const actionItems: Item[] = actions
    .filter((a) => !needle || a.label.toLowerCase().includes(needle))
    .map((a) => ({
      label: a.label,
      hint: t("create.title"),
      go: () => void navigate({ to: a.to as never, params: a.params as never }),
    }));
  const more = (
    label: string,
    to: "/admin/orders" | "/admin/customers" | "/admin/products",
  ): Item => ({
    label: `${label} «${q.trim()}»`,
    hint: "→",
    go: () => void navigate({ to, search: { q: q.trim() } as never }),
  });
  const askItem: Item[] =
    assistant && q.trim()
      ? [
          {
            label: `${t("palette.ask")}: «${q.trim()}»`,
            hint: t("palette.assistant"),
            keepOpen: true,
            go: () => void askAssistant(q),
          },
        ]
      : [];
  // Магазин v4: заказ ведёт в «Заказы (v4)» с номером, товар — в каталог, покупатель —
  // в «Покупатели (v4)»; «ещё» — в раздел целиком (по имени раздел «Заказы» не ищет).
  const found4: Item[] =
    res4?.state === "ready"
      ? [
          ...res4.orders.map((o) => ({
            label: `#${o.no}${o.buyerName ? ` · ${o.buyerName}` : ""}`,
            hint: formatMoneyUi(o.totalMinor / 100, o.currency),
            go: () =>
              void navigate({
                to: "/admin/v4-orders",
                search: { filter: "all", no: o.no } as never,
              }),
          })),
          ...res4.products.map((p) => ({
            label: p.title,
            hint: t("palette.product"),
            go: () => void navigate({ to: "/admin/v4-catalog" }),
          })),
          ...res4.buyers.map((b) => ({
            label: b.name ?? t("palette.buyerNoName"),
            hint: b.contacts ?? "",
            go: () => void navigate({ to: "/admin/v4-buyers" }),
          })),
          ...(res4.ordersMore
            ? [
                {
                  label: t("nav.v4Orders"),
                  hint: t("palette.section"),
                  go: () => void navigate({ to: "/admin/v4-orders" }),
                },
              ]
            : []),
          ...(res4.productsMore
            ? [
                {
                  label: t("nav.v4Catalog"),
                  hint: t("palette.section"),
                  go: () => void navigate({ to: "/admin/v4-catalog" }),
                },
              ]
            : []),
          ...(res4.buyersMore
            ? [
                {
                  label: t("nav.v4Buyers"),
                  hint: t("palette.section"),
                  go: () => void navigate({ to: "/admin/v4-buyers" }),
                },
              ]
            : []),
        ]
      : [];
  const found: Item[] =
    searchEntities && v4 && res4
      ? [...actionItems, ...sectionItems, ...settingItems, ...found4]
      : searchEntities && res
        ? [
            ...actionItems,
            ...sectionItems,
            ...settingItems,
            ...res.orders.map((o) => ({
              label: `#${o.no} · ${o.name}`,
              hint: formatMoneyUi(o.total, o.currency),
              go: () => void navigate({ to: "/admin/orders/$id", params: { id: String(o.id) } }),
            })),
            ...res.products.map((p) => ({
              label: p.name,
              hint: t("palette.product"),
              go: () => void navigate({ to: "/admin/products/$id", params: { id: p.id } }),
            })),
            ...res.customers.map((c) => ({
              label: c.name,
              hint: [c.platform, c.phone].filter(Boolean).join(" · "),
              go: () => void navigate({ to: "/admin/customers/$key", params: { key: c.key } }),
            })),
            ...(res.ordersMore ? [more(t("palette.allOrders"), "/admin/orders")] : []),
            ...(res.productsMore ? [more(t("palette.allProducts"), "/admin/products")] : []),
            ...(res.customersMore ? [more(t("palette.allCustomers"), "/admin/customers")] : []),
          ]
        : [...actionItems, ...sectionItems, ...settingItems];
  // Вопрос словами (больше двух слов) — сначала помощник, короткий запрос — сначала поиск.
  const wordy = q.trim().split(/\s+/).length > 2;
  const items: Item[] = chat ? [] : wordy ? [...askItem, ...found] : [...found, ...askItem];
  const lastAi = chat?.filter((x) => x.who === "ai").at(-1);
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-label={t("palette.title")}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 px-3 pt-16 md:pt-24"
      onClick={close}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-lg border border-line bg-bg shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={input}
          className="w-full border-b border-line bg-transparent px-4 py-3 outline-none"
          placeholder={
            chat
              ? t("palette.ask")
              : t(searchEntities ? "palette.placeholder" : "settings.print3d.search")
          }
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSel((s) => Math.min(items.length - 1, s + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSel((s) => Math.max(0, s - 1));
            } else if (e.key === "Enter" && chat) {
              void askAssistant(q);
            } else if (e.key === "Enter" && items[sel]) {
              items[sel]!.go();
              if (!items[sel]!.keepOpen) close();
            }
          }}
        />
        {chat && (
          <div
            className="max-h-80 space-y-2 overflow-y-auto px-4 py-3 text-sm"
            aria-live="polite"
            aria-label={t("palette.assistant")}
          >
            {chat.map((m, i) => (
              <p
                key={i}
                className={
                  m.who === "me"
                    ? "ml-8 whitespace-pre-wrap rounded-md bg-surface-2 px-3 py-2"
                    : `mr-8 whitespace-pre-wrap px-1 ${m.failed ? "text-danger" : ""}`
                }
              >
                {m.text}
              </p>
            ))}
            {busy && <p className="px-1 text-muted">{t("palette.assistantThinking")}</p>}
            {!busy && lastAi?.confirm && chat.at(-1) === lastAi && (
              <div className="flex gap-2 px-1">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void askAssistant(t("palette.yes"))}
                >
                  {t("palette.yes")}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void askAssistant(t("palette.no"))}
                >
                  {t("palette.no")}
                </button>
              </div>
            )}
          </div>
        )}
        <ul className="max-h-80 overflow-y-auto">
          {failed && <li className="px-4 py-3 text-sm text-danger">{t("palette.failed")}</li>}
          {q.trim() && (res || res4 || !searchEntities) && items.length === 0 && (
            <li className="px-4 py-3 text-sm text-muted">{t("palette.empty")}</li>
          )}
          {items.map((it, i) => (
            <li key={i}>
              <button
                className={`flex w-full justify-between gap-3 px-4 py-2 text-left text-sm ${i === sel ? "bg-surface-2" : ""}`}
                onMouseEnter={() => setSel(i)}
                onClick={() => {
                  it.go();
                  if (!it.keepOpen) close();
                }}
              >
                <span className="truncate">{it.label}</span>
                <span className="shrink-0 text-muted">{it.hint}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">{t("palette.hint")}</p>
      </div>
    </div>
  );
}
