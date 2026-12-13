import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { v4BuyersFn } from "@/app/admin/v4-buyer.functions";
import { v4WinbackFn } from "@/app/admin/v4-winback.functions";
import { WinbackCard } from "@/app/admin/v4-winback-card";
import { v4BirthdayFn, v4SetBuyerBirthdayFn } from "@/app/admin/v4-birthday.functions";
import { BirthdayCard } from "@/app/admin/v4-birthday-card";
import { v4SimilarFn } from "@/app/admin/v4-similar.functions";
import { SimilarCard } from "@/app/admin/v4-similar-card";
import { parseBirthdayDay, showBirthdayDay } from "@/v4/core/birthday-day";
import {
  v4BlockBuyerFn,
  v4ForgetBuyerFn,
  v4UnblockBuyerFn,
} from "@/app/admin/v4-milestone.functions";
import { canEdit, roleAllows, type AdminRole } from "@/core/auth/roles";
import type { V4BuyerRow } from "@/app/admin/v4-buyer.server";
import { intlLocale } from "@/app/i18n/admin";
import { Card, Empty, ErrorBox, PageTitle, useAction } from "@/app/ui";
import { panelT } from "@/v4/screens/panel-texts";

/**
 * «Покупатели (v4)» — раздел новой панели: покупатели магазина, новые сверху,
 * страницами по 50 («Показать ещё» берёт следующую по ключу, ничего не теряя).
 */
export const Route = createFileRoute("/admin/_authed/v4-buyers")({
  loader: async ({ context }) => {
    const [buyers, winback, birthday, similar] = await Promise.all([
      v4BuyersFn({ data: {} }),
      context.shop.modules.winback ? v4WinbackFn() : Promise.resolve(null),
      context.shop.modules.funnel ? v4BirthdayFn() : Promise.resolve(null),
      context.shop.modules.winback ? v4SimilarFn() : Promise.resolve(null),
    ]);
    return { buyers, winback, birthday, similar };
  },
  component: V4BuyersPage,
});

function V4BuyersPage() {
  const { buyers: first, winback, birthday, similar } = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const loc = intlLocale(shop.locale);
  const [more, setMore] = useState<V4BuyerRow[]>([]);
  const [next, setNext] = useState(first.state === "ready" ? first.next : null);
  const act = useAction(async () => {
    if (!next) return;
    const r = await v4BuyersFn({ data: { afterAt: next.at, afterId: next.id } });
    if (r.state !== "ready") return;
    setMore((m) => [...m, ...r.rows]);
    setNext(r.next);
  });
  if (first.state === "not_connected")
    return (
      <>
        <PageTitle title={t("buyersTitle")} subtitle={t("buyersSubtitle")} />
        <Empty>{t("notConnected")}</Empty>
      </>
    );
  const rows = [...first.rows, ...more];
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(loc) : "—");
  return (
    <>
      <PageTitle title={t("buyersTitle")} subtitle={t("buyersSubtitle")} />
      {winback ? (
        <WinbackCard initial={winback} locale={shop.locale} role={shop.role as AdminRole} />
      ) : null}
      {similar ? (
        <SimilarCard initial={similar} locale={shop.locale} role={shop.role as AdminRole} />
      ) : null}
      {birthday ? (
        <BirthdayCard initial={birthday} locale={shop.locale} role={shop.role as AdminRole} />
      ) : null}
      <Card>
        {rows.length === 0 ? (
          <Empty>{t("empty")}</Empty>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {rows.map((b) => (
              <li key={b.buyerId} className="py-2">
                <div className="font-medium">{b.name || t("buyerNoName")}</div>
                <div className="text-muted">
                  {[b.contacts, b.country, b.language].filter(Boolean).join(" · ")}
                </div>
                {b.blocked ? <div className="text-danger">{t("buyerBlocked")}</div> : null}
                {b.birthday ? (
                  <div className="text-muted">
                    {t("buyerBirthday")}: {showBirthdayDay(b.birthday)}
                  </div>
                ) : null}
                {birthday && canEdit(shop.role as AdminRole) ? (
                  <BirthdayButton
                    buyerId={b.buyerId}
                    current={b.birthday}
                    labels={{
                      set: t("buyerBirthdaySet"),
                      ask: t("buyerBirthdayAsk"),
                      bad: t("buyerBirthdayBad"),
                    }}
                    onDone={(day) =>
                      setMore((m) =>
                        m.map((x) => (x.buyerId === b.buyerId ? { ...x, birthday: day } : x)),
                      )
                    }
                  />
                ) : null}
                {canEdit(shop.role as AdminRole) ? (
                  <BlockButton
                    buyerId={b.buyerId}
                    blocked={b.blocked}
                    labels={{
                      block: t("buyerBlock"),
                      unblock: t("buyerUnblock"),
                      reason: t("buyerBlockReason"),
                    }}
                    onDone={(blocked) =>
                      setMore((m) =>
                        m.map((x) => (x.buyerId === b.buyerId ? { ...x, blocked } : x)),
                      )
                    }
                  />
                ) : null}
                {roleAllows(shop.role as AdminRole, "admin") ? (
                  <ForgetButton
                    buyerId={b.buyerId}
                    labels={{
                      forget: t("buyerForget"),
                      confirm: t("buyerForgetConfirm"),
                      done: t("buyerForgotten"),
                      open: t("buyerHasOpenOrders"),
                    }}
                    onDone={() =>
                      setMore((m) =>
                        m.map((x) => (x.buyerId === b.buyerId ? { ...x, name: null } : x)),
                      )
                    }
                  />
                ) : null}
                <div>
                  {t("buyerOrders")
                    .replace("{n}", String(b.orders))
                    .replace("{p}", String(b.paidOrders))}
                  {b.lastOrderAt ? ` · ${t("buyerLast")}: ${date(b.lastOrderAt)}` : ""}
                </div>
              </li>
            ))}
          </ul>
        )}
        {next ? (
          <button
            type="button"
            className="btn-secondary mt-3"
            disabled={act.busy}
            onClick={() => void act.run()}
          >
            {t("buyersMore")}
          </button>
        ) : null}
        <ErrorBox error={act.error} />
      </Card>
    </>
  );
}

/** День рождения покупателя (143): день и месяц через prompt; пусто — стереть. */
function BirthdayButton({
  buyerId,
  current,
  labels,
  onDone,
}: {
  buyerId: string;
  current: string | null;
  labels: { set: string; ask: string; bad: string };
  onDone: (day: string | null) => void;
}) {
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const raw = prompt(labels.ask, current ? showBirthdayDay(current) : "");
    if (raw === null) return;
    const r = await v4SetBuyerBirthdayFn({ data: { buyerId, day: raw.slice(0, 20) } });
    if (!r.ok) {
      setNote(labels.bad);
      return;
    }
    setNote(null);
    onDone(raw.trim() === "" ? null : parseBirthdayDay(raw));
    await router.invalidate();
  });
  return (
    <>
      <button
        type="button"
        className="btn-secondary mt-1 mr-2"
        disabled={act.busy}
        onClick={() => void act.run().catch(() => {})}
      >
        {labels.set}
      </button>
      {note ? <div className="text-danger">{note}</div> : null}
      <ErrorBox error={act.error} />
    </>
  );
}

/** Блок покупателя: каталог закрыт, «написать продавцу» открыта. Причина обязательна. */
function BlockButton({
  buyerId,
  blocked,
  labels,
  onDone,
}: {
  buyerId: string;
  blocked: boolean;
  labels: { block: string; unblock: string; reason: string };
  onDone: (blocked: boolean) => void;
}) {
  const router = useRouter();
  const act = useAction(async () => {
    if (blocked) {
      await v4UnblockBuyerFn({ data: { buyerId } });
      onDone(false);
    } else {
      const reason = prompt(labels.reason)?.trim();
      if (!reason) return;
      await v4BlockBuyerFn({ data: { buyerId, reason: reason.slice(0, 200) } });
      onDone(true);
    }
    await router.invalidate();
  });
  return (
    <>
      <button
        type="button"
        className="btn-secondary mt-1"
        disabled={act.busy}
        onClick={() => void act.run().catch(() => {})}
      >
        {blocked ? labels.unblock : labels.block}
      </button>
      <ErrorBox error={act.error} />
    </>
  );
}

/**
 * Обезличить по просьбе покупателя: имя, почта, его тексты и адрес стираются,
 * суммы и номера заказов остаются. Не откатывается — сначала подтверждение.
 */
function ForgetButton({
  buyerId,
  labels,
  onDone,
}: {
  buyerId: string;
  labels: { forget: string; confirm: string; done: string; open: string };
  onDone: () => void;
}) {
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    if (!confirm(labels.confirm)) return;
    const r = await v4ForgetBuyerFn({ data: { buyerId } });
    if (!r.ok) {
      setNote(r.code === "buyer_has_open_orders" ? labels.open : r.code);
      return;
    }
    setNote(labels.done);
    onDone();
    await router.invalidate();
  });
  return (
    <>
      <button
        type="button"
        className="btn-secondary mt-1 ml-2"
        disabled={act.busy}
        onClick={() => void act.run().catch(() => {})}
      >
        {labels.forget}
      </button>
      {note ? <div className="text-muted">{note}</div> : null}
      <ErrorBox error={act.error} />
    </>
  );
}
