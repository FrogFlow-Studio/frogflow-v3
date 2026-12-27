import { createHmac } from "node:crypto";
import { PostgrestClient } from "@supabase/postgrest-js";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addBotRow,
  assertRefMine,
  builderRows,
  drawRow,
  dropBotRow,
  editRow,
  importRows,
  refChoices,
  rowFile,
  type RowQuery,
} from "@/app/admin/builder-rows.server";
import { builderCsv, builderTables } from "@/app/admin/builder-tables.server";
import { telegramApi } from "@/channels/telegram/api";
import { handleTelegramUpdate } from "@/channels/telegram/handle-update";
import type { TelegramUpdate } from "@/channels/telegram/types";
import { setEnvForTests } from "@/config/env";
import { clientRows, patchClient } from "@/core/builder/clients.server";
import { builderDb } from "@/core/builder/db";
import { publishSpec } from "@/core/builder/publish.server";
import { validateSpec, type BotSpec } from "@/core/builder/spec";
import type { Db } from "@/core/db/client.server";
import { mintTenantJwt } from "@/core/tenant/jwt";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { builderRpc } from "../e2e/builder-rpc";
import { startPgStub, stubDb } from "../e2e/pg-stub";

/**
 * Строки бота в панели: от сообщения клиента и кнопки продавца до базы. Обычный прогон идёт на
 * подставной базе, scripts/builder-db-test.sh гонит тот же файл на настоящих PostgreSQL и
 * PostgREST. Подменены сеть до Telegram и черновик: он лежит в общей базе, а не в разделе builder.
 */
const REAL = process.env.BUILDER_TEST_API ?? "";
const SECRET = process.env.BUILDER_TEST_SECRET ?? "local-test-secret-local-test-secret-0000";
const PORT = 45873;
const API = REAL || `http://127.0.0.1:${PORT}/rest/v1`;
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

const holder = vi.hoisted(() => ({ service: null as unknown }));
vi.mock("@/core/db/client.server", async (orig) => ({
  ...(await orig<typeof import("@/core/db/client.server")>()),
  serviceDb: () => holder.service,
}));
vi.mock("@/core/builder/build/draft.server", async (orig) => ({
  ...(await orig<object>()),
  readDraft: async () => ({ draft: null }),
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

const ru = (text: string) => ({ ru: text });
const spec: BotSpec = (() => {
  const r = validateSpec({
    specVersion: 1,
    bot: { name: "Ремонт", languages: ["ru"], defaultLanguage: "ru" },
    start: "name",
    tables: {
      requests: {
        label: ru("Заявки"),
        fields: {
          name: { type: "text", label: ru("Имя") },
          stage: {
            type: "status",
            label: ru("Статус"),
            options: [
              { value: "new", text: ru("Новая"), color: "blue" },
              { value: "work", text: ru("В работе"), color: "yellow" },
              {
                value: "done",
                text: ru("Готово"),
                color: "green",
                say: ru("{row.name}, всё готово!"),
              },
            ],
          },
          hours: { type: "number", label: ru("Часы") },
          rate: { type: "money", label: ru("Ставка") },
          sum: { type: "calc", label: ru("Сумма"), expr: "{hours} * {rate}" },
          photo: { type: "photo", label: ru("Фото") },
          topic: {
            type: "tag",
            label: ru("Тема"),
            options: [
              { value: "a", text: ru("Срочно") },
              { value: "ab", text: ru("Дорого") },
            ],
          },
        },
      },
    },
    steps: {
      name: {
        type: "ask",
        text: ru("Как вас зовут?"),
        input: "text",
        saveAs: "name",
        next: "keep",
      },
      keep: { type: "save", table: "requests", values: { name: "{name}" }, next: "bye" },
      bye: { type: "end", text: ru("Спасибо, {name}") },
    },
  });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.spec;
})();

const ctxOf = (id: string) =>
  ({
    tenant: {
      id,
      status: "active",
      ownerTelegramId: null,
      telegramTokenEnc: "x",
      modules: {},
      settings: { served_by: "v2", builder_on: true, builder: { live_version: 1 } },
    },
    timezone: "Asia/Almaty",
    db: connect(mintTenantJwt(id, SECRET)),
    secrets: { telegramToken: () => "T" },
  }) as unknown as TenantContext;
const ctx = ctxOf(A);
const api = telegramApi("T");
const sent: Array<{ chat: string; text: string }> = [];
let n = 0;
const say = (id: number, text: string) =>
  handleTelegramUpdate(ctx, api, {
    update_id: ++n,
    message: {
      message_id: 1,
      chat: { id, type: "private" },
      from: { id, first_name: `Клиент ${id}`, language_code: "ru" },
      text,
    },
  } as unknown as TelegramUpdate);
const visit = async (id: number, name: string) => {
  await say(id, "/start");
  await say(id, name);
};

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
    const p = JSON.parse(String(init!.body)) as { chat_id: string; text?: string };
    if (p.text) sent.push({ chat: String(p.chat_id), text: p.text });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  setEnvForTests(undefined);
});

const T = "requests";
const rows = (q: Partial<RowQuery> = {}, mine: string | null = null) =>
  builderRows(ctx, { table: T, ...q }, mine);
const names = async (q: Partial<RowQuery> = {}, mine: string | null = null) =>
  (await rows(q, mine)).rows.map((r) => r.cells.name);
const add = (key: string, raw: Record<string, string>, by = "olga") =>
  addBotRow(ctx, T, `p${key.padEnd(12, "0")}`, raw, by);
const idOf = async (name: string) => (await rows()).rows.find((r) => r.cells.name === name)!.id;
const failsWith = (p: Promise<unknown>, key: string) =>
  expect(p).rejects.toMatchObject({ key: `err.builder.${key}` });

describe("строки бота в панели", () => {
  it("заявка проходит путь от «новая» до «готово», клиенту уходит одно сообщение", async () => {
    await visit(5, "Аля");
    const [r] = (await rows()).rows;
    expect(r).toMatchObject({ cells: { name: "Аля", stage: "new" }, chat: "5" });
    sent.length = 0;
    expect(await editRow(ctx, T, r!.id, { stage: "work" }, null)).toBe("saved");
    expect(sent).toEqual([]);
    const both = await Promise.all([
      editRow(ctx, T, r!.id, { stage: "done" }, null),
      editRow(ctx, T, r!.id, { stage: "done" }, null),
    ]);
    // Двойной клик и двое продавцов: сообщение одно.
    expect(both.sort()).toEqual(["same", "sent"]);
    expect(sent).toEqual([{ chat: "5", text: "Аля, всё готово!" }]);
    expect((await rows()).rows[0]!.cells.stage).toBe("done");
    expect(reported).toEqual([]);
  });

  it("поиск, отбор, сортировка и страницы", async () => {
    for (const [i, name] of ["Вера", "Аня", "Борис"].entries())
      await add(`s${i}`, { name, hours: String([10, 9, 2][i]), topic: ["a", "ab", "a, ab"][i]! });
    await editRow(ctx, T, await idOf("Аня"), { stage: "work" }, null);
    expect(await names()).toEqual(["Борис", "Аня", "Вера"]);
    expect(await names({ sort: { column: "name", desc: false } })).toEqual([
      "Аня",
      "Борис",
      "Вера",
    ]);
    // Числа сортируются числами: 10 больше 9.
    expect(await names({ sort: { column: "hours", desc: true } })).toEqual([
      "Вера",
      "Аня",
      "Борис",
    ]);
    expect(await names({ q: "бор" })).toEqual(["Борис"]);
    // Ищут словом на экране, а не кодом в базе.
    expect(await names({ q: "в работе" })).toEqual(["Аня"]);
    expect(await names({ where: { stage: "new" } })).toEqual(["Борис", "Вера"]);
    expect(await names({ where: { stage: "" } })).toEqual([]);
    expect(await names({ where: { topic: "a" } })).toEqual(["Борис", "Вера"]);
    expect(await names({ where: { topic: "ab" } })).toEqual(["Борис", "Аня"]);
    // Знаки фильтра ничего не ломают и лишнего не открывают.
    expect(await names({ q: "),id.gt.0" })).toEqual([]);
    const many = Array.from({ length: 55 }, (_, i) => `Гость ${i}`).join("\n");
    await importRows(ctx, T, "pmany00000000", `Имя\n${many}`, "olga");
    const first = await rows({ q: "Гость" });
    expect(first).toMatchObject({ total: 55, more: true, rows: { length: 50 } });
    expect(await rows({ q: "Гость", offset: 50 })).toMatchObject({
      more: false,
      rows: { length: 5 },
    });
  });

  it("правка: свой вид у каждого столбца, расчёт сам, чужое не затирается", async () => {
    await visit(5, "Аля");
    const id = await idOf("Аля");
    await Promise.all([
      editRow(ctx, T, id, { hours: "2,5" }, null),
      editRow(ctx, T, id, { rate: "4000" }, null),
    ]);
    expect((await rows()).rows[0]!.cells).toMatchObject({
      hours: "2.5",
      rate: "4000",
      sum: "10000",
    });
    await failsWith(editRow(ctx, T, id, { hours: "много" }, null), "badCell");
    await failsWith(editRow(ctx, T, id, { stage: "нет такого" }, null), "badCell");
    await failsWith(editRow(ctx, T, id, { sum: "1" }, null), "lockedCell");
    await failsWith(editRow(ctx, T, id, { chat_id: "7" }, null), "lockedCell");
    await failsWith(editRow(ctx, T, 999_999_999, { name: "x" }, null), "noRow");
    expect(await editRow(ctx, T, id, { hours: "2.5" }, null)).toBe("same");
  });

  it("строка руками: повтор формы не задвоит, удалённая пропадает везде", async () => {
    const twice = await Promise.all([
      add("one", { name: "Звонок" }),
      add("one", { name: "Звонок" }),
    ]);
    expect(twice.sort()).toEqual([false, true]);
    expect((await rows()).rows).toMatchObject([
      { cells: { name: "Звонок", stage: "new" }, chat: null },
    ]);
    await visit(5, "Аля");
    await dropBotRow(ctx, T, await idOf("Аля"), null);
    await dropBotRow(ctx, T, await idOf("Звонок"), null);
    expect((await rows()).total).toBe(0);
    expect((await builderTables(ctx)).tables[0]!.count).toBe(0);
    expect((await clientRows(ctx, "5")).rows).toEqual([]);
    expect((await builderCsv(ctx, { table: T }, (k) => k)).count).toBe(0);
  });

  it("файл: хорошие строки входят, плохие названы, повтор не задвоит", async () => {
    const csv = "Имя;Часы;Статус;Лишнее\nАня;2;Готово;1\nБорис;много;Новая;2\n'=Вера;3;;3";
    const load = () => importRows(ctx, T, "pfile00000000", csv, "olga");
    expect(await load()).toEqual({ added: 2, skipped: 1 });
    expect(await load()).toEqual({ added: 0, skipped: 1 });
    expect((await rows()).rows.map((r) => [r.cells.name, r.cells.stage])).toEqual([
      ["=Вера", "new"],
      ["Аня", "done"],
    ]);
    // Клиента у строк нет, и писать некому.
    expect(sent).toEqual([]);
  });

  it("сотрудник видит и правит только своё", async () => {
    await visit(5, "Аля");
    await visit(6, "Болат");
    await patchClient(ctx, "5", (v) => ({ ...v, _to: "dana" }));
    await add("dana", { name: "Моя" }, "dana");
    await add("olga", { name: "Чужая" }, "olga");
    expect(await names({}, "dana")).toEqual(["Моя", "Аля"]);
    expect(await names({ q: "ал" }, "dana")).toEqual(["Аля"]);
    expect((await rows({}, "dana")).total).toBe(2);
    expect((await builderTables(ctx, "dana")).tables[0]!.count).toBe(2);
    expect((await builderCsv(ctx, { table: T }, (k) => k, undefined, "dana")).count).toBe(2);
    const other = await idOf("Болат");
    await failsWith(editRow(ctx, T, other, { hours: "1" }, "dana"), "notYours");
    await failsWith(dropBotRow(ctx, T, await idOf("Чужая"), "dana"), "noRow");
    expect(await editRow(ctx, T, await idOf("Аля"), { hours: "1" }, "dana")).toBe("saved");
    const { data } = await builderDb(service)
      .from("records")
      .select("data")
      .eq("id", other)
      .single();
    const ref = (data!.data as { id?: string }).id;
    if (ref) await failsWith(assertRefMine(ctx, T, ref, "dana"), "notYours");
    expect(await names()).toHaveLength(4);
  });

  it("розыгрыш: один клиент, один шанс; кто выпал, больше не выпадает", async () => {
    await visit(5, "Аля");
    await visit(5, "Аля снова");
    await visit(6, "Болат");
    await add("hand", { name: "Записан по телефону" });
    const q = { table: T };
    const first = await drawRow(ctx, q);
    expect(first).toMatchObject({ of: 3 });
    const skip: number[] = [];
    const who = new Set<string>();
    for (let r = await drawRow(ctx, q); r.row; r = await drawRow(ctx, q, skip)) {
      skip.push(r.row.id);
      who.add(r.row.chat ?? "рукой");
    }
    expect([...who].sort()).toEqual(["5", "6", "рукой"]);
    expect(skip).toHaveLength(3);
    expect(await drawRow(ctx, q, skip)).toEqual({ of: 0, row: null });
    // Отбор на экране и «видит только своё» действуют и здесь.
    expect(await drawRow(ctx, { ...q, q: "Болат" })).toMatchObject({ of: 1, row: { chat: "6" } });
    await patchClient(ctx, "6", (v) => ({ ...v, _to: "dana" }));
    expect(await drawRow(ctx, q, [], "dana")).toMatchObject({ of: 1, row: { chat: "6" } });
    expect((await builderTables(ctx)).tables[0]!.people).toBe(true);
  });

  it("фото клиента: номер файла Telegram наружу не идёт, правка соседнего его не теряет", async () => {
    const { error } = await builderDb(service)
      .from("records")
      .insert({ bot_id: A, table_key: T, data: { name: "Аля", photo: "AgACfile", chat_id: "5" } });
    expect(error).toBeNull();
    const [r] = (await rows()).rows;
    expect(r!.cells.photo).toBe("file");
    expect(JSON.stringify(r)).not.toContain("AgAC");
    await editRow(ctx, T, r!.id, { photo: "file", hours: "1" }, null);
    expect(await rowFile(ctx, r!.id, "photo", null)).toBe("AgACfile");
    expect(await rowFile(ctx, r!.id, "name", null)).toBeNull();
    // Чужой магазин строку не видит.
    expect(await rowFile(ctxOf(B), r!.id, "photo", null)).toBeNull();
  });

  it("подсказки для связи: названия из первого столбца", async () => {
    await add("ref1", { name: "Аня" });
    await add("ref2", { name: "Анна" });
    await add("ref3", { name: "Борис" });
    expect((await refChoices(ctx, T, "ан", null)).sort()).toEqual(["Анна", "Аня"]);
  });
});
