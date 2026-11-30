import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import { addQuickReply, deleteQuickReply, listQuickReplies } from "./quick-replies";

/**
 * Быстрые ответы (059): добавить, тот же второй раз — та же запись, два клика сразу —
 * одна; 50 — предел; удалить; чужой магазин не видит и не удаляет.
 */
const A = "a9a9a9a9-0000-4000-8000-000000005901";
const B = "b9b9b9b9-0000-4000-8000-000000005902";
let pg: PGlite;

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
}, 60_000);
afterAll(async () => pg?.close());

describe("быстрые ответы v4", () => {
  it("добавить; повтор и два клика сразу — одна запись", async () => {
    const db = pgliteV4(pg, { botId: A });
    const input = {
      botId: A,
      title: "Доставка",
      body: "Доставка 1–2 дня по Алматы.",
      by: "seller",
    };
    const [one, two] = await Promise.all([addQuickReply(db, input), addQuickReply(db, input)]);
    expect(one).toMatchObject({ ok: true });
    expect(two).toEqual(one);
    expect(await addQuickReply(db, { ...input, title: "  Доставка " })).toEqual(one);
    expect(await listQuickReplies(db, A)).toEqual([
      { id: (one as { id: string }).id, title: "Доставка", body: "Доставка 1–2 дня по Алматы." },
    ]);
    expect(await addQuickReply(db, { ...input, body: "  " })).toEqual({
      ok: false,
      code: "bad_input",
    });
  });

  it("чужой магазин не видит и не удаляет", async () => {
    const mine = await listQuickReplies(pgliteV4(pg, { botId: A }), A);
    const dbB = pgliteV4(pg, { botId: B });
    expect(await listQuickReplies(dbB, A)).toEqual([]);
    expect(await deleteQuickReply(dbB, A, mine[0]!.id)).toBe(false);
    expect(await listQuickReplies(pgliteV4(pg, { botId: A }), A)).toHaveLength(1);
  });

  it("предел 50, удаление освобождает место", async () => {
    const db = pgliteV4(pg, { botId: A });
    for (let i = 2; i <= 50; i++) {
      const r = await addQuickReply(db, {
        botId: A,
        title: `Ответ ${i}`,
        body: `Текст ${i}`,
        by: "s",
      });
      expect(r.ok).toBe(true);
    }
    expect(await addQuickReply(db, { botId: A, title: "Лишний", body: "x", by: "s" })).toEqual({
      ok: false,
      code: "full",
    });
    const list = await listQuickReplies(db, A);
    expect(list).toHaveLength(50);
    expect(await deleteQuickReply(db, A, list[0]!.id)).toBe(true);
    expect(await deleteQuickReply(db, A, list[0]!.id)).toBe(false);
    expect((await addQuickReply(db, { botId: A, title: "Лишний", body: "x", by: "s" })).ok).toBe(
      true,
    );
  });
});
