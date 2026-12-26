import { describe, expect, it } from "vitest";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec } from "@/core/builder/spec";
import { MemoryStore, simChat } from "./sim";

const ru = (s: string) => ({ ru: s });

function spec(): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Клуб", languages: ["ru"], defaultLanguage: "ru" },
    tables: {},
    start: "credit",
    steps: {
      credit: { type: "block", block: "invite.credit", next: "menu" },
      menu: {
        type: "message",
        text: ru("Меню"),
        buttons: [{ text: ru("Позвать друга"), go: "invite" }],
      },
      invite: { type: "block", block: "invite.link", next: "bye", onFail: "bye" },
      bye: { type: "end" },
    },
  };
}

describe("позвать друга invite.link / invite.credit", () => {
  it("описание проходит проверку", () => {
    expect(checkSpec(spec())).toMatchObject({ ok: true });
  });

  it("ссылка ведёт на бота с номером гостя и показывает счёт друзей", async () => {
    const chat = simChat(spec(), { chatId: "111" });
    await chat.command("start");
    const [m] = await chat.press("Позвать друга");
    expect(m?.text).toBe(
      "Позовите друзей: отправьте им ссылку на бота. Уже пришли по вашей ссылке: 0.",
    );
    const url = new URL(m!.buttons![0]!.url!);
    expect(url.origin + url.pathname).toBe("https://t.me/share/url");
    expect(url.searchParams.get("url")).toBe("https://t.me/sim_bot?start=r_111");
  });

  it("друг по ссылке засчитывается один раз, пригласивший получает сообщение", async () => {
    const store = new MemoryStore();
    const host = simChat(spec(), { store, chatId: "111" });
    await host.command("start");
    const friend = simChat(spec(), { store, chatId: "222", userName: "Дана" });
    await friend.command("start", "r_111");
    expect(friend.outbox.sent.find((x) => x.chatId === "111")?.text).toBe(
      "По вашей ссылке пришёл Дана. Спасибо, что позвали!",
    );
    await friend.command("start", "r_111");
    await friend.command("start");
    expect(await store.listRows("invites")).toMatchObject([
      { referrer: "111", invitee: "222", invitee_name: "Дана" },
    ]);
    await host.command("start");
    const [m] = await host.press("Позвать друга");
    expect(m?.text).toContain("по вашей ссылке: 1.");
  });

  it("старый гость и сам себе по ссылке не засчитываются", async () => {
    const store = new MemoryStore();
    const old = simChat(spec(), { store, chatId: "333" });
    await old.command("start");
    await old.command("start", "r_111");
    const self = simChat(spec(), { store, chatId: "444" });
    await self.command("start", "r_444");
    expect(await store.listRows("invites")).toEqual([]);
  });
});
