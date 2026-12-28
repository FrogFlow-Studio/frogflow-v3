import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeImageKey } from "@/core/catalog/image-url";

// /api/img: витрина просит уменьшенную копию (?w=). Фото со старым ключом без
// префикса арендатора (так лежат фото AATeach) тоже должны приходить уменьшенными:
// до 28.12 витрина отдавала их оригиналами и весила 9,7 МБ.
const BOT = "0bac1f86-5231-4e57-838d-2faa44d427e7";
const LEGACY = "1783175492616-14hpvn.jpeg";
const files = new Map<string, Blob>([
  [LEGACY, new Blob(["оригинал-220КБ"], { type: "image/jpeg" })],
  [`${LEGACY}@320`, new Blob(["превью-320"], { type: "image/jpeg" })],
]);
const downloads: string[] = [];

vi.mock("@/core/tenant/resolve.server", () => ({
  resolveTenant: async () => ({ id: BOT, settings: { served_by: "v2" } }),
}));
vi.mock("@/core/tenant/directory", () => ({ servedByV2: () => true }));
vi.mock("@/core/db/client.server", () => {
  const owned = { data: { id: "img-1" }, error: null };
  const q = {
    select: () => q,
    eq: () => q,
    limit: () => q,
    maybeSingle: async () => owned,
  };
  return {
    serviceDb: () => ({
      from: () => q,
      storage: {
        from: () => ({
          download: async (key: string, opts?: { transform?: { width: number } }) => {
            const k = opts?.transform ? `${key}@${opts.transform.width}` : key;
            downloads.push(k);
            const data = files.get(k);
            return data
              ? { data, error: null }
              : { data: null, error: { message: "Object not found" } };
          },
        }),
      },
    }),
  };
});

const { Route } = await import("@/routes/api/img.$botId.$");
const get = (
  Route.options as unknown as {
    server: {
      handlers: {
        GET: (a: { request: Request; params: Record<string, string> }) => Promise<Response>;
      };
    };
  }
).server.handlers.GET;

const call = (w?: number) => {
  const splat = encodeImageKey(BOT, LEGACY).split("/").pop()!;
  return get({
    request: new Request(`https://x/api/img/${BOT}/${splat}${w ? `?w=${w}` : ""}`),
    params: { botId: BOT, _splat: splat },
  });
};

beforeEach(() => {
  downloads.length = 0;
});

describe("/api/img: уменьшенные копии и кэш CDN", () => {
  it("старый ключ без префикса: ?w=320 отдаёт превью, а не оригинал", async () => {
    const r = await call(320);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("превью-320");
    expect(downloads).toContain(`${LEGACY}@320`);
  });

  it("без ?w= отдаётся оригинал", async () => {
    const r = await call();
    expect(await r.text()).toBe("оригинал-220КБ");
  });

  it("ответ кэширует CDN (s-maxage), а не только браузер", async () => {
    const r = await call(320);
    expect(r.headers.get("cache-control")).toMatch(/s-maxage=\d+/);
  });

  it("если Storage transform недоступен, отдаёт заранее загруженное .thumb.webp", async () => {
    const k = "abcdef0123456789abcdef01.jpg";
    files.set(`${BOT}/${k}`, new Blob(["оригинал-1МБ"], { type: "image/jpeg" }));
    files.set(`${BOT}/${k}.thumb.webp`, new Blob(["webp-превью"], { type: "image/webp" }));
    try {
      const splat = encodeImageKey(BOT, `${BOT}/${k}`).split("/").pop()!;
      const r = await get({
        request: new Request(`https://x/api/img/${BOT}/${splat}?w=320`),
        params: { botId: BOT, _splat: splat },
      });
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe("image/webp");
      expect(await r.text()).toBe("webp-превью");
    } finally {
      files.delete(`${BOT}/${k}`);
      files.delete(`${BOT}/${k}.thumb.webp`);
    }
  });
});
