import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import type { SendResult } from "@/channels/zernio/api.server";
import { runV4Cron, type V4CronDeps, type V4Shop } from "../jobs/cron.server";
import { pgliteV4, v4Db } from "../test/pg";
import { addStream, deleteStream, listStreams, setLessonDay, studentLessons } from "./streams";

/**
 * Потоки по расписанию (066) на настоящем пути крона. Курс: уроки на 0, 10 и 20 день,
 * поток стартует T0+2 дня, набор до T0+5. Купившая до старта ждёт старта и не может
 * пройти закрытый урок; в день старта — одно уведомление «открылся урок» (повтор
 * крона — второго нет); опоздавшая в набор видит уже открытые без уведомления;
 * купившая после набора идёт от покупки. «Ученик пропал» не торопит к закрытому
 * уроку и не шлёт напоминание в день, когда урок только открылся.
 */
const A = "a9a9a9a9-0000-4000-8000-000000006801";
const B = "b9b9b9b9-0000-4000-8000-000000006802";
const D = 86_400_000;
const T0 = Date.parse("2027-01-10T04:00:00Z");
let pg: PGlite;
let course = "";
const lessons: string[] = [];
const buyers: Record<string, string> = {};

type Tg = { chat: string; text: string };
function deps(at: number, tg: Tg[]): V4CronDeps {
  const telegram: TelegramApi = {
    call: async <T>(_m: string, p?: unknown) => {
      const x = p as { chat_id: string; text: string };
      tg.push({ chat: String(x.chat_id), text: x.text });
      return { ok: true } as TgResult<T>;
    },
    fileUrl: (f) => f,
  };
  const shop: V4Shop = {
    botId: A,
    telegram,
    zernio: { instagram: null, whatsapp: null },
    sellerChatIds: ["5001"],
    sellerLang: "ru",
  };
  return {
    db: pgliteV4(pg),
    botIds: [A],
    shops: async () => [shop],
    appUrl: "https://frogflow.tech/",
    operator: null,
    sendInbox: async (): Promise<SendResult> => ({ ok: true }),
    now: () => at,
  };
}

async function student(key: string, ext: string, boughtAt: number) {
  const b = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', $2) returning id",
      [A, key],
    )
  ).rows[0]!.id;
  await pg.query(
    "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, 'telegram', $2, $3)",
    [A, ext, b],
  );
  const at = new Date(boughtAt).toISOString();
  await pg.query(
    `insert into v4.access (bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by, created_at)
     values ($1, $2, $3, 'club', 'active', 'manual', $4, $4::timestamptz + interval '90 days', 'test', $4)`,
    [A, b, course, at],
  );
  buyers[key] = b;
}

const db = () => pgliteV4(pg, { botId: A });
const lessonsOf = async (key: string, at: number) =>
  studentLessons(db(), { botId: A, buyerId: buyers[key]!, productId: course, now: new Date(at) });
const complete = (key: string, i: number, at: number) =>
  pg.query("select v4.complete_lesson($1, $2, $3, $4)", [
    A,
    buyers[key]!,
    lessons[i]!,
    new Date(at).toISOString(),
  ]);

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  course = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Ресницы с нуля', 'club', 1000000) returning id",
      [A],
    )
  ).rows[0]!.id;
  for (const [i, title] of ["Инструменты", "Изгибы", "Объёмы"].entries())
    lessons.push(
      (
        await pg.query<{ id: string }>(
          "insert into v4.lessons (bot_id, product_id, title, position) values ($1, $2, $3, $4) returning id",
          [A, course, title, i + 1],
        )
      ).rows[0]!.id,
    );
}, 60_000);
afterAll(async () => pg?.close());

describe("потоки курса v4", () => {
  it("день урока и поток: отказы, чужой магазин, до 20 потоков", async () => {
    expect(
      await setLessonDay(db(), { botId: A, lessonId: lessons[1]!, day: 400, by: "s" }),
    ).toEqual({ ok: false, code: "bad_day" });
    expect(
      await setLessonDay(pgliteV4(pg, { botId: B }), {
        botId: B,
        lessonId: lessons[1]!,
        day: 10,
        by: "s",
      }),
    ).toEqual({ ok: false, code: "no_lesson" });
    expect(await setLessonDay(db(), { botId: A, lessonId: lessons[1]!, day: 10, by: "s" })).toEqual(
      { ok: true },
    );
    expect(await setLessonDay(db(), { botId: A, lessonId: lessons[2]!, day: 20, by: "s" })).toEqual(
      { ok: true },
    );
    const add = (title: string, start: number, until: number | null, bot = A) =>
      addStream(pgliteV4(pg, { botId: bot }), {
        botId: bot,
        productId: course,
        title,
        startsAt: new Date(start).toISOString(),
        enrollUntil: until === null ? null : new Date(until).toISOString(),
        by: "s",
      });
    expect(await add("Чужой", T0, null, B)).toEqual({ ok: false, code: "no_product" });
    expect(await add(" ", T0, null)).toEqual({ ok: false, code: "bad_dates" });
    const tmp = await add("Черновик", T0 + 40 * D, null);
    if (!tmp.ok) throw new Error(tmp.code);
    expect(await deleteStream(db(), A, tmp.id)).toBe(true);
    expect(await deleteStream(db(), A, tmp.id)).toBe(false);
    const s = await add("Январский поток", T0 + 2 * D, T0 + 5 * D);
    expect(s.ok).toBe(true);
  });

  it("до старта закрыто; в день старта — одно уведомление; повтор крона — второго нет", async () => {
    await student("Жанна", "9101", T0);
    const before = await lessonsOf("Жанна", T0 + D);
    expect(before.map((l) => l.open)).toEqual([false, false, false]);
    await expect(complete("Жанна", 0, T0 + D)).rejects.toThrow(/lesson_closed/);

    const tg: Tg[] = [];
    const r = await runV4Cron("tick", deps(T0 + 2 * D + 3_600_000, tg));
    expect(r.lessonsOpened).toBe(1);
    expect((await runV4Cron("tick", deps(T0 + 2 * D + 7_200_000, tg))).lessonsOpened).toBe(0);
    await runV4Cron("notify-now", deps(T0 + 2 * D + 7_200_000, tg));
    const sent = tg.filter((m) => m.chat === "9101");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("«Инструменты»");
    expect(sent[0]!.text).toContain("«Ресницы с нуля»");
    await complete("Жанна", 0, T0 + 2 * D + 3 * 3_600_000);
  });

  it("опоздавшая в набор — по календарю потока; после набора — от покупки", async () => {
    await student("Ая", "9102", T0 + 4 * D);
    await student("Мира", "9103", T0 + 6 * D);
    const late = await lessonsOf("Ая", T0 + 4 * D + 60_000);
    expect(late.map((l) => l.open)).toEqual([true, false, false]);
    expect(late[1]!.opensAt).toBe(new Date(T0 + 12 * D).toISOString());
    const after = await lessonsOf("Мира", T0 + 6 * D + 60_000);
    expect(after[1]!.opensAt).toBe(new Date(T0 + 16 * D).toISOString());
    const streams = await listStreams(db(), A, course);
    expect(streams.map((s) => [s.title, s.students])).toEqual([["Январский поток", 2]]);
    await complete("Ая", 0, T0 + 4 * D + 3_600_000);

    const tg: Tg[] = [];
    // Жанна прошла урок 1 и ждёт урок 2 (откроется T0+12) — 6 дней тишины, но торопить не к чему.
    const r = await runV4Cron("tick", deps(T0 + 8 * D, tg));
    expect(r.studentsNudged).toBe(0);
    expect(r.lessonsOpened).toBe(0);
  });

  it("урок 2 открылся: Жанне и Ае по уведомлению, без «пропал» в тот же день; Мира — «пропал»", async () => {
    const tg: Tg[] = [];
    const r = await runV4Cron("tick", deps(T0 + 12 * D + 3_600_000, tg));
    expect(r.lessonsOpened).toBe(2);
    // Мира (поток не её, от покупки T0+6) не открывала урок 1 шесть дней — ей «пропал».
    expect(r.studentsNudged).toBe(1);
    await runV4Cron("notify-now", deps(T0 + 12 * D + 3_600_000, tg));
    for (const chat of ["9101", "9102"]) {
      const got = tg.filter((m) => m.chat === chat);
      expect(got).toHaveLength(1);
      expect(got[0]!.text).toContain("«Изгибы»");
    }
    const mira = tg.filter((m) => m.chat === "9103");
    expect(mira).toHaveLength(1);
    expect(mira[0]!.text).toContain("«Инструменты»");
  });
});
