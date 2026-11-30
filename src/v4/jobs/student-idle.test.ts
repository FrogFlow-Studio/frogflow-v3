import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import type { SendResult } from "@/channels/zernio/api.server";
import { pgliteV4, v4Db } from "../test/pg";
import { runV4Cron, type V4CronDeps, type V4Shop } from "./cron.server";

/**
 * «Ученик пропал 5 дней» (063) на настоящем пути крона: tick ставит напоминание,
 * notify-now доставляет его ученику со следующим уроком; повтор и два крона сразу —
 * второго нет; занимался 2 дня назад или прошёл курс — тихо; вернулся и снова
 * пропал — новое напоминание; куратору — строка в сводке.
 */
const A = "a4a4a4a4-0000-4000-8000-000000006401";
const D = 86_400_000;
const T0 = Date.parse("2026-12-20T08:00:00Z");
let pg: PGlite;
let course = "";
const lessons: string[] = [];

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

async function student(ext: string, name: string, startedAt: number) {
  const b = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', $2) returning id",
      [A, name],
    )
  ).rows[0]!.id;
  await pg.query(
    "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, 'telegram', $2, $3)",
    [A, ext, b],
  );
  await pg.query(
    `insert into v4.access (bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by)
     values ($1, $2, $3, 'club', 'active', 'manual', $4, $4::timestamptz + interval '60 days', 'test')`,
    [A, b, course, new Date(startedAt).toISOString()],
  );
  return b;
}

const done = (buyerId: string, i: number, at: number) =>
  pg.query(
    "insert into v4.lesson_progress (bot_id, buyer_id, lesson_id, completed_at) values ($1, $2, $3, $4)",
    [A, buyerId, lessons[i]!, new Date(at).toISOString()],
  );

const idle = async (audience: string) =>
  (
    await pg.query<{ n: number }>(
      "select count(*)::int as n from v4.notifications where bot_id = $1 and kind = 'student_idle' and audience = $2",
      [A, audience],
    )
  ).rows[0]!.n;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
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

describe("ученик пропал 5 дней", () => {
  it("одно напоминание со следующим уроком; повтор и два крона — второго нет", async () => {
    const lost = await student("8001", "Жанна", T0 - 10 * D);
    await done(lost, 0, T0 - 6 * D);
    const busy = await student("8002", "Ая", T0 - 10 * D);
    await done(busy, 0, T0 - 2 * D);
    const finished = await student("8003", "Мира", T0 - 20 * D);
    for (const i of [0, 1, 2]) await done(finished, i, T0 - 15 * D);

    const tg: Tg[] = [];
    const r = await runV4Cron("tick", deps(T0, tg));
    expect(r.studentsNudged).toBe(1);
    await runV4Cron("notify-now", deps(T0, tg));
    const sent = tg.filter((m) => m.chat === "8001");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("курсе «Ресницы с нуля»");
    expect(sent[0]!.text).toContain("«Изгибы»");
    expect(tg.some((m) => m.chat === "8002" || m.chat === "8003")).toBe(false);

    const [x, y] = await Promise.all([
      runV4Cron("tick", deps(T0 + D, tg)),
      runV4Cron("tick", deps(T0 + D, tg)),
    ]);
    expect(Number(x.studentsNudged) + Number(y.studentsNudged)).toBe(0);
    expect(await idle("buyer")).toBe(1);
    expect(await idle("seller")).toBe(1);
  });

  it("вернулся и снова пропал — новое напоминание с новым уроком", async () => {
    const id = (
      await pg.query<{ id: string }>(
        "select b.id from v4.buyers b join v4.buyer_channels c on c.buyer_id = b.id where c.external_id = '8001'",
      )
    ).rows[0]!.id;
    await done(id, 1, T0 + 2 * D);
    const tg: Tg[] = [];
    // Через 4 дня Жанна ещё в сроке; напоминание получает только Ая (занималась 6 дней назад).
    expect((await runV4Cron("tick", deps(T0 + 4 * D, tg))).studentsNudged).toBe(1);
    await runV4Cron("notify-now", deps(T0 + 4 * D, tg));
    expect(tg.filter((m) => m.chat === "8001")).toHaveLength(0);
    expect(tg.filter((m) => m.chat === "8002")).toHaveLength(1);
    expect((await runV4Cron("tick", deps(T0 + 8 * D, tg))).studentsNudged).toBe(1);
    await runV4Cron("notify-now", deps(T0 + 8 * D, tg));
    expect(
      tg
        .filter((m) => m.chat === "8001")
        .map((m) => m.text)
        .join("\n"),
    ).toContain("«Объёмы»");
  });
});
