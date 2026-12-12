import { describe, expect, it } from "vitest";
import { assistantButtons, assistantTap, sellerChatRole } from "./dispatch.server";

/** Кнопки «Да»/«Нет» помощника несут номер предложения (21.8, 098). */
describe("кнопки помощника", () => {
  it("номер едет в кнопке и читается обратно; старые кнопки без номера — как слово", () => {
    const [yes, no] = assistantButtons("kk", 42);
    expect(yes).toEqual({ label: "Иә", data: "v4a:yes:42" });
    expect(no).toEqual({ label: "Жоқ", data: "v4a:no:42" });
    expect(assistantTap(yes!.data)).toEqual({ text: "yes", id: 42 });
    expect(assistantTap("v4a:no")).toEqual({ text: "no" });
    expect(assistantTap("v4a:yes:abc")).toBeNull();
    expect(assistantTap("offer:1")).toBeNull();
    expect(assistantButtons("ru", 0)[0]!.data).toBe("v4a:yes");
  });
});

describe("роль в чате уведомлений (21.9)", () => {
  const msg = (chat: number, from: number) => ({
    message: { chat: { id: chat }, from: { id: from } },
  });
  it("владелец пишет в группу уведомлений — роль владельца, а не менеджера", () => {
    expect(sellerChatRole(msg(-100500, 777), "777")).toBe("owner");
    expect(sellerChatRole(msg(777, 777), 777)).toBe("owner");
  });
  it("другой участник группы и чужой личный чат — менеджер", () => {
    expect(sellerChatRole(msg(-100500, 888), "777")).toBe("manager");
    expect(sellerChatRole(msg(777, 888), "777")).toBe("manager");
  });
  it("кнопка «Да» — по тому, кто нажал", () => {
    const tap = (from: number) => ({
      callback_query: { from: { id: from }, message: { chat: { id: -100500 } } },
    });
    expect(sellerChatRole(tap(777), "777")).toBe("owner");
    expect(sellerChatRole(tap(888), "777")).toBe("manager");
  });
  it("владелец не записан или отправителя нет — менеджер", () => {
    expect(sellerChatRole(msg(-1, 777), null)).toBe("manager");
    expect(sellerChatRole(msg(-1, 777), "")).toBe("manager");
    expect(sellerChatRole({ message: { chat: { id: 777 } } }, "777")).toBe("manager");
  });
});
