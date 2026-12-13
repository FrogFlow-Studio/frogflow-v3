import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { notificationButtons, notificationLine } from "../jobs/notify";
import { deleteLive, listLives, saveLive } from "../seller/lives";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { isLivesWord } from "./lives-chat";
import { emptyMemory, shopTurn } from "./shop-turn";

/**
 * Эфиры курса (157, как эфиры потока v3): продавец записывает эфир (повтор —
 * правка, не дубль; http и битая ссылка — отказ). Ученик пишет «эфиры»: ссылка —
 * только у открытого (за 15 минут и пока идёт), запись — с начала, прошедшие без
 * записи и эфиры чужого потока не видны; под «уроками» — кнопка «Эфиры».
 * Напоминания: за сутки только днём, за час в любое время, по одному; перенос —
 * снова; «запись готова» — только купившим до начала; Instagram без окна — нет.
 */
const A = "a8a8a8a8-0000-4000-8000-000000015701";
const M = 60_000;
let pg: PGlite;
let course = "";
let stream = "";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [{ id: "kaspi", label: { ru: "Kaspi", kk: "Kaspi", en: "Kaspi", uz: "Kaspi" } }],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};
const ids = {
  open: "11111111-0000-4000-8000-000000000001",
  later: "11111111-0000-4000-8000-000000000002",
  rec: "11111111-0000-4000-8000-000000000003",
  old: "11111111-0000-4000-8000-000000000004",
  other: "11111111-0000-4000-8000-000000000005",
};

async function student(ext: string, channel: string, withCourse: boolean, boughtAt?: string) {
  const b = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language) values ($1, 'KZ', 'ru') returning id",
      [A],
    )
  ).rows[0]!.id;
  await pg.query(
    "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, $2, $3, $4)",
    [A, channel, ext, b],
  );
  if (withCourse)
    await pg.query(
      `insert into v4.access (bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by, created_at)
       values ($1, $2, $3, 'club', 'active', 'manual', coalesce($4::timestamptz, now() - interval '3 days'), now() + interval '365 days', 'test',
               coalesce($4::timestamptz, now() - interval '3 days'))`,
      [A, b, course, boughtAt ?? null],
    );
  return b;
}

const db = () => pgliteV4(pg, { botId: A });
const save = (
  id: string,
  title: string,
  startsAt: Date,
  extra: Partial<Parameters<typeof saveLive>[1]> = {},
) =>
  saveLive(db(), {
    botId: A,
    productId: course,
    streamId: null,
    id,
    title,
    startsAt: startsAt.toISOString(),
    durationMin: null,
    link: null,
    recording: null,
    by: "seller:test",
    ...extra,
  });

async function card(
  chatId: string,
  tap: { kind: "text"; text: string } | { kind: "button"; data: string },
) {
  const r = await shopTurn(pgliteV4(pg), {
    botId: A,
    channel: "telegram",
    chatId,
    shop,
    memory: emptyMemory(),
    tap,
  });
  if (r.delivery?.op !== "send") throw new Error("нет карточки");
  return r.delivery.card;
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  course = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Ресницы с нуля', 'club', 1000000) returning id",
      [A],
    )
  ).rows[0]!.id;
  await pg.query(
    "insert into v4.lessons (bot_id, product_id, title, position) values ($1, $2, 'Инструменты', 1)",
    [A, course],
  );
  stream = (
    await pg.query<{ id: string }>(
      "insert into v4.course_streams (bot_id, product_id, title, starts_at, created_by) values ($1, $2, 'Весна', now() - interval '30 days', 'test') returning id",
      [A, course],
    )
  ).rows[0]!.id;
  await student("9501", "telegram", true);
  await student("9502", "telegram", false);
}, 60_000);
afterAll(async () => pg?.close());

describe("эфиры: продавец", () => {
  it("запись, повтор — правка; http, битая ссылка, чужой поток — отказ", async () => {
    const now = Date.now();
    expect(
      await save(ids.open, "Разбор", new Date(now + 5 * M), { link: "https://zoom.us/j/1" }),
    ).toEqual({ ok: true });
    expect(
      await save(ids.open, "Разбор вопросов", new Date(now + 5 * M), {
        link: "https://zoom.us/j/1",
      }),
    ).toEqual({ ok: true });
    expect(
      await save(ids.later, "Практика", new Date(now + 3 * 1440 * M), {
        link: "https://meet.google.com/x",
      }),
    ).toEqual({ ok: true });
    expect(
      await save(ids.rec, "Старт", new Date(now - 2 * 1440 * M), {
        link: "https://zoom.us/j/2",
        recording: "https://youtu.be/rec",
      }),
    ).toEqual({ ok: true });
    expect(await save(ids.old, "Давний", new Date(now - 10 * 1440 * M))).toEqual({ ok: true });
    expect(
      await save(ids.other, "Для весны", new Date(now + 4 * M), {
        streamId: stream,
        link: "https://zoom.us/j/3",
      }),
    ).toEqual({ ok: true });
    expect(
      await save(crypto.randomUUID(), "Плохая", new Date(now), { link: "http://zoom.us/j/1" }),
    ).toEqual({
      ok: false,
      code: "bad_live",
    });
    expect(
      await save(crypto.randomUUID(), "Плохая", new Date(now), { recording: "https://" }),
    ).toEqual({
      ok: false,
      code: "bad_live",
    });
    expect(
      await save(crypto.randomUUID(), "Чужой поток", new Date(now), {
        streamId: "22222222-0000-4000-8000-000000000009",
      }),
    ).toEqual({ ok: false, code: "no_stream" });
    const lives = await listLives(db(), A, course);
    expect(lives.map((l) => l.title)).toEqual([
      "Давний",
      "Старт",
      "Для весны",
      "Разбор вопросов",
      "Практика",
    ]);
  });

  it("больше 30 эфиров у курса — too_many; удалить — можно", async () => {
    const extra: string[] = [];
    for (let i = 0; i < 25; i++) {
      const id = crypto.randomUUID();
      extra.push(id);
      expect(await save(id, `Доп ${i}`, new Date(Date.now() + (10 + i) * 1440 * M))).toEqual({
        ok: true,
      });
    }
    // 4 без потока + 25 = 29, ещё один — 30, следующий — отказ (эфир потока считается отдельно).
    const last = crypto.randomUUID();
    expect(await save(last, "Тридцатый", new Date(Date.now() + 40 * 1440 * M))).toEqual({
      ok: true,
    });
    expect(await save(crypto.randomUUID(), "Лишний", new Date(Date.now() + 41 * 1440 * M))).toEqual(
      {
        ok: false,
        code: "too_many",
      },
    );
    for (const id of [...extra, last]) expect(await deleteLive(db(), A, id)).toBe(true);
    expect(await deleteLive(db(), A, last)).toBe(false);
  });
});

describe("эфиры: ученик в чате", () => {
  it("слово «эфиры» на 4 языках", () => {
    for (const w of ["Эфиры", "мои эфиры!", "эфирлер", "Live", "efirlar"])
      expect(isLivesWord(w)).toBe(true);
    expect(isLivesWord("когда эфир по курсу")).toBe(false);
  });

  it("ссылка только у открытого, запись с начала, давний без записи и чужой поток не видны", async () => {
    const c = await card("9501", { kind: "text", text: "эфиры" });
    expect(c.text).toContain("Разбор вопросов");
    expect(c.text).toContain("Практика");
    expect(c.text).toContain("Старт");
    expect(c.text).not.toContain("Давний");
    expect(c.text).not.toContain("Для весны");
    const urls = c.buttons.map((b) => b.url).filter(Boolean);
    expect(urls).toEqual(["https://youtu.be/rec", "https://zoom.us/j/1"]);
    expect(JSON.stringify(c)).not.toContain("meet.google.com");
    expect(JSON.stringify(c)).not.toContain("zoom.us/j/2");
  });

  it("под «уроками» — кнопка «Эфиры»; без курса эфиров нет", async () => {
    const lessons = await card("9501", { kind: "text", text: "уроки" });
    expect(lessons.buttons.map((b) => b.data)).toContain("lives");
    const tap = await card("9501", { kind: "button", data: "lives" });
    expect(tap.text).toContain("Практика");
    const none = await card("9502", { kind: "text", text: "эфиры" });
    expect(none.text).toContain("Эфиров по вашим курсам пока нет");
    expect(none.buttons.some((b) => b.url)).toBe(false);
  });
});

describe("эфиры: напоминания", () => {
  const P = "b8b8b8b8-0000-4000-8000-000000015702";
  const remind = (at: Date) =>
    pg
      .query<{ n: number }>("select v4.remind_lives($1, $2) as n", [P, at.toISOString()])
      .then((r) => Number(r.rows[0]!.n));
  const queued = () =>
    pg
      .query<{ kind: string; dedupe_key: string; params: Record<string, unknown> }>(
        "select kind, dedupe_key, params from v4.notifications where bot_id = $1 order by id",
        [P],
      )
      .then((r) => r.rows);
  // 11:00 по Алматы (UTC+5) — день; 23:00 — ночь.
  const day = new Date("2027-03-10T06:00:00Z");
  const night = new Date("2027-03-10T18:00:00Z");
  let prod = "";
  const live = "33333333-0000-4000-8000-000000000001";
  const buyers: Record<string, string> = {};

  beforeAll(async () => {
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [P]);
    prod = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Брови', 'club', 500000) returning id",
        [P],
      )
    ).rows[0]!.id;
    const mk = async (ext: string, channel: string, bought: string) => {
      const b = (
        await pg.query<{ id: string }>(
          "insert into v4.buyers (bot_id, country, language) values ($1, 'KZ', 'ru') returning id",
          [P],
        )
      ).rows[0]!.id;
      await pg.query(
        "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, $2, $3, $4)",
        [P, channel, ext, b],
      );
      await pg.query(
        `insert into v4.access (bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by, created_at)
         values ($1, $2, $3, 'club', 'active', 'manual', $4, $4::timestamptz + interval '365 days', 'test', $4)`,
        [P, b, prod, bought],
      );
      return b;
    };
    buyers.tg = await mk("9601", "telegram", "2027-03-01T00:00:00Z");
    buyers.ig = await mk("ig-9602", "instagram", "2027-03-01T00:00:00Z");
    buyers.late = await mk("9603", "telegram", "2027-03-11T12:00:00Z");
  });

  const put = (startsAt: Date, extra: { link?: string; recording?: string } = {}) =>
    saveLive(pgliteV4(pg, { botId: P }), {
      botId: P,
      productId: prod,
      streamId: null,
      id: live,
      title: "Форма бровей",
      startsAt: startsAt.toISOString(),
      durationMin: 60,
      link: extra.link ?? null,
      recording: extra.recording ?? null,
      by: "seller:test",
    });

  it("за сутки — только днём и один раз; Instagram без окна — нет", async () => {
    expect(await put(new Date(night.getTime() + 20 * 60 * M))).toEqual({ ok: true });
    expect(await remind(night)).toBe(0);
    expect(await put(new Date(day.getTime() + 20 * 60 * M))).toEqual({ ok: true });
    expect(await remind(day)).toBe(1);
    expect(await remind(day)).toBe(0);
    const q = await queued();
    expect(q.map((x) => x.kind)).toEqual(["live_day"]);
    expect(q[0]!.params).toMatchObject({
      buyer_id: buyers.tg,
      live: "Форма бровей",
      course: "Брови",
      at: "11.03.2027 07:00",
      has_link: false,
    });
  });

  it("за час — и ночью; перенос — напоминание снова", async () => {
    const start = new Date(night.getTime() + 40 * M);
    await put(start, { link: "https://zoom.us/j/9" });
    expect(await remind(night)).toBe(1);
    expect(await remind(night)).toBe(0);
    await put(new Date(start.getTime() + 20 * M), { link: "https://zoom.us/j/9" });
    expect(await remind(night)).toBe(1);
    const hours = (await queued()).filter((x) => x.kind === "live_hour");
    expect(hours).toHaveLength(2);
    expect(new Set(hours.map((h) => h.dedupe_key)).size).toBe(2);
  });

  it("запись готова — днём, купившим до начала, один раз; правка ссылки — без повтора", async () => {
    const start = new Date("2027-03-11T10:00:00Z");
    await put(start, { recording: "https://youtu.be/a" });
    const next = new Date("2027-03-12T06:00:00Z");
    expect(await remind(next)).toBe(1);
    await put(start, { recording: "https://youtu.be/b" });
    expect(await remind(next)).toBe(0);
    const rec = (await queued()).filter((x) => x.kind === "live_rec");
    expect(rec.map((r) => r.params.buyer_id)).toEqual([buyers.tg]);
    // Через неделю после эфира — уже не шлём (не догоняем старые эфиры).
    expect(await remind(new Date("2027-03-19T06:00:00Z"))).toBe(0);
  });

  it("текст и кнопка уведомления; за час без ссылки — без обещания ссылки", () => {
    const n = (kind: string, has_link: boolean) => ({
      id: 1,
      botId: P,
      audience: "buyer" as const,
      kind,
      caseId: null,
      orderId: null,
      params: { course: "Брови", live: "Форма", at: "11.03.2027 07:00", has_link },
    });
    expect(notificationLine(n("live_hour", true), "ru")).toContain("откроется за 15 минут");
    expect(notificationLine(n("live_hour", false), "ru")).not.toContain("откроется");
    expect(notificationLine(n("live_day", false), "kk")).toContain("Форма");
    expect(notificationLine(n("live_rec", false), "en")).toContain("recording");
    expect(notificationButtons(n("live_rec", false), "uz")).toEqual([
      { label: "📅 Efirlar", data: "lives" },
    ]);
    expect(notificationLine({ ...n("live_day", false), params: {} }, "ru")).toBeNull();
  });
});
