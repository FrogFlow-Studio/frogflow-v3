import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { QueuedNotification, SendOutcome } from "../core/cases/cases";
import { openCase } from "../core/cases/cases";
import { pgliteV4, v4Db } from "../test/pg";
import {
  NOTIFY_TEXTS,
  notificationButtons,
  notificationLine,
  runNotifications,
  type NotifyDeps,
} from "./notify";

/**
 * Уведомления v4 на настоящем Postgres: дело открылось → продавцу одно
 * сообщение на его языке со ссылкой на «Сегодня»; повторный прогон не шлёт;
 * «могло дойти» не повторяется; сводка — одним сообщением; некуда слать —
 * «не отправлено»; бюджет кончился — назад в очередь, без отправки.
 */

const A = "aaaaaaaa-0000-4000-8000-0000000000d5";
const B = "bbbbbbbb-0000-4000-8000-0000000000d6";
let pg: PGlite;
const svc = () => pgliteV4(pg);
let k = 0;

type Sent = { botId: string; audience: string; text: string };
function deps(
  opts: { outcome?: SendOutcome; lang?: "ru" | "kk"; noTarget?: boolean } = {},
): NotifyDeps & { sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    db: svc(),
    panelUrl: (bot) => `https://frogflow.tech/admin/v4-today?bot=${bot}`,
    resolve: async (n: QueuedNotification) =>
      opts.noTarget
        ? null
        : {
            lang: opts.lang ?? "ru",
            send: async (text) => {
              sent.push({ botId: n.botId, audience: n.audience, text });
              return opts.outcome ?? "sent";
            },
          },
  };
}
const status = async (bot: string) =>
  (
    await pg.query<{ kind: string; status: string }>(
      "select kind, status from v4.notifications where bot_id = $1 order by id",
      [bot],
    )
  ).rows;
async function channelDown(bot: string) {
  const r = await openCase(pgliteV4(pg, { botId: bot }), {
    botId: bot,
    kind: "channel_down",
    dedupeKey: `wa-${++k}`,
    by: "watch",
  });
  if (!r.ok) throw new Error(r.code);
}
async function clear() {
  await pg.query(
    "update v4.notifications set status = 'sent', sent_at = now() where status = 'queued'",
  );
}

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("уведомления v4", () => {
  it("строки на 4 языках для всех видов дел; неизвестный вид — null", () => {
    for (const lang of ["ru", "kk", "en", "uz"] as const) {
      const n = (kind: string, params = {}): QueuedNotification => ({
        id: 1,
        botId: A,
        audience: "seller",
        kind,
        caseId: null,
        orderId: null,
        params,
      });
      expect(notificationLine(n("case_opened:receipt_review", { order_no: 274 }), lang)).toContain(
        "274",
      );
      expect(notificationLine(n("case_reminder:handoff"), lang)).toContain(
        NOTIFY_TEXTS.reminder[lang],
      );
      expect(notificationLine(n("handoff_returned"), lang)).toBe(NOTIFY_TEXTS.returned[lang]);
      expect(
        notificationLine(n("club_renew_reminder", { ends_at: "2026-12-01T00:00:00Z" }), lang),
      ).toMatch(/2026/);
      expect(notificationLine(n("nonsense"), lang)).toBeNull();
      expect(
        notificationLine(n("case_opened:seller_request", { reason: "window_closed" }), lang),
      ).toBe(NOTIFY_TEXTS.windowClosed[lang]);
      // Шаг воронки не исполнить (15.7): продавец узнаёт, какая воронка.
      const broken = notificationLine(
        n("case_opened:seller_request", { reason: "funnel_broken", funnel: "Весна" }),
        lang,
      );
      expect(broken).toBe(NOTIFY_TEXTS.funnelBroken[lang].replace("{funnel}", "Весна"));
    }
  });

  it("«снова в наличии» и «напоминание» уходят покупателю с кнопкой карточки (16.4)", () => {
    const order = "11111111-0000-4000-8000-000000000016";
    const product = "22222222-0000-4000-8000-000000000016";
    const buyer = (kind: string, params: Record<string, unknown>): QueuedNotification => ({
      id: 1,
      botId: A,
      audience: "buyer",
      kind,
      caseId: null,
      orderId: kind === "fulfill_remind" ? order : null,
      params,
    });
    for (const lang of ["ru", "kk", "en", "uz"] as const) {
      expect(
        notificationButtons(
          buyer("waitlist_back", { product_id: product, title: "Торт" }),
          lang,
        ).map((b) => b.data),
      ).toEqual([`open:${product}`]);
      expect(
        notificationButtons(buyer("fulfill_remind", { on: "2026-12-20" }), lang).map((b) => b.data),
      ).toEqual([`order:${order}`]);
    }
    for (const lang of ["ru", "kk", "en", "uz"] as const) {
      const step: QueuedNotification = {
        ...buyer("fulfill_step", { step: "ready", order_no: 41 }),
        orderId: order,
      };
      expect(notificationButtons(step, lang).map((b) => b.data)).toEqual([`order:${order}`]);
      expect(notificationLine(step, lang)).toMatch(/^№41\n\S/);
    }
    expect(
      notificationLine(
        { ...buyer("fulfill_step", { step: "ready", order_no: 41 }), orderId: order },
        "ru",
      ),
    ).toBe("№41\nГотов");
    expect(notificationLine(buyer("fulfill_step", { step: "ready" }), "ru")).toBeNull();
    // Без заказа кнопке открывать нечего — её нет.
    expect(
      notificationButtons(
        { ...buyer("fulfill_remind", { on: "2026-12-20" }), orderId: null },
        "ru",
      ),
    ).toEqual([]);
  });

  it("окно закрыто: продавцу пишем, что покупателю не отправили", async () => {
    await clear();
    const opened = await openCase(pgliteV4(pg, { botId: A }), {
      botId: A,
      kind: "seller_request",
      dedupeKey: `win-${++k}`,
      by: "notify",
      detail: { reason: "window_closed", channel: "instagram", notification: "receipt_decided" },
    });
    if (!opened.ok) throw new Error(opened.code);
    const d = deps({ lang: "ru" });
    const r = await runNotifications(d, "now");
    expect(r.sent).toBe(1);
    expect(d.sent).toHaveLength(1);
    expect(d.sent[0]!.text).toContain(NOTIFY_TEXTS.windowClosed.ru);
    expect(d.sent[0]!.audience).toBe("seller");
  });

  it("дело открылось → одно сообщение продавцу на его языке со ссылкой; повтор ничего не шлёт", async () => {
    await clear();
    const before = (await status(A)).length;
    await channelDown(A);
    const d = deps({ lang: "kk" });
    const r = await runNotifications(d, "now");
    expect(r.sent).toBe(1);
    expect(d.sent).toHaveLength(1);
    expect(d.sent[0]!.text).toContain("Арна үнсіз");
    expect(d.sent[0]!.text).toContain(`v4-today?bot=${A}`);
    expect((await status(A)).slice(before)).toEqual([
      { kind: "case_opened:channel_down", status: "sent" },
    ]);
    const again = deps();
    await runNotifications(again, "now");
    expect(again.sent).toEqual([]);
  });

  it("«могло дойти» — отмечено «неизвестно», второй раз не шлём", async () => {
    await clear();
    await channelDown(A);
    const d = deps({ outcome: "unknown" });
    expect((await runNotifications(d, "now")).unknown).toBe(1);
    const again = deps();
    await runNotifications(again, "now");
    expect(again.sent).toEqual([]);
    expect((await status(A)).at(-1)!.status).toBe("unknown");
  });

  it("отправка бросила исключение — «неизвестно», не повторяем", async () => {
    await clear();
    await channelDown(B);
    const d = deps();
    d.resolve = async () => ({
      lang: "ru",
      send: async () => {
        throw new Error("ETIMEDOUT");
      },
    });
    expect((await runNotifications(d, "now")).unknown).toBe(1);
    expect((await status(B)).at(-1)!.status).toBe("unknown");
  });

  it("некуда слать (чат продавца не подключён) — «не отправлено»", async () => {
    await clear();
    await channelDown(A);
    expect((await runNotifications(deps({ noTarget: true }), "now")).failed).toBe(1);
    expect((await status(A)).at(-1)!.status).toBe("failed");
  });

  it("сводка: несколько уведомлений магазина — одно сообщение списком", async () => {
    await clear();
    for (const i of [1, 2, 3])
      await pg.query("select v4.notify($1, 'seller', 'digest', 'handoff_returned', $2)", [
        A,
        `dg-${i}`,
      ]);
    await pg.query("select v4.notify($1, 'seller', 'digest', 'handoff_returned', 'dg-b')", [B]);
    const d = deps();
    const r = await runNotifications(d, "digest");
    expect(r.sent).toBe(4);
    expect(d.sent.map((s) => s.botId).sort()).toEqual([A, B].sort());
    const toA = d.sent.find((s) => s.botId === A)!.text;
    expect(toA.split("\n").filter((l) => l.startsWith("• "))).toHaveLength(3);
    expect(toA).toContain("Сводка за ночь");
  });

  it("бюджет кончился — не отправленное возвращается в очередь и уходит в следующий раз", async () => {
    await clear();
    await channelDown(A);
    await channelDown(B);
    let t = 0;
    const d = deps();
    d.budgetMs = 30_000;
    d.perSendMs = 10_000;
    d.now = () => t;
    const send = d.resolve;
    d.resolve = async (n) => {
      t += 25_000;
      return send(n);
    };
    const r = await runNotifications(d, "now");
    expect(r).toMatchObject({ sent: 1, released: 1 });
    const later = deps();
    expect((await runNotifications(later, "now")).sent).toBe(1);
    expect(later.sent).toHaveLength(1);
  });

  it("арендатору рассылка недоступна", async () => {
    await expect(
      pgliteV4(pg, { botId: A }).call("release_notification", { p_id: 1 }),
    ).rejects.toThrow(/permission/);
  });

  it("покупателю некуда или нечего слать — продавцу одно дело «напишите сами» (16.2)", async () => {
    await clear();
    const buyer = (
      await pg.query<{ id: string }>("insert into v4.buyers (bot_id) values ($1) returning id", [B])
    ).rows[0]!.id;
    await pg.query(
      `select v4.notify($1, 'buyer', 'now', 'seller_reply', 'u162-a', null, null,
         jsonb_build_object('buyer_id', $2::text, 'text', 'Готово'))`,
      [B, buyer],
    );
    // Текст не собрался: вид известен, а параметров не хватает.
    await pg.query(
      `select v4.notify($1, 'buyer', 'now', 'seller_reply', 'u162-b', null, null,
         jsonb_build_object('buyer_id', $2::text))`,
      [B, buyer],
    );
    const d = deps({ noTarget: true });
    await runNotifications(d, "now");
    const cases = await pg.query<{ reason: string; why: string }>(
      `select detail->>'reason' reason, detail->>'why' why from v4.cases
        where bot_id = $1 and buyer_id = $2 order by dedupe_key`,
      [B, buyer],
    );
    // По делу на уведомление: продавец видит, что именно не дошло.
    expect(cases.rows).toEqual([
      { reason: "notify_undelivered", why: "no_address" },
      { reason: "notify_undelivered", why: "no_address" },
    ]);
    // Второй прогон дело не плодит.
    await runNotifications(deps({ noTarget: true }), "now");
    const again = await pg.query("select 1 from v4.cases where bot_id = $1 and buyer_id = $2", [
      B,
      buyer,
    ]);
    expect(again.rows).toHaveLength(2);
    // Строка продавцу по такому делу — понятная, на 4 языках.
    for (const lang of ["ru", "kk", "en", "uz"] as const)
      expect(
        notificationLine(
          {
            id: 1,
            botId: B,
            audience: "seller",
            kind: "case_opened:seller_request",
            params: { reason: "notify_undelivered" },
            orderId: null,
            caseId: null,
          } as unknown as QueuedNotification,
          lang,
        ),
      ).toBeTruthy();
  });
});
