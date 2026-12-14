import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scriptedAgentModel } from "../agent/model";
import { addLesson, saveProduct, touchBuyer } from "../core/platform";
import { sellerSettings } from "../seller/settings";
import { pgliteV4, v4Db } from "../test/pg";
import { actionsFor, undoAssistantAction } from "./actions";
import { runAssistant, type AssistantInput } from "./run";

/**
 * Школа и анкета ИИ-продавца через помощника: школа закрыта без модуля курсов;
 * домашка за ученика, продление доступа и сертификат — через тот же SQL, что у
 * панели, с подписью seller:assistant:…; анкету меняет только администратор,
 * «было» в журнале, откат возвращает прежнюю.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a051";
let pg: PGlite;
let course = "";
let lesson1 = "";
let lesson2 = "";
let student = "";

function input(
  over: Partial<AssistantInput> & Pick<AssistantInput, "model" | "text">,
): AssistantInput {
  return {
    db: pgliteV4(pg, { botId: A }),
    walletDb: pgliteV4(pg),
    markupBp: async () => 2500,
    botId: A,
    actor: "admin:owner",
    role: "owner",
    channel: "panel",
    lang: "ru",
    modules: { courses: true },
    ...over,
  };
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  await pg.query("select v4.ai_credit($1, 'topup', 5000000, 'тест', 'operator')", [A]);
  const db = pgliteV4(pg, { botId: A });
  const p = await saveProduct(db, { botId: A, title: "Курс ресниц", kind: "club", priceMinor: 1 });
  if (!p.ok) throw new Error(p.code);
  course = p.value;
  for (const title of ["Урок 1", "Урок 2"]) {
    const l = await addLesson(db, { botId: A, productId: course, title, position: 1 });
    if (!l.ok) throw new Error(l.code);
    if (!lesson1) lesson1 = l.value;
    else lesson2 = l.value;
  }
  student = await touchBuyer(db, {
    botId: A,
    channel: "telegram",
    externalId: "7001",
    country: "KZ",
    name: "Айгерим",
  });
  await pg.query(
    `insert into v4.access (bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by)
     values ($1, $2, $3, 'club', 'active', 'manual', now(), now() + interval '30 days', 'seller:test')`,
    [A, student, course],
  );
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("помощник: школа и анкета", () => {
  it("без модуля курсов школа закрыта", async () => {
    const model = scriptedAgentModel([
      { toolCalls: [{ id: "x", name: "list_lessons", input: {} }] },
      { text: "Школа не подключена." },
    ]);
    await runAssistant(input({ model, text: "Покажи уроки", modules: { courses: false } }));
    expect(JSON.stringify(model.requests[1]!.messages.at(-1))).toContain("module_off");
  });

  it("боты чатов клуба: без службы — не подключено, со службой — её ответ по товару", async () => {
    const off = scriptedAgentModel([
      { toolCalls: [{ id: "x", name: "club_bots", input: { product_title: "Курс ресниц" } }] },
      { text: "Не могу." },
    ]);
    await runAssistant(input({ model: off, text: "Кто ведёт чат клуба?" }));
    expect(JSON.stringify(off.requests[1]!.messages.at(-1))).toContain("not_connected");

    const asked: string[] = [];
    const on = scriptedAgentModel([
      { toolCalls: [{ id: "y", name: "club_bots", input: { product_title: "Курс ресниц" } }] },
      { text: "Готово." },
    ]);
    await runAssistant(
      input({
        model: on,
        text: "Кто ведёт чат клуба?",
        services: {
          clubBots: async (productId) => {
            asked.push(productId);
            return { main: "@shop_bot", vip: null, chats: [{ chatId: "-1001", main: "admin" }] };
          },
        },
      }),
    );
    expect(asked).toEqual([course]);
    expect(JSON.stringify(on.requests[1]!.messages.at(-1))).toContain("@shop_bot");
  });

  it("найти ученика, сдать за него домашку, продлить доступ, выдать сертификат", async () => {
    const model = scriptedAgentModel([
      { toolCalls: [{ id: "b", name: "buyer_card", input: { telegram_id: "7001" } }] },
      {
        toolCalls: [
          { id: "s", name: "student_card", input: { buyer_id: student } },
          {
            id: "c0",
            name: "issue_certificate",
            input: { buyer_id: student, product_title: "Курс ресниц", holder: "Айгерим С." },
          },
        ],
      },
      {
        toolCalls: [
          {
            id: "h1",
            name: "school_action",
            input: {
              action: "homework",
              buyer_id: student,
              lesson_id: lesson1,
              body: "сдала устно",
            },
          },
          {
            id: "h2",
            name: "school_action",
            input: { action: "homework", buyer_id: student, lesson_id: lesson2, body: "и второй" },
          },
          {
            id: "c",
            name: "issue_certificate",
            input: { buyer_id: student, product_title: "курс ресниц", holder: "Айгерим С." },
          },
        ],
      },
      { text: "Готово." },
    ]);
    const r = await runAssistant(
      input({
        model,
        role: "manager",
        actor: "admin:mgr",
        text: "Айгерим 7001: зачти урок 1 и дай сертификат",
      }),
    );
    if (r.kind !== "reply") throw new Error(r.kind);
    expect(r.actions).toEqual([
      { name: "buyer_card", ok: true },
      { name: "student_card", ok: true },
      // Сертификат — только когда пройдены все уроки.
      { name: "issue_certificate", ok: false },
      { name: "school_action", ok: true },
      { name: "school_action", ok: true },
      { name: "issue_certificate", ok: true },
    ]);
    expect(JSON.stringify(model.requests[1]!.messages.at(-1))).toContain(student);
    const card = JSON.stringify(model.requests[2]!.messages.at(-1));
    const accessId = (
      await pg.query<{ id: string }>("select id from v4.access where buyer_id = $1", [student])
    ).rows[0]!.id;
    expect(card).toContain(accessId);
    const hw = await pg.query<{ body: string }>(
      "select body from v4.homework where buyer_id = $1 and lesson_id = $2",
      [student, lesson1],
    );
    expect(hw.rows[0]!.body).toBe("сдала устно");
    const cert = await pg.query<{ holder: string }>(
      "select holder from v4.certificates where buyer_id = $1",
      [student],
    );
    expect(cert.rows.map((c) => c.holder)).toEqual(["Айгерим С."]);

    const until = new Date(Date.now() + 90 * 86_400_000).toISOString();
    const ext = scriptedAgentModel([
      {
        toolCalls: [
          { id: "e", name: "extend_access", input: { access_id: accessId, ends_at: until } },
        ],
      },
      { text: "Продлил." },
    ]);
    const r2 = await runAssistant(input({ model: ext, text: "Продли Айгерим на 90 дней" }));
    expect(r2).toMatchObject({ actions: [{ name: "extend_access", ok: true }] });
    const active = await pg.query<{ ends_at: Date }>(
      // Продление — новая строка доступа с конца прежней (как у кнопки панели).
      "select max(ends_at) as ends_at from v4.access where buyer_id = $1 and status = 'active'",
      [student],
    );
    expect(active.rows.map((a) => new Date(a.ends_at).toISOString())).toEqual([until]);
  });

  it("анкета: менеджеру не дано; администратор меняет поле, «было» в журнале, откат вернул", async () => {
    expect(actionsFor("manager").map((a) => a.name)).not.toContain("save_seller_settings");
    expect(actionsFor("manager").map((a) => a.name)).toContain("get_seller_settings");
    const db = pgliteV4(pg, { botId: A });
    const first = scriptedAgentModel([
      {
        toolCalls: [
          { id: "1", name: "save_seller_settings", input: { delivery_terms: "Только онлайн" } },
        ],
      },
      { text: "Записал." },
    ]);
    await runAssistant(input({ model: first, role: "admin", text: "Доставка: только онлайн" }));
    const second = scriptedAgentModel([
      {
        toolCalls: [
          {
            id: "2",
            name: "save_seller_settings",
            input: { delivery_terms: "Доставка по Алматы 1 день", spam_words: ["казино"] },
          },
        ],
      },
      { text: "Поменял." },
    ]);
    await runAssistant(input({ model: second, role: "admin", text: "Доставка по Алматы за день" }));
    const now = await sellerSettings(db, A);
    expect(now?.profile.delivery_terms).toBe("Доставка по Алматы 1 день");
    expect(now?.spamWords).toEqual(["казино"]);
    const row = await pg.query<{ id: string; before: { profile: { delivery_terms?: string } } }>(
      "select id::text, before from v4.assistant_log where bot_id = $1 and action = 'save_seller_settings' order by id desc limit 1",
      [A],
    );
    expect(row.rows[0]!.before.profile.delivery_terms).toBe("Только онлайн");
    // Менеджер настройки администратора не откатит: запись цела, отметки нет.
    const byManager = await undoAssistantAction(
      { db, botId: A, actor: "admin:mgr", role: "manager" },
      Number(row.rows[0]!.id),
    );
    expect(byManager).toEqual({ ok: false, reason: "not_allowed" });
    expect((await sellerSettings(db, A))?.profile.delivery_terms).not.toBe("Только онлайн");
    const undone = await undoAssistantAction(
      { db, botId: A, actor: "admin:owner", role: "owner" },
      Number(row.rows[0]!.id),
    );
    expect(undone.ok).toBe(true);
    const back = await sellerSettings(db, A);
    expect(back?.profile.delivery_terms).toBe("Только онлайн");
    expect(back?.spamWords).toEqual([]);
  });
});
