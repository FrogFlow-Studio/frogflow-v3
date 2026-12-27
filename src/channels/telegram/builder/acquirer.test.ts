import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";
import { MemoryStore } from "@/core/builder/sim/memory";
import type { BotSpec } from "@/core/builder/spec";
import { paymentGaps } from "@/core/builder/acquirers.server";
import { ipnSignature } from "@/core/payments/nowpayments";
import { parsePhpForm, prodamusSign } from "@/core/payments/prodamus";
import { md5Hex } from "@/core/payments/robokassa";
import { stripeSignature } from "@/core/payments/stripe";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { clubSpec } from "../../../../tests/builder/fixtures";
import { fakeDb } from "../../../../tests/fake-db";
import { telegramApi } from "../api";
import type { TelegramUpdate } from "../types";

/**
 * Счёт бота из конструктора через кассы владельца: от кнопки до журнала. Настоящие маршруты касс,
 * подписи, движок и клиент Bot API; подменены сеть, таблицы builder и поиск магазина.
 */
let store = new MemoryStore();
let ctx: TenantContext;
vi.mock("@/core/builder/store.server", () => ({ builderStore: () => store }));
vi.mock("@/core/tenant/resolve.server", async (orig) => ({
  ...(await orig<typeof import("@/core/tenant/resolve.server")>()),
  resolveTenant: async () => ctx.tenant,
  tenantContext: () => ctx,
}));
vi.mock("@/app/operator/client-log.server", () => ({ logEvent: async () => {} }));
const reported: string[] = [];
vi.mock("@/lib/errors", async (orig) => ({
  ...(await orig<typeof import("@/lib/errors")>()),
  reportError: async (e: unknown) => void reported.push(e instanceof Error ? e.message : String(e)),
}));
const { handleTelegramUpdate } = await import("../handle-update");

const SELLER = 777;
const BUYER = 5;
const NO = 500_000_000_000_001;
type Call = { url: string; body: string; p: Record<string, unknown> };
let calls: Call[] = [];
/** Касса лежит: ссылку не выдаёт. */
let down = false;

beforeEach(() => {
  setEnvForTests({});
  store = new MemoryStore();
  calls = [];
  reported.length = 0;
  down = false;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = String(init.body);
    const p = body.startsWith("{") ? (JSON.parse(body) as Record<string, unknown>) : {};
    calls.push({ url: String(url), body, p });
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
    if (String(url).includes("telegram.org"))
      return json({ ok: true, result: { message_id: calls.length } });
    if (down) return json({ error: "down" }, 503);
    if (String(url).includes("apipay"))
      return json({ payment_url: "https://pay.kaspi.kz/x", static_qr_id: 1 });
    if (String(url).includes("stripe")) return json({ id: "cs1", url: "https://stripe.test/x" });
    return json({ id: 3, invoice_url: "https://now.test/x" });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  setEnvForTests(undefined);
});

const KASPI = {
  kaspi_apipay_enabled: "true",
  kaspi_apipay_api_key: "k",
  kaspi_apipay_webhook_secret: "ks",
};
const ROBO = {
  robokassa_enabled: "true",
  robokassa_login: "shop",
  robokassa_pass1: "p1",
  robokassa_pass2: "p2",
};
const PRODAMUS = {
  prodamus_enabled: "true",
  prodamus_form_url: "https://shop.payform.ru",
  prodamus_secret_key: "pk",
  prodamus_currency: "RUB",
  prodamus_rate: "5",
};
const STRIPE = {
  stripe_enabled: "true",
  stripe_secret_key: "sk_live_x",
  stripe_webhook_secret: "whsec_x",
};
const CRYPTO = {
  crypto_enabled: "true",
  nowpayments_api_key: "nk",
  nowpayments_ipn_secret: "ns",
};

let shops = 0;
function shop(keys: Record<string, string>, spec: BotSpec = clubSpec("KZT", 5000)) {
  const id = `00000000-0000-4000-9000-${String(++shops).padStart(12, "0")}`;
  const db = fakeDb();
  db.tables.app_settings = Object.entries({ admin_chat_id: String(SELLER), ...keys }).map(
    ([key, value]) => ({ bot_id: id, key, value }),
  );
  const versions = {
    select: () => versions,
    eq: () => versions,
    in: () => versions,
    insert: async () => ({ error: null }),
    order: async () => ({ data: [], error: null }),
    maybeSingle: async () => ({ data: { spec }, error: null }),
  };
  const all = { kaspi_pay: true, robokassa: true, prodamus: true, stripe: true, crypto: true };
  ctx = {
    tenant: {
      id,
      status: "active",
      telegramTokenEnc: "enc",
      ownerTelegramId: null,
      modules: all,
      settings: {
        served_by: "v2",
        builder: { live_version: 1 },
        telegram: { username: "club_bot" },
      },
    },
    db: Object.assign(db, { schema: () => ({ from: () => versions }) }),
    timezone: "Asia/Almaty",
    appUrl: "https://app.test",
    secrets: { telegramToken: () => "T" },
  } as unknown as TenantContext;
  let n = 0;
  const send = (u: object) =>
    handleTelegramUpdate(ctx, telegramApi("T"), { update_id: ++n, ...u } as TelegramUpdate);
  const from = { id: BUYER, first_name: "Аля", language_code: "ru" };
  const chat = { id: BUYER, type: "private" };
  return {
    id,
    buy: async () => {
      await send({ message: { message_id: 1, chat, from, text: "/start" } });
      await send({
        callback_query: { id: "q", data: "g:bill", from, message: { message_id: 9, chat } },
      });
    },
  };
}

type Handler = (a: { request: Request; params: Record<string, string> }) => Promise<Response>;
type Path = "kaspi" | "prodamus" | "stripe" | "nowpayments" | "robokassa";
async function hook(path: Path, botId: string, body: string, headers: Record<string, string> = {}) {
  const mod =
    path === "kaspi"
      ? await import("@/routes/api/kaspi.$botId")
      : path === "prodamus"
        ? await import("@/routes/api/prodamus.$botId")
        : path === "stripe"
          ? await import("@/routes/api/stripe.$botId")
          : path === "nowpayments"
            ? await import("@/routes/api/nowpayments.$botId")
            : await import("@/routes/api/robokassa.$botId.$action");
  const { POST } = (mod.Route.options as unknown as { server: { handlers: { POST: Handler } } })
    .server.handlers;
  return POST({
    request: new Request(`https://app.test/api/${path}/${botId}`, {
      method: "POST",
      body,
      headers,
    }),
    params: { botId, action: "result" },
  });
}

const buttons = () =>
  calls
    .flatMap((c) => {
      const m = c.p.reply_markup as { inline_keyboard?: Array<Array<Record<string, string>>> };
      return String(c.p.chat_id) === String(BUYER) ? (m?.inline_keyboard?.flat() ?? []) : [];
    })
    .filter((b) => b.url);
const texts = (id: number) =>
  calls.filter((c) => String(c.p.chat_id) === String(id)).map((c) => String(c.p.text ?? ""));
const payments = () => store.tables.get("payments") ?? [];
const welcomed = () => texts(BUYER).filter((t) => t.includes("Добро пожаловать")).length;

const kaspi = (id: string, over: object = {}, event = "invoice.status_changed") => {
  const body = JSON.stringify({
    event,
    invoice: {
      id: 77,
      status: "paid",
      amount: "5000.00",
      is_sandbox: false,
      external_order_id: `ff-ord:${NO}`,
      ...over,
    },
  });
  const sign = createHmac("sha256", "ks").update(body).digest("hex");
  return hook("kaspi", id, body, { "x-webhook-signature": `sha256=${sign}` });
};

describe("счёт конструктора через кассу", () => {
  it("Kaspi: ссылка клиенту, оплата в журнале, повтор второй раз не выдаёт, возврат записан", async () => {
    const s = shop(KASPI);
    await s.buy();
    expect(buttons()).toEqual([
      { text: expect.stringMatching(/^Оплатить 5\s?000/), url: "https://pay.kaspi.kz/x" },
    ]);
    expect(calls.find((c) => c.url.includes("apipay"))!.p.external_order_id).toBe(`ff-ord:${NO}`);
    expect((await kaspi(s.id)).status).toBe(200);
    expect((await kaspi(s.id)).status).toBe(200);
    expect(payments()).toMatchObject([
      { id: "77", amount: 5000, currency: "KZT", provider: "kaspi_pay", status: "paid" },
    ]);
    expect(welcomed()).toBe(1);
    await kaspi(s.id, { is_fully_refunded: true }, "invoice.refunded");
    await kaspi(s.id, { is_fully_refunded: true }, "invoice.refunded");
    expect(payments()).toMatchObject([{ refunded: 5000 }, { amount: -5000, status: "refund" }]);
  });

  it("чужая сумма попадает в журнал и к продавцу, но доступ не открывает", async () => {
    const s = shop(KASPI);
    await s.buy();
    await kaspi(s.id, { amount: "10.00" });
    expect(payments()).toMatchObject([{ amount: 10, status: "mismatch" }]);
    expect(welcomed()).toBe(0);
    expect(texts(SELLER).join()).toContain("77");
    // Песочная оплата денег не несёт.
    await kaspi(s.id, { id: 78, is_sandbox: true });
    expect(payments()).toHaveLength(1);
  });

  it("Robokassa: подпись, сумма и валюта; ответ кассе OK с номером счёта", async () => {
    const s = shop(ROBO);
    await s.buy();
    expect(new URL(buttons()[0]!.url!).searchParams.get("InvId")).toBe(String(NO));
    const sum = "5000.00";
    const q = (sign: string) =>
      new URLSearchParams({
        OutSum: sum,
        InvId: String(NO),
        Shp_bot: s.id,
        SignatureValue: sign,
      }).toString();
    expect((await hook("robokassa", s.id, q("00"))).status).toBe(400);
    expect(payments()).toEqual([]);
    const r = await hook("robokassa", s.id, q(md5Hex(`${sum}:${NO}:p2:Shp_bot=${s.id}`)));
    expect(await r.text()).toBe(`OK${NO}`);
    expect(payments()).toMatchObject([{ provider: "robokassa", status: "paid" }]);
  });

  it("Продамус: счёт в тенге оплачен рублями, списанное видно в журнале", async () => {
    const s = shop(PRODAMUS);
    await s.buy();
    const link = new URL(buttons()[0]!.url!);
    const raw = new URLSearchParams({
      order_id: "9001",
      order_num: link.searchParams.get("order_id")!,
      sum: "1000.00",
      currency: "rub",
      payment_status: "success",
    }).toString();
    const r = await hook("prodamus", s.id, raw, {
      "content-type": "application/x-www-form-urlencoded",
      sign: prodamusSign(parsePhpForm(raw), "pk"),
    });
    expect(r.status).toBe(200);
    expect(payments()).toMatchObject([
      { id: "9001", amount: 5000, currency: "KZT", status: "paid", note: "1000 RUB" },
    ]);
  });

  it("Stripe и крипта: обе кнопки, неполная оплата криптой не считается оплатой", async () => {
    const s = shop({ ...STRIPE, ...CRYPTO }, clubSpec("USD", 20));
    await s.buy();
    expect(buttons().map((b) => b.url)).toEqual(["https://stripe.test/x", "https://now.test/x"]);
    expect(new Set(buttons().map((b) => b.text)).size).toBe(2);
    const ipn = async (payment_status: string) => {
      const v = {
        payment_id: 5,
        payment_status,
        order_id: String(NO),
        price_amount: 20,
        price_currency: "usd",
      };
      return hook("nowpayments", s.id, JSON.stringify(v), {
        "x-nowpayments-sig": ipnSignature(v, "ns"),
      });
    };
    await ipn("partially_paid");
    expect(payments()).toMatchObject([{ status: "mismatch", note: "partially_paid" }]);
    expect(welcomed()).toBe(0);
    await ipn("finished");
    expect(payments()[1]).toMatchObject({ provider: "crypto", status: "paid" });
    expect(welcomed()).toBe(1);
    const body = JSON.stringify({
      type: "checkout.session.completed",
      data: {
        object: {
          object: "checkout.session",
          payment_status: "paid",
          amount_total: 2000,
          currency: "usd",
          client_reference_id: String(NO),
          payment_intent: "pi_1",
        },
      },
    });
    const t = Math.floor(Date.now() / 1000);
    await hook("stripe", s.id, body, {
      "stripe-signature": `t=${t},v1=${stripeSignature(body, t, "whsec_x")}`,
    });
    // Второй раз за тот же счёт: деньги в журнале, доступ второй раз не выдан.
    expect(payments()[2]).toMatchObject({ provider: "stripe", status: "duplicate" });
    expect(welcomed()).toBe(1);
  });

  it("касса не ответила: клиент это видит, продавец получает записку", async () => {
    const s = shop(KASPI);
    down = true;
    await s.buy();
    expect(texts(BUYER).join()).toContain("Оплата сейчас не открылась");
    expect(texts(SELLER)).not.toEqual([]);
    expect(buttons()).toEqual([]);
  });

  it("перед запуском видно, что платить нечем", async () => {
    shop({});
    expect(await paymentGaps(ctx, clubSpec("KZT", 5000))).toEqual(["bill"]);
    expect(await paymentGaps(ctx, clubSpec())).toEqual([]);
    shop(PRODAMUS);
    expect(await paymentGaps(ctx, clubSpec("KZT", 5000))).toEqual([]);
    expect(await paymentGaps(ctx, clubSpec("USD", 5000))).toEqual(["bill"]);
  });

  it("подписка Звёздами: ссылка на счёт с периодом 30 дней и условия продления", async () => {
    const spec = clubSpec();
    Object.assign((spec.steps.bill as { params: object }).params, { monthly: true });
    await shop({}, spec).buy();
    expect(calls.find((c) => c.url.endsWith("/createInvoiceLink"))!.p).toMatchObject({
      currency: "XTR",
      subscription_period: 2592000,
      payload: "inv:1",
    });
    expect(texts(BUYER).join()).toContain("каждые 30 дней");
  });
});
