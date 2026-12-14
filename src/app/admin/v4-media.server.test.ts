import { describe, expect, it } from "vitest";
import { stampedKeyV4 } from "@/core/delivery/watermark.server";
import { addV4ProductFile } from "./v4-media.server";

const BOT = "11111111-2222-3333-4444-555555555555";
const PRODUCT = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

describe("файл товара v4 из панели", () => {
  it("копию со знаком из `<магазин>/wm/` оригиналом не берём: её удалит чистка", async () => {
    const calls: string[] = [];
    const db = { call: async (fn: string) => (calls.push(fn), []) } as never;
    const ctx = { tenant: { id: BOT }, db: {} } as never;
    const r = await addV4ProductFile(
      ctx,
      {
        productId: PRODUCT,
        key: stampedKeyV4(BOT, 12, PRODUCT, `${BOT}/orig.pdf`),
        fileName: "Урок.pdf",
        fileBytes: 10,
        language: "ru",
      },
      db,
    );
    expect(r).toEqual({ ok: false, code: "bad_key" });
    expect(calls).toEqual([]);
  });
});
