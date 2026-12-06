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

  it("без Content-Length большое фото отсекается при чтении (5.3)", async () => {
    const { fetchPhoto } = await import("./dispatch.server");
    let pulled = 0;
    const chunk = new Uint8Array(1024 * 1024);
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled++;
        if (pulled > 50) c.close();
        else c.enqueue(chunk);
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(body, { headers: { "content-type": "image/jpeg" } })),
    );
    expect(await fetchPhoto("https://cdn.example/big.jpg")).toBeUndefined();
    expect(pulled).toBeLessThan(15);
  });
});
