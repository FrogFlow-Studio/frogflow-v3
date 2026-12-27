import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";
import type { BotSpec, Step } from "@/core/builder/spec";
import { MemoryStore } from "@/core/builder/sim/memory";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { telegramApi } from "@/channels/telegram/api";
import { fakeDb, type FakeDb } from "../../../../tests/fake-db";
import type { SendOptions, SendResult, ZernioTransport } from "../api.server";

/**
 * «Свой бот» в Instagram и WhatsApp от события Zernio до ответа: настоящие обработчик, движок
 * и карточка клиента; подменены отправка в Zernio, Bot API (fetch) и таблицы builder.
 */
let store = new MemoryStore();
vi.mock("@/core/builder/store.server", () => ({ builderStore: () => store }));
const reported: string[] = [];
vi.mock("@/lib/errors", async (orig) => ({
  ...(await orig<typeof import("@/lib/errors")>()),
  reportError: async (e: unknown) => void reported.push(e instanceof Error ? e.message : String(e)),
}));
const { handleZernioMessage } = await import("../handle-message");
const { builderReply, runBuilderJobsFor } =
  await import("@/channels/telegram/builder/handle.server");

type Sent = { text: string; o: SendOptions };
let sent: Sent[] = [];
let toSeller: Array<Record<string, unknown>> = [];
let answer: (text: string, o: SendOptions) => SendResult = () => ({ ok: true });

const transport = {
  send: async (_c: string, _a: string, text: string, o: SendOptions) => {
    sent.push({ text, o });
    return answer(text, o);
  },
  tail: async () => [],
  download: async () => null,
} as unknown as ZernioTransport;
vi.mock("../api.server", async (orig) => {
  const real = await orig<typeof import("../api.server")>();
  return {
    ...real,
    liveTransport: {
      send: (...a: unknown[]) => (transport.send as never as (...x: unknown[]) => unknown)(...a),
    },
  };
});

beforeEach(() => {
  setEnvForTests({});
  store = new MemoryStore();
  sent = [];
  toSeller = [];
  reported.length = 0;
  answer = () => ({ ok: true });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (String(url).endsWith("/sendMessage"))
      toSeller.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  setEnvForTests(undefined);
});

const ru = (s: string) => ({ ru: s });
const steps: Record<string, Step> = {
  hi: {
    type: "message",
    text: ru("Привет! Что показать?"),
    buttons: [
      { text: ru("Афиша"), go: "poster" },
      { text: ru("Адрес"), go: "address" },
      { text: ru("Цены"), go: "prices" },
      { text: ru("Заявка"), go: "guests" },
    ],
  },
  poster: { type: "end", text: ru("Афиша: пятница") },
  address: { type: "end", text: ru("Адрес: Абая, 1") },
  prices: { type: "end", text: ru("Цены: 5 000 ₸") },
  guests: {
    type: "ask",
    text: ru("Сколько гостей?"),
    input: "number",
    saveAs: "guests",
    next: "done",
  },
  done: { type: "end", text: ru("Гостей: {guests}") },
} as never;
const spec: BotSpec = {
  specVersion: 1,
  bot: { name: "Вечеринки", languages: ["ru"], defaultLanguage: "ru" },
  tables: {},
  start: "hi",
  steps,
};

let bots = 0;
function shop(platform: "instagram" | "whatsapp", on = true, status = "active") {
  const id = `00000000-0000-4000-9000-${String(++bots).padStart(12, "0")}`;
  const db: FakeDb = fakeDb({ unique: { app_settings: [["bot_id", "key"]] } });
  db.tables.app_settings = [{ bot_id: id, key: "admin_chat_id", value: "777" }];
  const versions = {
    select: () => versions,
    eq: () => versions,
    in: () => versions,
    insert: async () => ({ error: null }),
    order: async () => ({ data: [], error: null }),
    maybeSingle: async () => ({ data: { spec }, error: null }),
  };
  const ctx = {
    tenant: {
      id,
      status,
      telegramTokenEnc: "enc",
      pausedMessage: "Бот на паузе",
      modules: { [platform]: true },
      settings: {
        served_by: "v2",
        builder: { live_version: 1 },
        telegram: { username: "party_bot" },
        ...(on ? { builder_channels: [platform] } : {}),
      },
    },
    db: Object.assign(db, { schema: () => ({ from: () => versions }) }),
    timezone: "Asia/Almaty",
    secrets: { telegramToken: () => "T" },
  } as unknown as TenantContext;
  const event = (over: Record<string, unknown>) =>
    handleZernioMessage(
      ctx,
      {
        account: { platform, accountId: "acc" },
        conversation: { id: "conv" },
        message: { sender: { id: "77001112233", name: "Аня", username: "anya" }, ...over },
      } as never,
      transport,
    );
  return {
    ctx,
    db,
    api: telegramApi("T"),
    event,
    say: (text: string) => event({ text }),
    chat: `${platform === "instagram" ? "ig" : "wa"}_77001112233`,
  };
}
const texts = () => sent.map((s) => s.text);
const closed: SendResult = {
  ok: false,
  error: "окно",
  failure: { status: 403, platformCode: 10, platformSubcode: 2534022 },
};

describe("«Свой бот» в Instagram и WhatsApp", () => {
  it("первое сообщение открывает бота, набранный номер нажимает кнопку", async () => {
    const s = shop("instagram");
    const r = await s.say("Здравствуйте");
    expect(r.status).toBe("processed");
    expect(texts()).toEqual(["Привет! Что показать?\n\n1. Афиша\n2. Адрес\n3. Цены\n4. Заявка"]);
    await s.say("2");
    expect(texts().at(-1)).toBe("Адрес: Абая, 1");
    expect(reported).toEqual([]);
  });

  it("после вопроса число — это ответ, а не кнопка прежнего меню", async () => {
    const s = shop("instagram");
    await s.say("Здравствуйте");
    await s.say("заявка");
    expect(texts().at(-1)).toBe("Сколько гостей?");
    await s.say("2");
    expect(texts().at(-1)).toBe("Гостей: 2");
  });

  it("в WhatsApp варианты уходят списком, нажатая строка находит шаг", async () => {
    const s = shop("whatsapp");
    await s.say("Привет");
    const list = sent[0]!.o.interactive as {
      action: { sections: Array<{ rows: Array<{ id: string }> }> };
    };
    const row = list.action.sections[0]!.rows[2]!.id;
    await s.event({ text: "", metadata: { interactiveType: "list_reply", interactiveId: row } });
    expect(texts().at(-1)).toBe("Цены: 5 000 ₸");
  });

  it("не включён — в канале прежний магазин, бот молчит", async () => {
    const s = shop("instagram", false);
    await s.say("Здравствуйте").catch(() => null);
    expect(texts().join()).not.toContain("Что показать?");
  });

  it("приостановленный бот отвечает только своим сообщением о паузе", async () => {
    await shop("instagram", true, "paused").say("Здравствуйте");
    expect(texts()).toEqual(["Бот на паузе"]);
  });

  it("продавец ответил сам в приложении — бот замолкает и передаёт слова клиента", async () => {
    const s = shop("instagram");
    await s.say("Здравствуйте");
    const before = sent.length;
    await s.event({ text: "Сейчас помогу", direction: "outgoing", sentVia: "human" });
    await s.say("А можно со скидкой?");
    expect(sent).toHaveLength(before);
    expect(String(toSeller.at(-1)?.text)).toContain("А можно со скидкой?");
    expect(String(toSeller.at(-1)?.text)).toContain(`[#c:${s.chat}]`);
  });

  it("эхо ответа самого бота его не останавливает", async () => {
    const s = shop("instagram");
    await s.say("Здравствуйте");
    await s.event({ text: "Привет!", direction: "outgoing", sentVia: "api" });
    await s.say("1");
    expect(texts().at(-1)).toBe("Афиша: пятница");
  });

  it("прошли сутки: продавец узнаёт об этом один раз и с текстом, ответ из админки честен", async () => {
    const s = shop("instagram");
    await s.say("Здравствуйте");
    answer = () => closed;
    const at = new Date(Date.now() - 1000).toISOString();
    for (const step of ["poster", "address"])
      await store.restoreJob({ key: `${s.chat}:${step}`, chatId: s.chat, step, at });
    await runBuilderJobsFor(s.ctx, s.api, 1);
    expect(toSeller).toHaveLength(1);
    expect(String(toSeller[0]!.text)).toContain("Аня");
    expect(String(toSeller[0]!.text)).toMatch(/Афиша: пятница|Адрес: Абая, 1/);
    expect(await builderReply(s.ctx, s.api, 1, s.chat, { text: "Вы где?" }, "Яков")).toBe("window");
    expect(reported).toEqual([]);
  });

  it("неизвестно, дошло ли: второй раз не шлём", async () => {
    const s = shop("instagram");
    answer = () => ({ ok: false, error: "500", failure: { status: 500 } });
    await s.say("Здравствуйте");
    expect(sent).toHaveLength(1);
    expect(reported).toHaveLength(1);
  });
});
