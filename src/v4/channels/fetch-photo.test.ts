import { afterEach, describe, expect, it, vi } from "vitest";

describe("фото чека из Direct", () => {
  afterEach(() => vi.unstubAllGlobals());
  const respond = (body: string, type: string | null) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(body, { headers: type ? { "content-type": type } : {} })),
    );

  it("картинка — байты; страница ошибки или PDF — пусто", async () => {
    const { fetchPhoto } = await import("./dispatch.server");
    respond("jpg-bytes", "image/jpeg");
    expect((await fetchPhoto("https://cdn.example/a.jpg"))?.byteLength).toBe(9);
    respond("<html>expired</html>", "text/html; charset=utf-8");
    expect(await fetchPhoto("https://cdn.example/a.jpg")).toBeUndefined();
    respond("%PDF", "application/pdf");
    expect(await fetchPhoto("https://cdn.example/a.pdf")).toBeUndefined();
  });
});
