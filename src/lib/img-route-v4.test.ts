import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * /api/img отдаёт картинки магазинам этого деплоя — v3 ("v2") и v4 ("v4").
 * Магазин v1 и без отметки — 404: его картинки отдаёт v1.
 */

const BOT = "11111111-2222-3333-4444-555555555555";
let servedBy: string | undefined;
const downloads: string[] = [];

vi.mock("@/core/tenant/resolve.server", () => ({
  resolveTenant: async () => ({ id: BOT, settings: servedBy ? { served_by: servedBy } : {} }),
}));
vi.mock("@/core/db/client.server", () => ({
  serviceDb: () => ({
    storage: {
      from: () => ({
        download: async (key: string) => {
          downloads.push(key);
          return { data: new Blob(["png"], { type: "image/png" }), error: null };
        },
      }),
    },
  }),
}));

const { Route } = await import("@/routes/api/img.$botId.$");
type Get = (a: {
  request: Request;
  params: { botId: string; _splat: string };
}) => Promise<Response>;
const GET = (Route.options as unknown as { server: { handlers: { GET: Get } } }).server.handlers
  .GET;
const { imagePath } = await import("@/core/catalog/image-url");
const path = imagePath(BOT, "p/a.png");
const call = () =>
  GET({
    request: new Request(`http://x${path}`),
    params: { botId: BOT, _splat: path.split("/").pop() ?? "" },
  });

beforeEach(() => {
  downloads.length = 0;
});

describe("картинки витрины по платформе магазина", () => {
  for (const s of ["v2", "v4"])
    it(`магазин ${s}: картинка отдаётся`, async () => {
      servedBy = s;
      const res = await call();
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      expect(downloads).toEqual([`${BOT}/p/a.png`]);
    });

  for (const s of ["v1", undefined])
    it(`магазин ${s ?? "без отметки"}: 404, хранилище не трогаем`, async () => {
      servedBy = s;
      expect((await call()).status).toBe(404);
      expect(downloads).toEqual([]);
    });
});
