import { describe, expect, it } from "vitest";
import { signBody } from "@/core/crm/webhook";
import { sendToService } from "./service.server";

const call = {
  id: "1-2-0",
  chatId: "1",
  step: "send",
  url: "https://crm.example.kz/in",
  data: { Имя: "Аня" },
  wait: true,
};
type Req = Parameters<NonNullable<Parameters<typeof sendToService>[1]["request"]>>[0];
type Res = Awaited<ReturnType<NonNullable<Parameters<typeof sendToService>[1]["request"]>>>;
const net = (...answers: Res[]) => {
  const seen: Req[] = [];
  return { seen, request: async (o: Req) => (seen.push(o), answers[seen.length - 1]!) };
};
const ok = (body: string, status = 200): Res => ({ ok: true, status, body });

describe("sendToService", () => {
  it("шлёт подписанный JSON с номером отправки", async () => {
    const n = net(ok("{}"));
    expect(await sendToService(call, { bot: "Цветы", key: "k", request: n.request })).toEqual({
      ok: true,
      body: "{}",
    });
    const { body, headers } = n.seen[0]!;
    expect(JSON.parse(body!)).toMatchObject({ id: "1-2-0", chat_id: "1", data: { Имя: "Аня" } });
    expect(headers["x-frogflow-signature"]).toBe(signBody(body!, "k"));
    expect(headers["idempotency-key"]).toBe("1-2-0");
  });
  it("тайм-аут и 500 не повторяет: данные могли дойти", async () => {
    const slow = net({ ok: false, error: "x", timedOut: true });
    expect(await sendToService(call, { bot: "b", request: slow.request })).toMatchObject({
      ok: false,
    });
    expect(slow.seen).toHaveLength(1);
    const broken = net(ok("", 500));
    expect(await sendToService(call, { bot: "b", request: broken.request })).toEqual({
      ok: false,
      error: "HTTP 500",
    });
    expect(broken.seen).toHaveLength(1);
  });
  it("соединения не было: одна повторная попытка", async () => {
    const n = net({ ok: false, error: "x", notSent: true }, ok("да"));
    expect(await sendToService(call, { bot: "b", request: n.request })).toEqual({
      ok: true,
      body: "да",
    });
  });
  it("ответ Google-скрипта читает там, куда он перенаправил, и только у Google", async () => {
    const google = { ...call, url: "https://script.google.com/macros/s/A/exec" };
    const to = (location: string): Res => ({ ok: true, status: 302, body: "", location });
    const n = net(to("https://script.googleusercontent.com/x"), ok('{"row":5}'));
    expect(await sendToService(google, { bot: "b", request: n.request })).toEqual({
      ok: true,
      body: '{"row":5}',
    });
    expect(n.seen[1]!.method).toBe("GET");
    const evil = net(to("https://evil.kz/"));
    expect(await sendToService(google, { bot: "b", request: evil.request })).toMatchObject({
      ok: false,
    });
    expect(evil.seen).toHaveLength(1);
    const other = net(to("https://script.googleusercontent.com/x"));
    expect(await sendToService(call, { bot: "b", request: other.request })).toMatchObject({
      ok: false,
    });
  });
  it("внутренний адрес не зовёт", async () => {
    const n = net();
    await sendToService({ ...call, url: "https://127.0.0.1/" }, { bot: "b", request: n.request });
    expect(n.seen).toEqual([]);
  });
});
