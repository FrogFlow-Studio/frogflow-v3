import { createHmac } from "node:crypto";
import { PostgrestClient } from "@supabase/postgrest-js";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";
import { telegramApi } from "@/channels/telegram/api";
import { runBuilderJobsFor } from "@/channels/telegram/builder/handle.server";
import { handleTelegramUpdate } from "@/channels/telegram/handle-update";
import type { TelegramUpdate } from "@/channels/telegram/types";
import { builderDb } from "@/core/builder/db";
import { getMail, jobsLeft, saveMail, startMail } from "@/core/builder/mail.server";
import { publishSpec } from "@/core/builder/publish.server";
import { validateSpec, type BotSpec } from "@/core/builder/spec";
import type { Db } from "@/core/db/client.server";
import { mintTenantJwt } from "@/core/tenant/jwt";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { builderRpc } from "../e2e/builder-rpc";
import { startPgStub, stubDb } from "../e2e/pg-stub";

/**
 * Нагрузка: сотни клиентов пишут сразу, последний товар хотят все, рассылка идёт на всю базу.
 * В обычном прогоне числа маленькие, а в scripts/builder-db-test.sh на настоящих PostgreSQL и
 * PostgREST настоящие. Сети до Telegram нет: скорость самого Telegram здесь не проверяется.
 */
const REAL = process.env.BUILDER_TEST_API ?? "";
const SECRET = process.env.BUILDER_TEST_SECRET ?? "local-test-secret-local-test-secret-0000";
const PORT = 45875;
const API = REAL || `http://127.0.0.1:${PORT}/rest/v1`;
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

const holder = vi.hoisted(() => ({ service: null as unknown }));
vi.mock("@/core/db/client.server", async (orig) => ({
  ...(await orig<typeof import("@/core/db/client.server")>()),
  serviceDb: () => holder.service,
}));
const reported: string[] = [];
vi.mock("@/lib/errors", async (orig) => ({
  ...(await orig<typeof import("@/lib/errors")>()),
  reportError: async (e: unknown) => void reported.push(e instanceof Error ? e.message : String(e)),
}));

const b64 = (s: string) => Buffer.from(s).toString("base64url");
function roleJwt(role: string) {
  const head = `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify({ role }))}`;
  return `${head}.${createHmac("sha256", SECRET).update(head).digest("base64url")}`;
}
const connect = (token: string) =>
  new PostgrestClient(API, { headers: { Authorization: `Bearer ${token}` } }) as unknown as Db;
const service = connect(roleJwt("service_role"));
holder.service = service;

/** Сколько клиентов пишет разом, сколько штук товара и сколько людей в рассылке. */
const [CROWD, STOCK, LIST] = REAL ? [300, 40, 1200] : [30, 6, 60];

const spec: BotSpec = (() => {
  const ru = (text: string) => ({ ru: text });
  const r = validateSpec({
    specVersion: 1,
    bot: { name: "Лавка", languages: ["ru"], defaultLanguage: "ru" },
    start: "shop",
    tables: {
      products: {
        label: ru("Товары"),
        fields: {
          name: { type: "text", label: ru("Товар") },
          price: { type: "money", label: ru("Цена") },
          stock: { type: "number", label: ru("Завезли") },
        },
        rows: [{ name: "Ваза", price: 9000, stock: STOCK }],
      },
      orders: {
        label: ru("Заказы"),
        fields: { number: { type: "number", label: ru("Номер") } },
      },
    },
    steps: {
      shop: {
        type: "block",
        block: "shop.cart",
        params: { table: "products", ordersTable: "orders", stock: "stock" },
        next: "thanks",
      },
      thanks: { type: "end", text: ru("Заказ №{order.number}") },
    },
  });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.spec;
})();

type Button = { text: string; callback_data?: string };
type Sent = {
  chat_id: string;
  text?: string;
  reply_markup?: { inline_keyboard?: Button[][] };
};
const sent: Sent[] = [];
const ctx = {
  tenant: {
    id: A,
    status: "active",
    ownerTelegramId: null,
    modules: {},
    settings: { served_by: "v2", builder: { live_version: 1 } },
  },
  timezone: "Asia/Almaty",
  db: connect(mintTenantJwt(A, SECRET)),
  secrets: { telegramToken: () => "T" },
} as unknown as TenantContext;
const api = telegramApi("T");
let n = 0;
const send = (u: Omit<TelegramUpdate, "update_id">) =>
  handleTelegramUpdate(ctx, api, { update_id: ++n, ...u } as TelegramUpdate);
const start = (id: number) =>
  send({
    message: {
      message_id: 1,
      chat: { id, type: "private" },
      from: { id, first_name: `Клиент ${id}`, language_code: "ru" },
      text: "/start",
    },
  } as never);
const lastTo = (id: number) => [...sent].reverse().find((m) => String(m.chat_id) === String(id));
/** Нажать кнопку из последнего сообщения клиенту. */
const press = (id: number, label: RegExp) => {
  const markup = lastTo(id)!.reply_markup!;
  const data = markup.inline_keyboard!.flat().find((b) => label.test(b.text))!.callback_data!;
  return send({
    callback_query: {
      id: "q",
      data,
      from: { id },
      message: { message_id: 9, chat: { id }, reply_markup: markup },
    },
  } as never);
};
const crowd = Array.from({ length: CROWD }, (_, i) => 1000 + i);
const all = (f: (id: number) => Promise<unknown>) => Promise.all(crowd.map(f));

let stop: (() => Promise<void>) | null = null;
beforeAll(async () => {
  if (REAL) return;
  const db = stubDb();
  builderRpc(db);
  stop = await startPgStub(PORT, db);
});
afterAll(() => stop?.());

beforeEach(async () => {
  setEnvForTests({});
  for (const t of ["conversations", "records", "claims", "seqs", "jobs", "versions"] as const) {
    const { error } = await builderDb(service).from(t).delete().in("bot_id", [A, B]);
    if (error) throw new Error(`${t}: ${error.message}`);
  }
  await publishSpec(service, A, spec, "test");
  sent.length = 0;
  reported.length = 0;
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    if (!String(url).startsWith("https://api.telegram.org/")) return real(url, init);
    const p = JSON.parse(String(init!.body)) as Sent;
    if (!String(url).endsWith("/answerCallbackQuery")) sent.push(p);
    return new Response(JSON.stringify({ ok: true, result: { message_id: 9 } }));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  setEnvForTests(undefined);
});

describe("нагрузка", () => {
  it(`${CROWD} клиентов сразу: ответ получил каждый, лишнего товара не продано`, async () => {
    const from = Date.now();
    await all(start);
    const first = Date.now() - from;
    for (const id of crowd) expect(lastTo(id), String(id)).toBeDefined();
    expect(sent).toHaveLength(CROWD);
    await all((id) => press(id, /^Ваза/));
    await all((id) => press(id, /В корзину/));
    await all((id) => press(id, /Корзина/));
    await all((id) => press(id, /Оформить/));
    const got = crowd.map((id) => lastTo(id)!.text ?? "");
    const orders = got.flatMap((t) => /^Заказ №(\d+)$/.exec(t)?.[1] ?? []);
    expect(orders).toHaveLength(STOCK);
    expect(new Set(orders).size).toBe(STOCK);
    expect(got.filter((t) => t.includes("закончилось"))).toHaveLength(CROWD - STOCK);
    const { count, error } = await builderDb(service)
      .from("records")
      .select("id", { count: "exact", head: true })
      .eq("bot_id", A)
      .eq("table_key", "orders");
    expect(error).toBeNull();
    expect(count).toBe(STOCK);
    expect(reported).toEqual([]);
    if (REAL)
      process.stderr.write(
        `${CROWD} приветствий: ${first} мс, весь путь: ${Date.now() - from} мс\n`,
      );
  }, 120_000);

  it(`рассылка на ${LIST}: каждому один раз, когда кроны накладываются`, async () => {
    const people = Array.from({ length: LIST }, (_, i) => 50_000 + i);
    const { error } = await builderDb(service)
      .from("conversations")
      .insert(
        people.map((id) => ({
          bot_id: A,
          chat_id: String(id),
          lang: "ru",
          mode: "bot" as const,
          rev: 1,
          vars: {},
        })),
      );
    expect(error).toBeNull();
    const m = await saveMail(ctx, null, { text: { ru: "Завоз!" }, filter: {} }, "owner");
    await startMail(ctx, m.id, spec);
    for (let i = 0; i < 10 && (i === 0 || (await jobsLeft(ctx, m.id))); i++)
      await Promise.all([1, 2, 3].map(() => runBuilderJobsFor(ctx, api, 1)));
    await runBuilderJobsFor(ctx, api, 1);
    expect(sent.map((x) => Number(x.chat_id)).sort()).toEqual(people);
    expect(await getMail(ctx, m.id)).toMatchObject({
      status: "done",
      total: LIST,
      sent: LIST,
      failed: 0,
    });
    expect(reported).toEqual([]);
  }, 150_000);
});
