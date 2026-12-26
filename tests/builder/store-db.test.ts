import { createHmac } from "node:crypto";
import { PostgrestClient } from "@supabase/postgrest-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { telegramApi } from "@/channels/telegram/api";
import { handleTelegramUpdate } from "@/channels/telegram/handle-update";
import { runBuilderJobsFor } from "@/channels/telegram/builder/handle.server";
import { setEnvForTests } from "@/config/env";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Db } from "@/core/db/client.server";
import { mintTenantJwt } from "@/core/tenant/jwt";
import { createEngine } from "@/core/builder/engine";
import { builderDb } from "@/core/builder/db";
import { publishSpec } from "@/core/builder/publish.server";
import { builderStore } from "@/core/builder/store.server";
import { clubSpec } from "./fixtures";
import { salonSpec } from "./salon";
import { MemoryOutbox } from "./sim";
import { storeContract } from "./store-contract";

/**
 * Раздел builder на настоящем PostgreSQL и PostgREST. Запускает scripts/builder-db-test.sh
 * на пустой местной базе; без неё файл пропускает себя.
 */
const API = process.env.BUILDER_TEST_API ?? "";
const SECRET = process.env.BUILDER_TEST_SECRET ?? "";
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

const b64 = (s: string) => Buffer.from(s).toString("base64url");
function roleJwt(role: string) {
  const head = `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify({ role }))}`;
  return `${head}.${createHmac("sha256", SECRET).update(head).digest("base64url")}`;
}
/** Тот же клиент, что внутри supabase-js: у местного PostgREST нет префикса /rest/v1. */
const connect = (token?: string) =>
  new PostgrestClient(API, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }) as unknown as Db;
const tenant = (id: string) => connect(mintTenantJwt(id, SECRET));
const storeOf = (id: string) => builderStore({ db: tenant(id), tenant: { id } });

describe.skipIf(!API)("раздел builder на настоящей базе", () => {
  const service = API ? connect(roleJwt("service_role")) : (undefined as unknown as Db);
  beforeEach(async () => {
    for (const t of ["conversations", "records", "claims", "seqs", "jobs", "versions"] as const) {
      const { error } = await builderDb(service).from(t).delete().in("bot_id", [A, B]);
      if (error) throw new Error(`${t}: ${error.message}`);
    }
  });

  storeContract("настоящая база", () => storeOf(A));

  describe("чужие данные недоступны", () => {
    async function fill() {
      await publishSpec(service, A, salonSpec(), "test");
      const s = storeOf(A);
      const conv = {
        chatId: "1",
        lang: "ru" as const,
        waiting: null,
        mode: "bot" as const,
        vars: { phone: "секрет" },
        rev: 1,
      };
      await s.commit({
        conv,
        expectedRev: null,
        rows: [{ table: "requests", row: { id: "7", name: "Аля" } }],
        updates: [],
        jobs: [
          { op: "put", job: { key: "k", chatId: "1", step: "s", at: "2026-01-01T00:00:00Z" } },
        ],
      });
      await s.claim("slot:1", "1");
      await s.nextSeq("order");
      return s;
    }

    it("чтение: ни строк, ни разговоров, ни версий, ни ключей", async () => {
      const a = await fill();
      for (const t of ["conversations", "records", "claims", "seqs", "jobs", "versions"] as const) {
        const mine = await builderDb(tenant(A)).from(t).select("bot_id");
        expect(mine.data!.length, t).toBeGreaterThan(0);
        // Без фильтра по магазину: держит база, а не наш код.
        const alien = await builderDb(tenant(B)).from(t).select("bot_id");
        expect(alien.data, t).toEqual([]);
      }
      const b = storeOf(B);
      expect(await b.getConversation("1")).toBeNull();
      expect(await b.findRows("requests", "7")).toEqual([]);
      const [row] = await a.listRecords("services", { offset: 0, limit: 1 });
      expect(await b.getRecord("services", row!.id)).toBeNull();
      expect([...(await b.claimedKeys(""))]).toEqual([]);
      expect(await b.nextSeq("order")).toBe(1);
    });

    it("запись под чужим магазином отклоняется или ничего не задевает", async () => {
      const a = await fill();
      const db = builderDb(tenant(B));
      const { error } = await db
        .from("records")
        .insert({ bot_id: A, table_key: "requests", data: { id: "x" } });
      expect(error?.code).toBe("42501");
      const claim = await db.from("claims").insert({ bot_id: A, key: "z", owner: "1" });
      expect(claim.error?.code).toBe("42501");
      await db.from("records").update({ data: {} }).eq("bot_id", A);
      await db.from("jobs").delete().eq("bot_id", A);
      await db.from("claims").delete().eq("bot_id", A);
      expect(await a.findRows("requests", "7")).toEqual([{ id: "7", name: "Аля" }]);
      expect(await a.ownerOf("slot:1")).toBe("1");
      expect(await a.dueJobs("2027-01-01T00:00:00Z", 5)).toHaveLength(1);
      // Перенести свою строку в чужой магазин тоже нельзя.
      await storeOf(B).commit({
        conv: { chatId: "9", lang: "ru", waiting: null, mode: "bot", vars: {}, rev: 1 },
        expectedRev: null,
        rows: [],
        updates: [],
        jobs: [],
      });
      const move = await db.from("conversations").update({ bot_id: A }).eq("chat_id", "9");
      expect(move.error?.code).toBe("42501");
    });

    it("описание бота ключ магазина только читает, публиковать не может", async () => {
      await fill();
      const db = builderDb(tenant(A));
      const upd = await db.from("versions").update({ spec: {} }).eq("bot_id", A);
      expect(upd.error?.code).toBe("42501");
      const pub = await db.rpc("publish", { p_bot: A, p_spec: {}, p_by: null });
      expect(pub.error?.code).toBe("42501");
    });

    it("без ключа и ключом покупателя раздел закрыт совсем", async () => {
      await fill();
      for (const db of [connect(), connect(roleJwt("authenticated"))]) {
        expect((await builderDb(db).from("records").select("id")).error?.code).toBe("42501");
        expect((await builderDb(db).rpc("next_seq", { p_name: "x" })).error).not.toBeNull();
      }
    });
  });

  it("публикация: номера растут, начальные строки кладутся один раз, правки владельца целы", async () => {
    const first = await publishSpec(service, A, salonSpec(), "test");
    expect(first).toEqual({ ok: true, version: 1 });
    const count = async () =>
      (await storeOf(A).listRecords("services", { offset: 0, limit: 100 })).length;
    const seeded = await count();
    expect(seeded).toBe(salonSpec().tables.services!.rows!.length);
    await builderDb(service).from("records").delete().eq("bot_id", A).eq("table_key", "services");
    const more = await Promise.all([1, 2, 3].map(() => publishSpec(service, A, salonSpec(), null)));
    expect(more.map((r) => (r.ok ? r.version : 0)).sort()).toEqual([2, 3, 4]);
    expect(await count()).toBe(0);
  });

  it("правка строк в описании доходит до записей, чужие правки и повтор ничего не портят", async () => {
    const rows = async () =>
      (await storeOf(A).listRecords("services", { offset: 0, limit: 100 })).map((r) => r.row);
    const spec = salonSpec();
    await publishSpec(service, A, spec, "test");
    const [cut, nails] = await storeOf(A).listRecords("services", { offset: 0, limit: 100 });
    // Владелец сам поменял цену маникюра: описание её не перетрёт.
    await builderDb(service)
      .from("records")
      .update({ data: { ...nails!.row, price: 7500 } })
      .eq("bot_id", A)
      .eq("id", Number(nails!.id));
    spec.tables.services!.rows = [
      { name: "Стрижка", price: 6000 },
      { name: "Маникюр", price: 8000 },
      { name: "Укладка", price: 4000 },
    ];
    await publishSpec(service, A, spec, "test");
    const want = [
      { name: "Стрижка", price: 6000 },
      { name: "Маникюр", price: 7500 },
      { name: "Укладка", price: 4000 },
    ];
    expect(await rows()).toEqual(want);
    // Запись та же: кнопки, которые уже у клиента, ведут на неё.
    expect(await storeOf(A).getRecord("services", cut!.id)).toEqual(want[0]);
    await publishSpec(service, A, spec, "test");
    expect(await rows()).toEqual(want);

    // Таблицу убрали и вернули: publish её строки второй раз не кладёт, и дублей нет.
    const full = salonSpec();
    full.tables.extra = { ...full.tables.services!, rows: [{ name: "Новое", price: 1 }] };
    await publishSpec(service, A, full, "test");
    await publishSpec(service, A, salonSpec(), "test");
    await publishSpec(service, A, full, "test");
    expect(
      (await storeOf(A).listRecords("extra", { offset: 0, limit: 9 })).map((r) => r.row),
    ).toEqual([{ name: "Новое", price: 1 }]);
  });

  it("оплата пришла трижды одновременно: одна строка в журнале и одна ссылка", async () => {
    const outbox = new MemoryOutbox();
    const engine = createEngine({ spec: clubSpec(), store: storeOf(A), outbox });
    await engine.process({ kind: "command", command: "start", chatId: "1" });
    await engine.process({ kind: "callback", data: "g:bill", chatId: "1" });
    const pay = {
      kind: "payment" as const,
      chatId: "1",
      paymentId: "ch1",
      amount: 250,
      currency: "XTR",
      provider: "stars",
      invoiceId: "1",
    };
    await Promise.all([1, 2, 3].map(() => engine.process(pay)));
    expect(outbox.invites).toHaveLength(1);
    expect(await storeOf(A).findRows("payments", "ch1")).toHaveLength(1);
    expect((await storeOf(A).findRows("invoices", "1"))[0]!.status).toBe("paid");
  });

  describe("от сообщения в Telegram до базы", () => {
    const sent: Array<{ chat_id?: string; text?: string }> = [];
    beforeEach(() => {
      sent.length = 0;
      setEnvForTests({});
      const real = globalThis.fetch;
      vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
        if (!String(url).startsWith("https://api.telegram.org/")) return real(url, init);
        sent.push(JSON.parse(String(init!.body)));
        return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
      });
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      setEnvForTests(undefined);
    });
    const ctxOf = (id: string, version: number) =>
      ({
        tenant: {
          id,
          status: "active",
          modules: {},
          settings: { served_by: "v2", builder: { live_version: version } },
        },
        db: tenant(id),
      }) as unknown as TenantContext;
    const say = (id: string, version: number, text: string) =>
      handleTelegramUpdate(ctxOf(id, version), telegramApi("T"), {
        update_id: 1,
        message: { message_id: 1, chat: { id: 5, type: "private" }, from: { id: 5 }, text },
      });

    it("два магазина с одним клиентом: каждый отвечает по своему описанию", async () => {
      await publishSpec(service, A, salonSpec(), "test");
      await publishSpec(service, B, clubSpec(), "test");
      await say(B, 1, "/start");
      expect(sent.map((m) => m.text)).toEqual(["Месяц в клубе."]);
      expect(await storeOf(A).getConversation("5")).toBeNull();
      await say(A, 1, "/start");
      expect(sent.length).toBeGreaterThan(1);
      expect(sent.slice(1).map((m) => m.text)).not.toContain("Месяц в клубе.");
      expect(await storeOf(A).getConversation("5")).not.toBeNull();
    });

    it("чужая версия описания не читается: бот молчит", async () => {
      await publishSpec(service, B, clubSpec(), "test");
      await publishSpec(service, B, clubSpec(), "test");
      await say(A, 2, "/start");
      expect(sent).toEqual([]);
    });

    it("крон двух копий шлёт созревшую задачу один раз", async () => {
      const spec = clubSpec();
      const v = await publishSpec(service, B, spec, "test");
      const version = v.ok ? v.version : 0;
      await storeOf(B).restoreJob({
        key: "k",
        chatId: "5",
        step: "hello",
        at: "2026-01-01T00:00:00Z",
      });
      await Promise.all(
        [1, 2, 3].map(() => runBuilderJobsFor(ctxOf(B, version), telegramApi("T"), version)),
      );
      expect(sent.map((m) => m.text)).toEqual(["Месяц в клубе."]);
    });
  });

  it("длинный текст клиента в поле id не ломает запись", async () => {
    const id = "я".repeat(4000);
    const ok = await storeOf(A).commit({
      conv: { chatId: "1", lang: "ru", waiting: null, mode: "bot", vars: {}, rev: 1 },
      expectedRev: null,
      rows: [{ table: "t", row: { id } }],
      updates: [],
      jobs: [],
    });
    expect(ok).toBe(true);
    expect(await storeOf(A).findRows("t", id)).toHaveLength(1);
  });
});
