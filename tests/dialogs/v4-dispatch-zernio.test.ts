import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Tenant } from "@/core/tenant/types";
import { pgliteV4, v4Db } from "@/v4/test/pg";

/**
 * Золотой диалог v4 целиком через вебхук Zernio (dispatchV4Zernio), а не через
 * ход магазина напрямую: Direct Instagram и WhatsApp от «/start» до чека,
 * повтор того же события и комментарий под постом. Откуда: разбор v4, п. 34.4
 * («на каждый вход покупателя один диалоговый тест через dispatchV4Zernio»).
 * Подменены только внешние двери: Zernio (запись карточек), PostgREST →
 * PGlite под ролью арендатора, хранилище чеков, скачивание фото.
 */

let pg: PGlite;
const BOT = "f0f0f0f0-0000-4000-8000-000000000344";
type Card = { conversation: string; channel: string; text: string; data: string[] };
const cards: Card[] = [];
const proofs = new Map<string, Uint8Array>();
let photoFetches = 0;

vi.mock("@/config/env", () => ({ env: () => ({ TELEGRAM_API_BASE: undefined }) }));
vi.mock("@/core/db/client.server", () => ({
  tenantDb: (botId: string) => ({ __bot: botId }),
  serviceDb: () => ({
    __svc: true,
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array) => {
          proofs.set(`${bucket}/${path}`, bytes);
          return { error: null };
        },
      }),
    },
  }),
}));
vi.mock("@/v4/core/db", async (orig) => {
  const real = await orig<typeof import("@/v4/core/db")>();
  return {
    ...real,
    postgrestV4Db: (c: { __bot?: string }) =>
      c.__bot ? pgliteV4(pg, { botId: c.__bot }) : pgliteV4(pg),
  };
});
vi.mock("@/v4/channels/senders.server", async (orig) => {
  const real = await orig<typeof import("@/v4/channels/senders.server")>();
  return {
    ...real,
    postZernioCard: async (
      to: { conversationId: string; channel: string },
      message: { text: string; buttons: { data: string }[] },
    ) => {
      cards.push({
        conversation: to.conversationId,
        channel: to.channel,
        text: message.text,
        data: message.buttons.map((b) => b.data),
      });
      return { outcome: "sent" as const, messageId: `m${cards.length}` };
    },
  };
});
vi.mock("@/core/notify/recipients", () => ({ adminRecipients: async () => [] }));
vi.mock("@/core/settings/settings", async (orig) => {
  const real = await orig<typeof import("@/core/settings/settings")>();
  return { ...real, getSettings: async () => ({ admin_locale: "ru" }) };
});
vi.mock("@/v4/channels/shop-config.server", async (orig) => {
  const real = await orig<typeof import("@/v4/channels/shop-config.server")>();
  return {
    ...real,
    handoverFacts: async () => ({
      pickup: true,
      delivery: true,
      zones: [],
      dates: [],
      today: "2026-12-01",
    }),
  };
});
vi.mock("@/v4/channels/pay-link.server", () => ({
  v4PayLinker: async () => async () => null,
  v4GatewayReady: () => async () => false,
}));
vi.mock("@/channels/zernio/automations.server", () => ({ getAutomationsMeta: async () => ({}) }));
vi.mock("@/core/tenant/resolve.server", () => ({
  tenantContext: (tenant: Tenant) => ({
    tenant,
    appUrl: "https://frogflow.tech",
    timezone: "Asia/Almaty",
    db: {},
    secrets: { telegramToken: () => "tok" },
  }),
}));

const tenant = {
  id: BOT,
  vertical: "courses",
  modules: { dm_shop: true, wa_shop: true },
  settings: { served_by: "v4" },
} as unknown as Tenant;

let n = 0;
/**
 * Событие Zernio как оно приходит: нажатие — в КОРНЕ события (`metadata`), подпись
 * кнопки — в `message.text`. Instagram — postback, WhatsApp — button_reply.
 */
const dm = (
  platform: "instagram" | "whatsapp",
  sender: string,
  message: { text?: string; button?: string; photo?: string },
) => ({
  id: `evt-${++n}`,
  event: "message.received",
  account: { accountId: `acc-${platform}`, platform },
  message: {
    platform,
    direction: "incoming",
    conversationId: `conv-${platform}-${sender}`,
    sender: { id: sender },
    text: message.button ? "Кнопка" : (message.text ?? ""),
    ...(message.photo ? { attachments: [{ type: "image", url: message.photo }] } : {}),
  },
  ...(message.button
    ? {
        metadata:
          platform === "instagram"
            ? { postbackPayload: message.button, postbackTitle: "Кнопка" }
            : { interactiveType: "button_reply", interactiveId: message.button },
      }
    : {}),
});

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [BOT]);
  await pg.query(
    `insert into v4.payment_methods (bot_id, kind, country, currency, details)
     values ($1, 'transfer', 'KZ', 'KZT', 'Kaspi Gold 4400 0000 1111 2222')`,
    [BOT],
  );
  await pg.query(
    `insert into v4.products (bot_id, title, kind, base_price_minor, physical)
     values ($1, 'Курс письма', 'file', 990000, false)`,
    [BOT],
  );
  vi.stubGlobal("fetch", async (url: string) => {
    photoFetches++;
    const bytes = url.includes("instagram") ? [2, 7, 1, 8] : [1, 6, 1, 8];
    return new Response(new Uint8Array(bytes), { headers: { "content-type": "image/jpeg" } });
  });
}, 60_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  await pg?.close();
});

describe("диалог v4 через вебхук Zernio", () => {
  for (const platform of ["instagram", "whatsapp"] as const) {
    it(`${platform}: от «/start» до чека на проверке, повтор события — без второй карточки`, async () => {
      const { dispatchV4Zernio } = await import("@/v4/channels/dispatch.server");
      const who = platform === "instagram" ? "ig-buyer" : "77010000344";
      const conv = `conv-${platform}-${who}`;
      const last = () => cards.filter((c) => c.conversation === conv).at(-1)!;
      const tap = async (button: string) =>
        expect(await dispatchV4Zernio(BOT, dm(platform, who, { button }), tenant)).toMatchObject({
          kind: "silent",
          reason: "shop",
        });

      await dispatchV4Zernio(BOT, dm(platform, who, { text: "/start" }), tenant);
      expect(last().channel).toBe(platform);
      expect(last().text).toContain("Курс письма");
      const open = last().data.find((d) => d.startsWith("open:"))!;
      await tap(open);
      expect(last().text).toContain("9900.00 KZT");
      await tap("lang:ru");
      await tap("country:KZ");
      await tap("pay:transfer");
      expect(last().text).toContain("Kaspi Gold 4400 0000 1111 2222");
      const receipt = last().data.find((d) => d.startsWith("receipt:"))!;
      expect(receipt).toMatch(/^receipt:[0-9a-f-]{36}$/);

      const again = dm(platform, who, { button: receipt });
      const before = cards.length;
      await dispatchV4Zernio(BOT, again, tenant);
      await dispatchV4Zernio(BOT, again, tenant);
      expect(cards.length).toBe(before + 1);

      const fetched = photoFetches;
      const shot = dm(platform, who, { photo: `https://cdn.zernio.test/${platform}/receipt.jpg` });
      await dispatchV4Zernio(BOT, shot, tenant);
      await dispatchV4Zernio(BOT, shot, tenant);
      expect(photoFetches - fetched).toBe(1);
      const rows = await pg.query<{ path: string }>(
        `select r.storage_path path from v4.receipts r
         join v4.orders o on o.id = r.order_id
         join v4.buyer_channels c on c.bot_id = o.bot_id and c.buyer_id = o.buyer_id
         where r.bot_id = $1 and c.channel = $2 and c.external_id = $3`,
        [BOT, platform, who],
      );
      expect(rows.rows).toHaveLength(1);
      expect(Array.from(proofs.get(`payment-proofs/${rows.rows[0]!.path}`) ?? [])).toEqual(
        platform === "instagram" ? [2, 7, 1, 8] : [1, 6, 1, 8],
      );
    });
  }

  it("комментарий в Instagram: вебхук → ответ под постом и Direct из крона, повтор события — без второй отправки", async () => {
    const { dispatchV4Zernio } = await import("@/v4/channels/dispatch.server");
    const { runCommentSends } = await import("@/v4/channels/comments");
    await pg.query(
      `insert into v4.comment_rules (bot_id, post_id, match_mode, keywords, public_reply, dm_first)
       values ($1, 'post-344', 'contains', '{хочу}', 'Написала вам в Direct', 'Ответьте «+», пришлю ссылку.')`,
      [BOT],
    );
    const event = {
      id: "evt-comment-344",
      event: "comment.received",
      account: { accountId: "acc-instagram", platform: "instagram" },
      post: { id: "post-344" },
      comment: { id: "c-344", commenterId: "ig-commenter", text: "Хочу курс" },
    };
    expect(await dispatchV4Zernio(BOT, event, tenant)).toMatchObject({
      kind: "comment",
      verdict: "rule",
    });
    expect(await dispatchV4Zernio(BOT, event, tenant)).toMatchObject({ kind: "duplicate" });
    const sent: { kind: string; to: string; text: string; account: string | null }[] = [];
    const later = () => new Date(Date.now() + 5 * 60_000);
    for (let run = 0; run < 2; run++)
      await runCommentSends(
        pgliteV4(pg),
        (_bot, account) => ({
          publicReply: async (_p, to, text) => (
            sent.push({ kind: "public", to, text, account }),
            "sent"
          ),
          privateReply: async (_p, to, text) => (
            sent.push({ kind: "dm", to, text, account }),
            "sent"
          ),
          sendCard: async () => "sent",
        }),
        { now: later },
      );
    expect(sent.map((s) => s.kind).sort()).toEqual(["dm", "public"]);
    expect(sent.find((s) => s.kind === "dm")?.text).toContain("Ответьте «+»");
    expect(sent.find((s) => s.kind === "public")?.text).toBe("Написала вам в Direct");
    expect(sent.every((s) => s.account === "acc-instagram")).toBe(true);
  });

  it("исходящее не от продавца и событие без канала — тишина, без записи", async () => {
    const { dispatchV4Zernio } = await import("@/v4/channels/dispatch.server");
    const before = cards.length;
    expect(
      await dispatchV4Zernio(
        BOT,
        { id: "out-1", message: { platform: "instagram", direction: "outgoing", text: "эхо" } },
        tenant,
      ),
    ).toEqual({ kind: "ignore" });
    expect(await dispatchV4Zernio(BOT, { id: "x-1", message: { text: "?" } }, tenant)).toEqual({
      kind: "ignore",
    });
    expect(cards.length).toBe(before);
  });
});
