import { forcedToolChoice } from "@/core/ai/pure";
import { beforeEach, describe, expect, it } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import type { ConsultantProduct } from "./catalog";
import {
  decidePricelistReply,
  modelParams,
  phoneIn,
  PRICELIST_MODELS,
  type PricelistData,
  type PricelistState,
} from "./engine.server";
import { toTurn } from "./turn.server";
import { withModelCategories, writesRubles } from "./finalize";
import { priceRub } from "./rate";
import type { ProductMedia } from "./media";
import type { ConsultantKnowledgeArticle } from "./knowledge";
import type { V2Image } from "./images";

/**
 * Консультант по прайсу (перенос tests/consultant-v2-engine.test.ts v1): решает
 * модель, код даёт данные и защищает. Ответ модели подменяется — проверяется,
 * что уходит в модель и что делается с её ответом и вызовами инструментов.
 */

const catalog: ConsultantProduct[] = [
  {
    id: "T1",
    name: "Uchino полотенце банное",
    category: "Полотенца",
    size: "50x100",
    colors: ["белый", "серый"],
    price_kzt: 9000,
    stock: true,
  },
];

type Sent = {
  system: { text: string }[];
  tools: { name: string }[];
  messages: { role: string; content: unknown }[];
  tool_choice?: unknown;
};
let requests: Sent[] = [];
let responses: (Anthropic.ContentBlock[] | "late" | Error)[] = [];
const knowledgeArticles: ConsultantKnowledgeArticle[] = [];
const media: ProductMedia[] = [
  { id: "m1", match: "Uchino полотенце", path: "bot/t1.jpg", kind: "image", createdAt: "" },
];

function reply(content: unknown[]): Anthropic.ContentBlock[] {
  return content as Anthropic.ContentBlock[];
}

beforeEach(() => {
  requests = [];
  responses = [];
  knowledgeArticles.length = 0;
});

// Днём по Алматы (11:00): ночью к сообщению добавляется пометка о нерабочих часах.
const DAY = new Date("2026-09-25T06:00:00Z");

type Opts = {
  catalog?: ConsultantProduct[];
  now?: Date;
  images?: V2Image[];
  storyProductIds?: string[];
  storyMediaUrl?: string;
  storyId?: string;
  storyPermalink?: string;
  storyCaption?: string;
  storyTags?: PricelistData["storyTags"];
  fetchImage?: (url: string) => Promise<V2Image | null>;
  onToolCall?: (name: string) => void;
  /** Курс рубля; null — курса нет (getUsableRate вернул null). */
  rate?: PricelistData["rate"];
  hours?: PricelistData["hours"];
  persona?: PricelistData["persona"];
  virtualIntro?: PricelistData["virtualIntro"];
  channel?: string;
};

function dataOf(o: Opts): PricelistData {
  return {
    catalog: o.catalog ?? catalog,
    synonyms: [],
    shopUrl: "https://bovi.kz",
    store: { address: "Сатпаева, 3", phone: "+7 777", hours: "10–22" },
    articles: knowledgeArticles,
    rate:
      o.rate !== undefined ? o.rate : { rate: 4.2, updatedAt: DAY.toISOString(), source: "test" },
    hours: o.hours ?? { open: 10, close: 21 },
    timezone: "Asia/Almaty",
    ...(o.persona ? { persona: o.persona } : {}),
    ...(o.virtualIntro ? { virtualIntro: o.virtualIntro } : {}),
    storyTags: o.storyTags ?? [],
    loadMedia: async () => media,
    mediaUrl: (path) => `https://test.app/api/img/bot/${path}`,
  };
}

async function decide(text: string, state: PricelistState = {}, o: Opts = {}) {
  const d = await decidePricelistReply(dataOf(o), {
    text,
    state,
    now: o.now ?? DAY,
    images: o.images,
    storyProductIds: o.storyProductIds,
    story:
      o.storyMediaUrl || o.storyId
        ? {
            storyId: o.storyId ?? null,
            mediaUrl: o.storyMediaUrl ?? null,
            caption: o.storyCaption,
            permalink: o.storyPermalink ?? null,
          }
        : undefined,
    fetchImage: o.fetchImage ?? (async () => null),
    onToolCall: o.onToolCall,
    channel: o.channel,
    call: async (req) => {
      requests.push(JSON.parse(JSON.stringify(req)) as Sent);
      const next = responses.shift();
      if (next instanceof Error) throw next;
      if (next === "late" || next === undefined) return "late";
      return { content: next, stop_reason: "end_turn" } as unknown as Anthropic.Message;
    },
  });
  return { d, turn: toTurn(d, text) };
}

const lastMessage = (i: number) => JSON.stringify(requests[i]!.messages.at(-1));

describe("консультант по прайсу", () => {
  it("образ, который задал продавец, доходит до подсказки модели между метками", async () => {
    responses.push(reply([{ type: "text", text: "Здравствуйте. Что подсказать?" }]));
    await decide(
      "Здравствуйте",
      {},
      {
        persona: { brand: "Хлопок", about: "Детский текстиль.", tone: "Тепло.", specialities: "" },
      },
    );
    const system = requests[0]!.system[0]!.text;
    expect(system).toContain("магазина «Хлопок»");
    expect(system).toContain(
      "<<<ТЕКСТ ПРОДАВЦА>>>\nМагазин: Хлопок\nО магазине: Детский текстиль.",
    );
    expect(system).not.toContain("BOVI");
  });

  it("галочка «Виртуальный консультант» доходит до подсказки с часами живого консультанта", async () => {
    responses.push(
      reply([{ type: "text", text: "Здравствуйте. Я виртуальный консультант BOVI." }]),
    );
    responses.push(reply([{ type: "text", text: "Здравствуйте. Что вас интересует?" }]));
    await decide("Здравствуйте", {}, { virtualIntro: { open: 10, close: 20 } });
    await decide("Здравствуйте");
    expect(requests[0]!.system[0]!.text).toContain("вам ответят в рабочее время, с 10:00 до 20:00");
    expect(requests[1]!.system[0]!.text).not.toContain("ВИРТУАЛЬНЫЙ КОНСУЛЬТАНТ");
  });

  it("кеш: инструменты и система с прайсом — на час, хвост переписки — на 5 минут", async () => {
    responses.push(reply([{ type: "text", text: "Здравствуйте. Что подсказать?" }]));
    await decide("Здравствуйте");
    const sent = requests[0]! as unknown as {
      system: Array<{ cache_control?: unknown }>;
      tools: Array<{ cache_control?: unknown }>;
      messages: Array<{ content: Array<{ cache_control?: unknown }> | string }>;
    };
    expect(sent.system[0]!.cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
    expect(sent.tools.at(-1)!.cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
    const tail = sent.messages.at(-1)!.content;
    expect(Array.isArray(tail) && tail.at(-1)!.cache_control).toEqual({
      type: "ephemeral",
      ttl: "5m",
    });
  });

  it("отказ модели (stop_reason refusal) — без текста покупателю, передача менеджеру", async () => {
    const d = await decidePricelistReply(dataOf({}), {
      text: "Есть полотенца?",
      state: {},
      now: DAY,
      fetchImage: async () => null,
      call: async (req) => {
        requests.push(JSON.parse(JSON.stringify(req)) as Sent);
        return {
          content: [{ type: "text", text: "Не могу помочь." }],
          stop_reason: "refusal",
        } as unknown as Anthropic.Message;
      },
    });
    expect(d.reply).toBe("");
    expect(d.handoff).toMatchObject({ reason: "no_answer" });
    expect(d.tools).toContain("refusal");
    expect(requests).toHaveLength(1);
  });

  it("Haiku 5.5 и Sonnet 5 — без размышления, Haiku 4.5 — как есть", () => {
    expect(modelParams("claude-haiku-5-5")).toEqual({ thinking: { type: "disabled" } });
    expect(modelParams("claude-sonnet-5")).toEqual({ thinking: { type: "disabled" } });
    expect(modelParams("claude-haiku-4-5-20251001")).toEqual({});
    expect(PRICELIST_MODELS).toContain("claude-haiku-5-5");
  });

  it("Sonnet 5.5: без размышления через between_tools (disabled у неё — 400), принудительный инструмент не шлём", () => {
    expect(modelParams("claude-sonnet-5-5")).toEqual({
      thinking: { type: "between_tools" },
      output_config: { effort: "high" },
    });
    expect(forcedToolChoice("claude-sonnet-5-5")).toBe(false);
    expect(forcedToolChoice("claude-sonnet-5")).toBe(true);
    expect(PRICELIST_MODELS).toContain("claude-sonnet-5-5");
  });

  it("свои рабочие часы продавца: 11:00 при часах 12–20 — нерабочее время, при 10–21 — нет", async () => {
    responses.push(reply([{ type: "text", text: "Здравствуйте." }]));
    await decide("Здравствуйте", {}, { hours: { open: 12, close: 20 } });
    expect(lastMessage(0)).toContain("Сейчас нерабочее время магазина (с 20:00 до 12:00)");
    responses.push(reply([{ type: "text", text: "Здравствуйте." }]));
    await decide("Здравствуйте");
    expect(lastMessage(1)).not.toContain("нерабочее время");
  });

  it("обычный ответ: короткий промпт, прайс в нём, свои инструменты вместо ask_manager", async () => {
    responses.push(reply([{ type: "text", text: "50х100 — 9 000 ₸. Какой цвет?" }]));
    const { turn } = await decide("Есть полотенца для рук?");
    expect(turn.reply).toBe("50х100 - 9 000 ₸. Какой цвет?");
    expect(turn.handoff).toBeNull();
    const sent = requests[0]!;
    expect(sent.system[0]!.text).toContain("КТО ВЫ");
    // Вместо прайса — карта ассортимента: раздел, марка, размеры, цена «от».
    expect(sent.system[0]!.text).toContain("КАРТА АССОРТИМЕНТА");
    expect(sent.system[0]!.text).toMatch(
      /Полотенца — полотенце \(Uchino\): 1 поз\.; размеры 50x100; от 9\s000 ₸/,
    );
    expect(sent.system[0]!.text).not.toContain("Uchino полотенце банное");
    const names = sent.tools.map((t) => t.name);
    expect(names).toContain("handoff_to_manager");
    expect(names).toContain("remember_customer");
    expect(names).not.toContain("ask_manager");
    expect(lastMessage(0)).toContain("Есть полотенца для рук?");
  });

  it("remember_customer: сказанное покупателем запоминается и приходит пометкой в следующий раз", async () => {
    responses.push(
      reply([
        {
          type: "tool_use",
          id: "t1",
          name: "remember_customer",
          input: { looking_for: "полотенца", for_whom: "подарок маме", budget: "до 50 тысяч" },
        },
      ]),
      reply([{ type: "text", text: "Для подарка есть Uchino 50х100 — 9 000 ₸. Какой цвет?" }]),
    );
    const { turn } = await decide("Ищу полотенца маме в подарок, до 50 тысяч");
    expect(turn.patch.profile).toEqual({
      looking_for: "полотенца",
      for_whom: "подарок маме",
      budget: "до 50 тысяч",
    });
    expect(requests).toHaveLength(2);

    responses.push(reply([{ type: "text", text: "Белый есть." }]));
    await decide("А белый?", { profile: turn.patch.profile });
    expect(lastMessage(2)).toContain("Что известно о покупателе");
    expect(lastMessage(2)).toContain("подарок маме");
  });

  it("память о покупателе из диалога, начатого в v1, читается (v2_profile)", async () => {
    responses.push(reply([{ type: "text", text: "Белый есть." }]));
    await decide("А белый?", { v2_profile: { for_whom: "подарок маме" } });
    expect(lastMessage(0)).toContain("подарок маме");
  });

  it("передачу менеджеру решает модель: причина и суть уходят в задачу, фраза — покупателю", async () => {
    responses.push(
      reply([
        { type: "text", text: "Подключаю менеджера, она оформит заказ!" },
        {
          type: "tool_use",
          id: "t1",
          name: "handoff_to_manager",
          input: { reason: "purchase", summary: "Uchino 50х100 белый, 2 шт" },
        },
      ]),
    );
    // Телефон и город уже спрашивали — передача сразу.
    const { d, turn } = await decide("Беру два белых", { contact_asked: true });
    expect(requests).toHaveLength(1);
    expect(d.handoff?.reason).toBe("purchase");
    expect(turn.reply).toBe("Подключаю менеджера, она оформит заказ.");
    expect(turn.handoff).toMatchObject({
      kind: "lead",
      reason: "purchase",
      summary: "Uchino 50х100 белый, 2 шт",
    });
  });

  it("карточка менеджеру: суть и что известно о покупателе", async () => {
    responses.push(
      reply([
        { type: "text", text: "Передаю менеджеру, она оформит заказ." },
        {
          type: "tool_use",
          id: "t1",
          name: "handoff_to_manager",
          input: { reason: "purchase", summary: "Uchino 50х100 белый, 2 шт" },
        },
      ]),
    );
    const profile = {
      looking_for: "полотенца",
      for_whom: "подарок маме",
      size: "50х100",
      country: "Россия",
      city: "Москва",
      delivery: "СДЭК",
      phone: "+7 916 000 00 00",
    };
    const { turn } = await decide("Беру два", { profile });
    const note = turn.handoff!.summary;
    expect(note).toContain("Uchino 50х100 белый, 2 шт");
    expect(note).toContain(
      "О покупателе: полотенца; подарок маме; размер 50х100; Москва, Россия; СДЭК",
    );
    // Телефон — в контакты задачи, не в строку «О покупателе».
    expect(turn.handoff!.customerContact).toBe("+7 916 000 00 00");
  });

  it("рубли считает код: модель пишет тенге, покупатель видит рубли по формуле", async () => {
    responses.push(reply([{ type: "text", text: "Uchino 50х100 — 9 000 ₸." }]));
    const { turn } = await decide("Сколько в рублях?");
    expect(turn.reply).toBe(`Uchino 50х100 - ${priceRub(9000, 4.2).toLocaleString("ru-RU")} ₽.`);
    expect(turn.patch.rub).toBe(true);
    // В карте ассортимента рублей нет — путать нечего.
    const line = requests[0]!.system[0]!.text.split("\n").find((l) => l.startsWith("• Полотенца"));
    expect(line).toMatch(/9\s000 ₸/);
    expect(line).not.toContain("₽");
  });

  it("модель сама написала рубли — ответ переспрашивается в тенге, рубли считает код", async () => {
    responses.push(
      reply([
        {
          type: "text",
          text: "Uchino 50х100 — примерно 2 016 ₽. Точный расчёт уточнит менеджер.",
        },
      ]),
      reply([{ type: "text", text: "Uchino 50х100 — 9 000 ₸." }]),
    );
    const { turn } = await decide("Сколько в рублях?");
    // Напоминание о рублях — в самом сообщении покупателя.
    expect(lastMessage(0)).toContain("Покупателю нужны рубли");
    expect(requests).toHaveLength(2);
    expect(lastMessage(1)).toContain("цены — в тенге");
    expect(turn.reply).toBe(`Uchino 50х100 - ${priceRub(9000, 4.2).toLocaleString("ru-RU")} ₽.`);
    expect(turn.tools).toContain("fix:rubles_by_model");
    // В историю — тенге: в них модель и продолжит разговор.
    expect(turn.historyReply).toBe("Uchino 50х100 - 9 000 ₸.");
  });

  it("рублей не просили — напоминания о них нет, история та же, что ушла покупателю", async () => {
    responses.push(reply([{ type: "text", text: "Uchino 50х100 — 9 000 ₸." }]));
    const { turn } = await decide("Есть полотенца?");
    expect(lastMessage(0)).not.toContain("рублях");
    expect(turn.historyReply).toBeUndefined();
  });

  it("выбор рублей из диалога, начатого в v1, сохраняется (v2_rub)", async () => {
    responses.push(reply([{ type: "text", text: "Uchino 50х100 — 9 000 ₸." }]));
    const { turn } = await decide("Белое сколько?", { v2_rub: true });
    expect(turn.reply).toContain("₽");
  });

  it("черновик с чужой ценой не уходит: модель переписывает один раз по пометке", async () => {
    const pillows: ConsultantProduct[] = [
      {
        id: "S1",
        name: "Traumina подушка из функц. волокна Swing light 50х70",
        category: "Подушки",
        size: "50х70",
        colors: [],
        price_kzt: 55000,
        stock: true,
      },
      {
        id: "S2",
        name: "Traumina подушка из функц. волокна Swing Extra Light 50х70",
        category: "Подушки",
        size: "50х70",
        colors: [],
        price_kzt: 50000,
        stock: true,
      },
      ...Array.from({ length: 30 }, (_, i) => ({
        id: `N${i}`,
        name: `BOVI КПБ модель ${i}`,
        category: "КПБ",
        size: "200x220",
        colors: [],
        price_kzt: 300000 + i,
        stock: true,
      })),
    ];
    responses.push(
      reply([
        { type: "text", text: "Traumina Swing Light 50х70 - 50 000 ₸. Какой цвет? И размер?" },
      ]),
      reply([{ type: "text", text: "Traumina Swing Light 50х70 - 55 000 ₸. Какой размер нужен?" }]),
    );
    const { turn } = await decide("помягче", {}, { catalog: pillows });
    expect(requests).toHaveLength(2);
    const note = lastMessage(1);
    expect(note).toContain("Цена не той позиции");
    expect(note).toMatch(/55\s000/);
    expect(note).toContain("больше одного вопроса");
    expect(turn.reply).toBe("Traumina Swing Light 50х70 - 55 000 ₸. Какой размер нужен?");
    expect(turn.tools).toContain("fix:draft:price+questions");
  });

  it("обещал менеджера, но не позвал — модель переписывает и зовёт", async () => {
    responses.push(
      reply([{ type: "text", text: "Передаю менеджеру, она оформит заказ." }]),
      reply([
        { type: "text", text: "Передаю менеджеру, она оформит заказ." },
        {
          type: "tool_use",
          id: "t1",
          name: "handoff_to_manager",
          input: { reason: "purchase", summary: "Uchino 50х100" },
        },
      ]),
    );
    const { turn } = await decide("Беру", { contact_asked: true });
    expect(requests).toHaveLength(2);
    expect(lastMessage(1)).toContain("не вызвали handoff_to_manager");
    expect(turn.handoff?.reason).toBe("purchase");
  });

  it("заказ без телефона: сначала телефон и как забрать — как у v1, менеджеру пока не передаём", async () => {
    responses.push(
      reply([
        { type: "text", text: "Передаю менеджеру, она оформит заказ." },
        {
          type: "tool_use",
          id: "t1",
          name: "handoff_to_manager",
          input: { reason: "purchase", summary: "Uchino 50х100 белый" },
        },
      ]),
      reply([
        {
          type: "text",
          text: "Хорошо. Напишите, пожалуйста, телефон и город доставки — или заберёте в бутике?",
        },
      ]),
    );
    const { turn } = await decide("Беру белое");
    expect(turn.handoff).toBeNull();
    expect(lastMessage(1)).toContain("Заказ ещё не передан");
    expect(turn.reply).toContain("телефон");
    expect(turn.patch).toMatchObject({ contact_asked: true });
    expect(turn.tools).toContain("ask_contact");
  });

  it("заказ без телефона в Instagram — передача сразу, телефон бот просит в том же ответе (BOVI 11.10, Musi)", async () => {
    responses.push(
      reply([
        {
          type: "tool_use",
          id: "t1",
          name: "handoff_to_manager",
          input: { reason: "purchase", summary: "Москва, Uchino 50х100, оплата в рублях" },
        },
      ]),
      reply([
        {
          type: "text",
          text: "Способ оплаты пришлёт менеджер в этом чате. Напишите, пожалуйста, телефон и адрес доставки.",
        },
      ]),
    );
    const { turn } = await decide("Да, как можно оплатить в рублях?", {}, { channel: "instagram" });
    expect(turn.handoff?.reason).toBe("purchase");
    expect(turn.handoff?.kind).toBe("lead");
    expect(turn.tools).toContain("handoff_without_phone");
    expect(turn.tools).not.toContain("ask_contact");
    // Модель знает, что заказ уже передан, и просит телефон, не обещая способ оплаты.
    expect(lastMessage(1)).toContain("Заказ передан менеджеру");
    expect(lastMessage(1)).toContain("Способ оплаты не называйте");
    expect(turn.reply).toContain("телефон");
  });

  it("в Telegram заказ без телефона по-прежнему сначала спрашивает телефон", async () => {
    responses.push(
      reply([
        {
          type: "tool_use",
          id: "t1",
          name: "handoff_to_manager",
          input: { reason: "purchase", summary: "Uchino 50х100" },
        },
      ]),
      reply([{ type: "text", text: "Напишите, пожалуйста, телефон и город доставки." }]),
    );
    const { turn } = await decide("Беру", {}, { channel: "telegram" });
    expect(turn.handoff).toBeNull();
    expect(turn.tools).toContain("ask_contact");
  });

  it("подсказка: способ оплаты — только из базы знаний, иначе «пришлёт менеджер» (BOVI 11.10)", async () => {
    responses.push(reply([{ type: "text", text: "Здравствуйте. Что подсказать?" }]));
    await decide("Здравствуйте");
    const system = requests[0]!.system[0]!.text;
    expect(system).toContain("в этой подсказке способов оплаты нет");
    expect(system).toContain("Способ оплаты пришлёт менеджер в этом чате");
    expect(system).toContain("Передавайте сразу, не дожидаясь телефона");
  });

  it("телефон в сообщении — передача сразу, номер в контакты задачи", async () => {
    responses.push(
      reply([
        { type: "text", text: "Спасибо, передаю менеджеру — она оформит заказ." },
        {
          type: "tool_use",
          id: "t1",
          name: "handoff_to_manager",
          input: { reason: "purchase", summary: "Traumina Swing 50х70" },
        },
      ]),
    );
    const { turn } = await decide("Оформляем. Мой номер +7 700 253 88 88, Алматы");
    expect(turn.handoff?.reason).toBe("purchase");
    expect(turn.handoff?.customerContact).toBe("+7 700 253 88 88");
    expect(turn.patch.contact_asked).toBeUndefined();
  });

  it("ночью — пометка: менеджер ответит утром; днём её нет", async () => {
    responses.push(reply([{ type: "text", text: "Здравствуйте. Что подсказать?" }]));
    await decide("Здравствуйте", {}, { now: new Date("2026-09-25T18:30:00Z") });
    expect(lastMessage(0)).toContain("Менеджер ответит утром");
    responses.push(reply([{ type: "text", text: "Здравствуйте. Что подсказать?" }]));
    await decide("Здравствуйте");
    expect(lastMessage(1)).not.toContain("Менеджер ответит утром");
  });

  it("телефон в тексте: номер, а не размер или цена", () => {
    expect(phoneIn("Мой номер +7 700 253 88 88, Алматы")).toBe("+7 700 253 88 88");
    expect(phoneIn("87002538888 Алмата")).toBe("87002538888");
    expect(phoneIn("8 (916) 123-45-67")).toBe("8 (916) 123-45-67");
    expect(phoneIn("Беру 70х140 за 55 000")).toBeUndefined();
    expect(phoneIn("КПБ 200x220 и 240x220")).toBeUndefined();
  });

  it("ходы кончились на поиске — ещё запрос без инструментов, покупателю не уходит «Поищу иначе:»", async () => {
    const search = (id: string) =>
      reply([
        { type: "text", text: "Поищу иначе:" },
        { type: "tool_use", id, name: "search_products", input: { query: "семейный" } },
      ]);
    responses.push(search("s1"), search("s2"), search("s3"), search("s4"));
    responses.push(
      reply([{ type: "text", text: "Семейных комплектов сейчас нет. Показать полотенца Uchino?" }]),
    );
    const { turn } = await decide("Цену семейного комплекта?");
    expect(requests).toHaveLength(5);
    expect(requests[4]!.tool_choice).toEqual({ type: "none" });
    expect(turn.reply).toBe("Семейных комплектов сейчас нет. Показать полотенца Uchino?");
    expect(turn.tools).toContain("fix:final_without_tools");
    // Последний запрос просит текст: 09.10 22:34 модель после фото молчала.
    expect(JSON.stringify(requests[4]!.messages.at(-1))).toContain("Поиск окончен");
  });

  it("вызов поиска текстом — модель переписывает, покупателю разметка не уходит (BOVI 30.09)", async () => {
    const leak =
      '<invoke name="search_products">\n<parameter name="query">Uchino</parameter>\n</invoke>';
    responses.push(
      reply([{ type: "text", text: leak }]),
      reply([{ type: "text", text: "Uchino 50х100 — 9 000 ₸." }]),
    );
    const { turn } = await decide("Есть полотенца?");
    expect(requests).toHaveLength(2);
    expect(lastMessage(1)).toContain("Вызов инструмента написан текстом");
    expect(turn.reply).toBe("Uchino 50х100 - 9 000 ₸.");
    expect(turn.tools).toContain("fix:tool_markup");
  });

  it("последний ход без инструментов снова «зовёт» поиск текстом — менеджеру, без разметки", async () => {
    const search = (id: string) =>
      reply([{ type: "tool_use", id, name: "search_products", input: { query: "Kleen" } }]);
    responses.push(search("s1"), search("s2"), search("s3"), search("s4"));
    responses.push(
      reply([
        {
          type: "text",
          text: '<invoke name="search_products">\n<parameter name="query">Kleen Crystal</parameter>\n</invoke>',
        },
      ]),
    );
    const { d, turn } = await decide("[Клиент прислал фото или картинку]");
    expect(requests[4]!.tool_choice).toEqual({ type: "none" });
    expect(turn.reply).not.toMatch(/invoke|parameter|</);
    expect(d.handoff?.reason).toBe("no_answer");
    expect(turn.handoff).toBeTruthy();
    expect(turn.tools).toContain("fix:tool_markup_stripped");
  });

  it("бюджет в рублях — потолок поиска пересчитан по курсу, а не принят за тенге (BOVI 04.10)", async () => {
    const towels: ConsultantProduct[] = [
      { ...catalog[0]!, id: "A", name: "Uchino полотенце A", price_kzt: 9000 },
      { ...catalog[0]!, id: "B", name: "Uchino полотенце B", price_kzt: 30000 },
    ];
    responses.push(
      reply([
        {
          type: "tool_use",
          id: "b1",
          name: "search_products",
          input: { category: "Полотенца", max_price_rub: 7000 },
        },
      ]),
      reply([{ type: "text", text: "В бюджет входят оба полотенца Uchino: 9 000 ₸ и 30 000 ₸." }]),
    );
    await decide("Полотенца до 7 тыс рублей", {}, { catalog: towels });
    // 7 000 ₽ × 4,2 × 0,95 (будни) ≈ 27 930 ₸: B за 30 000 ₸ не входит, A входит.
    const result = JSON.stringify(requests[1]!.messages.at(-1));
    expect(result).toContain("Uchino полотенце A");
    expect(result).not.toContain("Uchino полотенце B");
  });

  it("семейный комплект — поиск отдаёт комплекты с двумя пододеяльниками", async () => {
    const family = {
      id: "F1",
      name: "BOVI КПБ BRISE (2 подод 155x200, 2 наволочки 50x75), цвет зеленый",
      category: "Постельное белье BOVI",
      size: "155x200",
      colors: ["зеленый"],
      price_kzt: 220000,
      stock: true,
    };
    responses.push(
      reply([
        {
          type: "tool_use",
          id: "s1",
          name: "search_products",
          input: { query: "семейный комплект" },
        },
      ]),
      reply([
        { type: "text", text: "Семейный BRISE с двумя пододеяльниками 155х200 — 220 000 ₸." },
      ]),
    );
    const { turn } = await decide(
      "Цену семейного комплекта?",
      {},
      { catalog: [...catalog, family] },
    );
    expect(lastMessage(1)).toContain("BRISE");
    expect(turn.tools).toContain("fix:family_sets");
  });

  it("«Понял,» в начале ответа снимается", async () => {
    responses.push(
      reply([{ type: "text", text: "Понял, подушка для сна. Какой размер: 40х60 или 50х70?" }]),
    );
    const { turn } = await decide("Для снв");
    expect(turn.reply).toBe("Подушка для сна. Какой размер: 40х60 или 50х70?");
  });

  it("одно фото на всю модель: второй размер — already_sent, а не «нет фото» и менеджер (BOVI 25.09)", async () => {
    const t2 = { ...catalog[0]!, id: "T2", size: "70x140" };
    responses.push(
      reply([
        { type: "tool_use", id: "p1", name: "send_product_photo", input: { product_id: "T1" } },
        { type: "tool_use", id: "p2", name: "send_product_photo", input: { product_id: "T2" } },
      ]),
      reply([{ type: "text", text: "Вот фото — оно для обоих размеров." }]),
    );
    const { turn } = await decide("Фото есть?", {}, { catalog: [...catalog, t2] });
    expect(turn.attachments).toHaveLength(1);
    expect(lastMessage(1)).toContain("already_sent");
    expect(turn.handoff).toBeNull();
    expect(turn.patch).toMatchObject({ media_sent: ["bot/t1.jpg"] });
  });

  it("фото уже было в диалоге — второй раз не шлём; просят видео — фото не подсовываем", async () => {
    responses.push(
      reply([
        { type: "tool_use", id: "p1", name: "send_product_photo", input: { product_id: "T1" } },
      ]),
      reply([{ type: "text", text: "Фото выше в переписке." }]),
    );
    // Путь из диалога, начатого в v1 (v2_media_sent), тоже считается.
    const again = await decide("Фото есть?", { v2_media_sent: ["bot/t1.jpg"] });
    expect(again.turn.attachments).toEqual([]);
    expect(lastMessage(1)).toContain("already_sent");

    requests = [];
    responses.push(
      reply([
        {
          type: "tool_use",
          id: "v1",
          name: "send_product_photo",
          input: { product_id: "T1", kind: "video" },
        },
      ]),
      reply([{ type: "text", text: "Видео пришлёт менеджер." }]),
    );
    const video = await decide("Видео нет?");
    expect(video.turn.attachments).toEqual([]);
    expect(lastMessage(1)).toContain('\\"found\\":false');
  });

  it("фото и передача в одном ходе — фото всё равно уходит покупателю", async () => {
    responses.push(
      reply([
        { type: "text", text: "Вот фото. Остальное пришлёт менеджер." },
        { type: "tool_use", id: "p1", name: "send_product_photo", input: { product_id: "T1" } },
        {
          type: "tool_use",
          id: "h1",
          name: "handoff_to_manager",
          input: { reason: "photo", summary: "Нужно видео" },
        },
      ]),
    );
    const { turn } = await decide("Фото и видео пришлите");
    expect(turn.handoff?.reason).toBe("photo");
    expect(turn.attachments).toHaveLength(1);
  });

  it("чистый черновик уходит без переписывания", async () => {
    responses.push(reply([{ type: "text", text: "Uchino 50х100 — 9 000 ₸. Какой цвет?" }]));
    await decide("Есть полотенца?");
    expect(requests).toHaveLength(1);
  });

  it("фото покупателя — модели картинкой рядом с текстом", async () => {
    responses.push(
      reply([{ type: "text", text: "Похоже на махровое полотенце. Uchino 50х100 — 9 000 ₸." }]),
    );
    const jpeg = { mediaType: "image/jpeg" as const, data: "/9j/4AAQ" };
    const { turn } = await decide("", {}, { images: [jpeg] });
    const last = requests[0]!.messages.at(-1) as { content: { type: string; text?: string }[] };
    expect(last.content[0]!.type).toBe("image");
    expect(last.content.at(-1)?.text).toContain("Покупатель прислал фото — оно ниже");
    expect(turn.tools).toContain("photo:1");
  });

  it("сторис без отметки — модель видит картинку публикации", async () => {
    responses.push(
      reply([{ type: "text", text: "На публикации полотенце. Uchino 50х100 — 9 000 ₸." }]),
    );
    const { turn } = await decide(
      "Сколько стоит?",
      {},
      {
        storyProductIds: [],
        storyMediaUrl: "https://cdn.example/story.jpg",
        fetchImage: async (url) =>
          url.startsWith("https://cdn.example/story")
            ? { mediaType: "image/jpeg", data: "x" }
            : null,
      },
    );
    const last = requests[0]!.messages.at(-1) as { content: { type: string; text?: string }[] };
    expect(last.content[0]!.type).toBe("image");
    expect(last.content.at(-1)?.text).toContain("Картинка публикации — ниже");
    expect(last.content.at(-1)?.text).not.toContain("Покупатель прислал фото");
    expect(turn.tools).toContain("story_image");
  });

  it("рилс без отметки не скачался — модель видит его подпись, а не «спросите, что понравилось»", async () => {
    // BOVI 25.09–09.10: восемь человек начали с «Цена?» на рилс и получили
    // «что из публикации?». Видео рилса не картинка, а подпись Zernio присылает.
    responses.push(reply([{ type: "text", text: "Полотенца Uchino 50х100 — 9 000 ₸." }]));
    await decide(
      "Цена?",
      {},
      {
        storyProductIds: [],
        storyMediaUrl: "https://www.instagram.com/reel/Dcaih_PMAZ2/",
        storyCaption: "Почему эти полотенца [Uchino] раскупают\nбыстрее всех?",
      },
    );
    const text = lastMessage(0);
    expect(text).toContain(
      "Подпись публикации: «Почему эти полотенца Uchino раскупают быстрее всех?»",
    );
    expect(text).toContain("найдите их поиском и назовите цены");
    expect(text).not.toContain("Спросите, что из неё понравилось");
  });

  it("рилс без отметки и без подписи — не «что из публикации?», а фото или название и хиты", async () => {
    // BOVI 25.09–09.10: на «Цена?» к сторис без отметки ИИ спрашивал «что из
    // публикации?», половина покупателей замолкала.
    responses.push(reply([{ type: "text", text: "Пришлите скрин или название." }]));
    await decide(
      "Цена?",
      {},
      {
        storyProductIds: [],
        storyMediaUrl: "https://www.instagram.com/reel/Dcaih_PMAZ2/",
        storyTags: [
          {
            id: "s1",
            story_id: "old",
            story_url: null,
            product_id: "T1",
            product_name: "Uchino полотенце банное",
            price: 9000,
            notes: null,
            created_at: "2026-10-01T00:00:00Z",
          },
        ],
      },
    );
    const text = lastMessage(0);
    expect(text).not.toContain("Спросите, что из неё понравилось");
    expect(text).toContain("не спрашивайте «что из публикации»");
    expect(text).toContain("попросите прислать фото (скрин) или название товара");
    expect(text).toMatch(/Uchino полотенце банное, 50x100 — 9\s000 ₸/);
  });

  it("комментарий под рилсом: тег по ссылке находится по permalink — модель получает товары с ценами", async () => {
    // BOVI 20–27.10: под рилсом DeeOZq0sWyy с отмеченным товаром консультант
    // каждый раз искал по прайсу и называл разные цены.
    responses.push(reply([{ type: "text", text: "Полотенце банное — 9 000 ₸." }]));
    await decide(
      "Цена?",
      {},
      {
        storyId: "17877618705565918",
        storyPermalink: "https://www.instagram.com/reel/DeeOZq0sWyy/",
        storyTags: [
          {
            id: "s1",
            story_id: "DeeOZq0sWyy",
            story_url: "https://www.instagram.com/reel/DeeOZq0sWyy/",
            product_id: "T1",
            product_name: "Uchino полотенце банное",
            price: 9000,
            notes: null,
            created_at: "2026-10-01T00:00:00Z",
          },
        ],
      },
    );
    const text = lastMessage(0);
    expect(text).toContain("Товары в ней");
    expect(text).toMatch(/Uchino полотенце банное, 50x100 — 9\s000 ₸/);
    expect(text).not.toContain("товары к ней не привязаны");
  });

  it("сторис без отметки, а отмеченных сторис нет — только просьба о фото или названии", async () => {
    responses.push(reply([{ type: "text", text: "Пришлите скрин или название." }]));
    await decide(
      "Цена?",
      {},
      { storyProductIds: [], storyMediaUrl: "https://www.instagram.com/reel/Dcaih_PMAZ2/" },
    );
    const text = lastMessage(0);
    expect(text).toContain("попросите прислать фото (скрин) или название товара.");
    expect(text).not.toContain("хиты магазина");
  });

  it("фото товара из фотобазы — уходит покупателю вместе с ответом", async () => {
    responses.push(
      reply([
        { type: "tool_use", id: "t1", name: "send_product_photo", input: { product_id: "T1" } },
      ]),
      reply([{ type: "text", text: "Вот фото." }]),
    );
    const { turn } = await decide("Можно фото?");
    expect(turn.attachments).toEqual([
      { url: "https://test.app/api/img/bot/bot/t1.jpg", kind: "image" },
    ]);
    expect(lastMessage(1)).toContain('\\"found\\":true');
    expect(turn.reply).toBe("Вот фото.");
  });

  it("фото нет — модель узнаёт found: false и может позвать менеджера", async () => {
    responses.push(
      reply([
        {
          type: "tool_use",
          id: "t1",
          name: "send_product_photo",
          input: { product_id: "нет-такой" },
        },
      ]),
      reply([{ type: "text", text: "Сейчас подключится менеджер." }]),
    );
    const { turn } = await decide("Можно фото?");
    expect(lastMessage(1)).toContain('\\"found\\":false');
    expect(turn.attachments).toEqual([]);
  });

  const geminiQuota = () =>
    Anthropic.APIError.generate(
      429,
      { error: { message: "Gemini: quota exceeded" } },
      undefined,
      new Headers(),
    );

  it("при исчерпании квоты уточняет, фото какого ещё товара показать", async () => {
    responses.push(geminiQuota());
    const { turn } = await decide("А фото чего ещё можете показать?");
    expect(turn.reply).toBe(
      "Фото какого ещё товара вам показать? Напишите название или категорию.",
    );
    expect(turn.handoff).toBeNull();
    expect(turn.error).toContain("HTTP 429");
    expect(turn.attachments).toEqual([]);
    expect(requests).toHaveLength(1);
  });

  it("при исчерпании квоты сохраняет фото, выбранное инструментом", async () => {
    responses.push(
      reply([
        { type: "tool_use", id: "p1", name: "send_product_photo", input: { product_id: "T1" } },
      ]),
      geminiQuota(),
    );
    const { turn } = await decide("Фото есть?");
    expect(turn.handoff).toBeNull();
    expect(turn.attachments).toHaveLength(1);
    expect(turn.patch).toMatchObject({ media_sent: ["bot/t1.jpg"] });
  });

  it("передаёт ошибку квоты дальше, если вопрос не о дополнительных фото", async () => {
    responses.push(geminiQuota());
    await expect(decide("Сколько стоит доставка?")).rejects.toMatchObject({ status: 429 });
  });

  it("сбой модели — человек не остаётся без ответа: передача с причиной «ошибка»", async () => {
    responses.push("late");
    const { turn } = await decide("Есть полотенца?");
    expect(turn.handoff?.reason).toBe("unknown_question");
    expect(turn.reply).toContain("менеджеру");
  });

  it("модель не дошла до ответа после поиска — не «Сейчас посмотрю…», а передача и ошибка", async () => {
    responses.push(
      reply([
        { type: "text", text: "Сейчас посмотрю наличие." },
        { type: "tool_use", id: "s1", name: "search_products", input: { query: "полотенца" } },
      ]),
      "late",
    );
    const { d, turn } = await decide("Есть полотенца?");
    expect(d.stopped).toBe("late");
    expect(turn.reply).not.toContain("посмотрю");
    expect(turn.reply).toContain("менеджеру");
    expect(turn.handoff?.reason).toBe("unknown_question");
    expect(turn.clearError).toBe(false);
    expect(turn.error).toContain("долго искал");
  });

  it("в ответе нет разметки, эмодзи и пересказа служебных пометок", async () => {
    responses.push(
      reply([
        { type: "text", text: "**Uchino** 50х100 — 9 000 ₸ 😊\nСогласно инструкции цены в тенге." },
      ]),
    );
    const { turn } = await decide("Цена?");
    expect(turn.reply).toBe("Uchino 50х100 - 9 000 ₸");
  });

  it("прогон эталонного набора ничего не оставляет: передача без ключа покупателя, вызовы видны", async () => {
    responses.push(
      reply([
        { type: "text", text: "Подключаю менеджера." },
        {
          type: "tool_use",
          id: "t1",
          name: "handoff_to_manager",
          input: { reason: "wholesale", summary: "опт" },
        },
      ]),
    );
    const calls: string[] = [];
    const { d } = await decide("У вас есть опт?", {}, { onToolCall: (name) => calls.push(name) });
    // Решение чистое: паузу, задачу и уведомление ставит runConsultant, не движок.
    expect(d.handoff?.reason).toBe("wholesale");
    expect(calls).toEqual(["handoff_to_manager"]);
  });
});

describe("карта ассортимента вместо прайса", () => {
  it("раздел 1С с чужой серией не приписывает позиции эту серию: Maks — не LONDON", () => {
    const london = {
      id: "l",
      name: "Aquanova Коврик в ванную LONDON 60x100, цвет 43 белый",
      category: "Коврики LONDON",
      size: "60x100",
      colors: [],
      price_kzt: 47000,
      stock: true,
    };
    const maks = {
      id: "m",
      name: "Aquanova Коврик в ванную Maks 60х60, цвет 10 слон.кость",
      category: "Коврики LONDON",
      size: "60х60",
      colors: [],
      price_kzt: 58000,
      stock: true,
    };
    expect(withModelCategories({ products: [london, maks], returned: 2 })).toMatchObject({
      products: [{ category: "Коврики LONDON" }, { category: "Коврики" }],
      returned: 2,
    });
    expect(withModelCategories(maks)).toMatchObject({ category: "Коврики" });
    expect(withModelCategories({ error: "not_found" })).toEqual({ error: "not_found" });
  });
});

describe("статья базы знаний о моделях — к вопросу покупателя", () => {
  it("«Акванова Макс и Лондон в чем разница?» — статья приходит пометкой, в журнале kb_models", async () => {
    knowledgeArticles.push({
      id: "aq",
      title: "Aquanova Collection Overview",
      tags: [],
      content: "London: 100% египетский хлопок (1200 г/м²). Силиконовые точки против скольжения.",
      updatedAt: "",
    });
    responses.push(
      reply([
        { type: "text", text: "London — египетский хлопок, 1200 г/м². О Maks в базе данных нет." },
      ]),
    );
    // Марки и модели — редкие слова прайса: в каталоге из трёх строк редких нет.
    const filler = Array.from({ length: 8 }, (_, i) => ({
      ...catalog[0]!,
      id: `f${i}`,
      name: `Простыня хлопковая ${i}`,
    }));
    const catalogWithMats = [
      ...catalog,
      ...filler,
      {
        id: "l",
        name: "Aquanova Коврик в ванную LONDON 60x100, цвет 43 белый",
        category: "Коврики LONDON",
        size: "60x100",
        colors: [],
        price_kzt: 47000,
        stock: true,
      },
      {
        id: "m",
        name: "Aquanova Коврик в ванную Maks 60х60, цвет 10 слон.кость",
        category: "Коврики LONDON",
        size: "60х60",
        colors: [],
        price_kzt: 58000,
        stock: true,
      },
    ];
    const { turn } = await decide(
      "Акванова Макс и Лондон в чем разница?",
      {},
      { catalog: catalogWithMats },
    );
    expect(lastMessage(0)).toContain("египетский хлопок");
    expect(turn.tools).toContain("kb_models");
  });
});

describe("рубли в ответе модели", () => {
  it("находит суммы в рублях, но не слово «рубли» и не «рубашки»", () => {
    expect(writesRubles("Air Waffle - 8 960 ₽")).toBe(true);
    expect(writesRubles("8960 руб.")).toBe(true);
    expect(writesRubles("9 000 рублей")).toBe(true);
    expect(writesRubles("Показать цены в рублях?")).toBe(false);
    expect(writesRubles("2 рубашки к пижаме")).toBe(false);
    expect(writesRubles("40 000 ₸")).toBe(false);
  });
});

describe("живой диалог BOVI 27.09: клиентка из Москвы, наматрасник", () => {
  it("«доставка в Москву» — страна и город в профиль, цены дальше в рублях", async () => {
    responses.push(
      reply([{ type: "text", text: "Доставка в Россию - через СДЭК, по тарифам СДЭК." }]),
    );
    const first = await decide("Подскажите стоимость доставки в Москву? И сроки.");
    expect(first.turn.patch.profile).toMatchObject({ country: "Россия", city: "Москва" });
    expect(first.turn.patch.rub).toBe(true);
    responses.push(reply([{ type: "text", text: "Uchino 50х100 — 9 000 ₸." }]));
    const second = await decide("Полотенца сколько стоят?", {
      profile: first.turn.patch.profile,
      rub: first.turn.patch.rub,
    });
    expect(second.turn.reply).toBe(
      `Uchino 50х100 - ${priceRub(9000, 4.2).toLocaleString("ru-RU")} ₽.`,
    );
    expect(lastMessage(1)).toContain("город: Москва");
  });

  it("тенге «по умолчанию» не запоминается: страна, названная позже, включает рубли", async () => {
    responses.push(reply([{ type: "text", text: "Есть Uchino 50х100. Какой цвет?" }]));
    const first = await decide("Полотенца есть?");
    expect(first.turn.patch.rub).toBeUndefined();
    responses.push(reply([{ type: "text", text: "Uchino 50х100 — 9 000 ₸." }]));
    const second = await decide("Белое сколько?", { profile: { country: "Россия" } });
    expect(second.turn.reply).toContain("₽");
  });

  it("черновик с выдуманным свойством: модель переписывает, покупатель видит новый", async () => {
    responses.push(
      reply([{ type: "text", text: "Uchino 50х100 быстро сохнет, непромокаемое, 9 000 ₸." }]),
      reply([
        {
          type: "text",
          text: "Uchino 50х100 - 9 000 ₸. Про непромокаемость в описании не указано.",
        },
      ]),
    );
    const { turn } = await decide("Полотенце непромокаемое есть?");
    expect(turn.tools).toContain("fix:draft:property");
    expect(lastMessage(1)).toContain("непромокаемое");
    expect(turn.reply).toContain("в описании не указано");
  });
});

describe("надёжность ответа по прайсу (BOVI 07.10)", () => {
  it("цена не по прайсу и после переписывания — ответ не уходит, вопрос менеджеру", async () => {
    responses.push(
      reply([{ type: "text", text: "Uchino полотенце банное 50х100 - 5 000 ₸." }]),
      reply([{ type: "text", text: "Uchino полотенце банное 50х100 - 5 000 ₸." }]),
    );
    const { d, turn } = await decide("Сколько стоит Uchino?");
    expect(d.priceBlocked).toBe(true);
    expect(d.tools.some((t) => t.startsWith("fix:draft_again:") && t.includes("price"))).toBe(true);
    expect(turn.reply).toBe("Спасибо. Я передам ваш вопрос менеджеру, он скоро с вами свяжется.");
    expect(turn.reply).not.toContain("5 000");
    expect(turn.historyReply).toBeUndefined();
    expect(turn.handoff).toMatchObject({ kind: "handoff", reason: "unknown_question" });
    expect(turn.handoff!.summary).toContain("не из каталога");
    expect(turn.handoff!.summary).toContain("Сколько стоит Uchino?");
    expect(turn.clearError).toBe(false);
    expect(turn.error).toContain("цена не по прайсу");
  });

  it("цена не по прайсу и после переписывания — модель отвечает без неё, ответ уходит (BOVI 25.10)", async () => {
    responses.push(
      reply([{ type: "text", text: "Uchino полотенце банное 50х100 - 5 000 ₸." }]),
      reply([{ type: "text", text: "Uchino полотенце банное 50х100 - 5 000 ₸." }]),
      reply([
        { type: "text", text: "Uchino полотенце банное 50х100 - 9 000 ₸. Какой цвет нужен?" },
      ]),
    );
    const { d, turn } = await decide("50х100");
    expect(d.tools).toContain("fix:price_last_try");
    expect(lastMessage(2)).toContain("Суммы не совпадают с выдачей поиска");
    expect(d.priceBlocked).toBe(false);
    expect(turn.handoff).toBeNull();
    expect(turn.reply).toBe("Uchino полотенце банное 50х100 - 9 000 ₸. Какой цвет нужен?");
  });

  it("после переписывания осталась только не ценовая мелочь — ответ уходит, как раньше", async () => {
    responses.push(
      reply([{ type: "text", text: "Uchino 50х100 - 5 000 ₸. Какой цвет? И размер?" }]),
      reply([{ type: "text", text: "Uchino 50х100 - 9 000 ₸. Какой цвет? И размер?" }]),
    );
    const { d, turn } = await decide("Uchino есть?");
    expect(d.priceBlocked).toBe(false);
    expect(turn.handoff).toBeNull();
    expect(turn.reply).toContain("9 000 ₸");
  });

  it("передача на казахском: готовая фраза — на языке покупателя, сводка — на языке продавца", async () => {
    responses.push(
      reply([{ type: "text", text: "Uchino 50х100 - 5 000 ₸." }]),
      reply([{ type: "text", text: "Uchino 50х100 - 5 000 ₸." }]),
    );
    const { d } = await decide("Uchino бағасы қанша?");
    const turn = toTurn(d, "Uchino бағасы қанша?", { locale: "kk", sellerLocale: "en" });
    expect(turn.reply).toBe(
      "Рахмет. Сұрағыңызды менеджерге жіберемін, ол жақын арада сізбен байланысады.",
    );
    expect(turn.handoff!.summary).toContain("not from the catalog");
  });

  it("рубли без курса — честная пометка вместо обещания замены, цены в тенге", async () => {
    responses.push(reply([{ type: "text", text: "Uchino 50х100 - 9 000 ₸." }]));
    const { d, turn } = await decide("Сколько в рублях?", {}, { rate: null });
    expect(d.rateMissing).toBe(true);
    expect(lastMessage(0)).toContain("курса рубля сейчас нет");
    expect(lastMessage(0)).not.toContain("заменятся на рубли автоматически");
    expect(turn.reply).toBe("Uchino 50х100 - 9 000 ₸.");
  });

  it("рубли с курсом — прежняя пометка, курс не «пропал»", async () => {
    responses.push(reply([{ type: "text", text: "Uchino 50х100 - 9 000 ₸." }]));
    const { d } = await decide("Сколько в рублях?");
    expect(d.rateMissing).toBe(false);
    expect(lastMessage(0)).toContain("заменятся на рубли автоматически");
  });

  it("курс старше суток (источник молчит) — рубли по нему и пометка «ориентировочные»", async () => {
    // BOVI 09.10: курс протух через 72 ч, и бот молча перестал называть рубли.
    responses.push(reply([{ type: "text", text: "Uchino 50х100 - 9 000 ₸." }]));
    const old = { rate: 4.2, updatedAt: new Date(DAY.getTime() - 80 * 3600_000).toISOString() };
    const { d, turn } = await decide("Сколько в рублях?", {}, { rate: old });
    expect(d.rateMissing).toBe(false);
    expect(d.rateApprox).toBe(true);
    expect(lastMessage(0)).toContain("заменятся на рубли автоматически");
    // Множитель выходных берётся по настоящей дате, поэтому ожидание — тем же расчётом.
    const rub = priceRub(9000, 4.2).toLocaleString("ru-RU");
    expect(turn.reply).toBe(`Uchino 50х100 - ${rub} ₽.\n\nЦены в рублях ориентировочные.`);
    expect(turn.historyReply).toBe("Uchino 50х100 - 9 000 ₸.");
    const kk = toTurn(d, "Сколько в рублях?", { locale: "kk" });
    expect(kk.reply).toContain("Рубльдегі бағалар шамамен берілген.");
  });

  it("курс моложе суток — рубли без пометки", async () => {
    responses.push(reply([{ type: "text", text: "Uchino 50х100 - 9 000 ₸." }]));
    const recent = { rate: 4.2, updatedAt: new Date(DAY.getTime() - 20 * 3600_000).toISOString() };
    const { d, turn } = await decide("Сколько в рублях?", {}, { rate: recent });
    expect(d.rateApprox).toBeUndefined();
    expect(turn.reply).toBe(`Uchino 50х100 - ${priceRub(9000, 4.2).toLocaleString("ru-RU")} ₽.`);
  });

  it("старый курс, но в ответе нет рублей — пометка не нужна", async () => {
    responses.push(reply([{ type: "text", text: "Какой размер нужен?" }]));
    const old = { rate: 4.2, updatedAt: new Date(DAY.getTime() - 80 * 3600_000).toISOString() };
    const { turn } = await decide("Сколько в рублях?", {}, { rate: old });
    expect(turn.reply).toBe("Какой размер нужен?");
  });

  it("рублей не просили — курс не нужен, продавца не тревожим", async () => {
    responses.push(reply([{ type: "text", text: "Uchino 50х100 - 9 000 ₸." }]));
    const { d } = await decide("Есть полотенца?", {}, { rate: null });
    expect(d.rateMissing).toBe(false);
  });

  it("модель не ответила — фраза передачи на языке покупателя (uz)", () => {
    const turn = toTurn(
      {
        reply: "",
        historyText: "",
        handoff: null,
        tools: [],
        attachments: [],
        statePatch: {},
        stopped: "late",
        rateMissing: false,
        priceBlocked: false,
      },
      "salom",
      { locale: "uz" },
    );
    expect(turn.reply).toBe(
      "Rahmat. Savolingizni menejerga yuboraman, u tez orada siz bilan bog‘lanadi.",
    );
  });
});

describe("BOVI 18.12: реакция на сторис без шаблона «популярного»", () => {
  const hitTag = {
    id: "s1",
    story_id: "old",
    story_url: null,
    product_id: "T1",
    product_name: "Uchino полотенце банное",
    price: 9000,
    notes: null,
    created_at: "2026-10-01T00:00:00Z",
  };

  it("эмодзи к сторис без отметки — короткая фраза, без хитов и цен", async () => {
    responses.push(reply([{ type: "text", text: "Здравствуйте. Что понравилось?" }]));
    const { d } = await decide(
      "🔥😍",
      {},
      { storyProductIds: [], storyMediaUrl: "https://cdn.test/story.jpg", storyTags: [hitTag] },
    );
    const text = lastMessage(0);
    expect(text).toContain("отреагировал на публикацию");
    expect(text).not.toMatch(/Uchino полотенце банное, 50x100/);
    expect(d.statePatch.story_hits_at).toBeUndefined();
  });

  it("хиты одному покупателю — раз в неделю: второй раз только просьба о скрине", async () => {
    responses.push(reply([{ type: "text", text: "Пришлите скрин или название." }]));
    const first = await decide(
      "Цена?",
      {},
      { storyProductIds: [], storyMediaUrl: "https://cdn.test/story.jpg", storyTags: [hitTag] },
    );
    expect(lastMessage(0)).toMatch(/Uchino полотенце банное, 50x100 — 9\s000 ₸/);
    expect(first.d.statePatch.story_hits_at).toBe(DAY.toISOString());

    requests.length = 0;
    responses.push(reply([{ type: "text", text: "Пришлите скрин или название." }]));
    const twoDaysLater = new Date(DAY.getTime() + 2 * 24 * 60 * 60 * 1000);
    const second = await decide(
      "А это сколько?",
      { story_hits_at: DAY.toISOString() },
      {
        now: twoDaysLater,
        storyProductIds: [],
        storyMediaUrl: "https://cdn.test/story2.jpg",
        storyTags: [hitTag],
      },
    );
    expect(lastMessage(0)).not.toMatch(/Uchino полотенце банное, 50x100/);
    expect(lastMessage(0)).toContain("попросите прислать фото (скрин) или название товара.");
    expect(second.d.statePatch.story_hits_at).toBeUndefined();
  });
});

describe("BOVI 18.12: черновик переписывается под покупателя", () => {
  it("«Можно заказать?» — вопрос вместо передачи не уходит, менеджер получает заказ", async () => {
    responses.push(
      reply([{ type: "text", text: "Какой размер берём?" }]),
      reply([
        { type: "text", text: "Передала менеджеру, она напишет здесь. Ваш телефон и город?" },
        {
          type: "tool_use",
          id: "h1",
          name: "handoff_to_manager",
          input: { reason: "purchase", summary: "Uchino полотенце банное 50x100" },
        },
      ]),
    );
    const { d } = await decide(
      "Можно заказать?",
      { recent: [{ role: "assistant", text: "Uchino полотенце банное 50x100 — 9 000 ₸." }] },
      { channel: "instagram" },
    );
    expect(JSON.stringify(requests[1]!.messages.at(-1))).toContain("handoff_to_manager (purchase)");
    expect(d.handoff?.reason).toBe("purchase");
    expect(d.tools).toContain("fix:draft:purchase");
  });

  it("вложение не открылось и догадки нет — передача менеджеру, а не «пришлите скрин»", async () => {
    responses.push(
      reply([{ type: "text", text: "Пришлите, пожалуйста, скрин или название товара." }]),
      reply([
        { type: "text", text: "Публикация не открылась, менеджер посмотрит и ответит здесь." },
        {
          type: "tool_use",
          id: "h1",
          name: "handoff_to_manager",
          input: { reason: "photo", summary: "Прислала вложение, оно не открылось" },
        },
      ]),
    );
    const { d } = await decide("[вложение без ссылки]");
    expect(lastMessage(0)).toContain("не просите прислать заново");
    expect(d.handoff?.reason).toBe("photo");
    expect(d.reply).not.toMatch(/пришлите/i);
  });
});

describe("просьба позвать консультанта — без модели (этап 1 переделки)", () => {
  const ask = (state: PricelistState, o: Opts = {}) =>
    decidePricelistReply(dataOf(o), {
      text: "Консультант",
      state,
      now: o.now ?? DAY,
      fetchImage: async () => null,
      call: async () => {
        throw new Error("модель не должна вызываться");
      },
    });

  it("первый раз — передача human; с галочкой виртуального консультанта — фраза по часам", async () => {
    const d = await ask({}, { virtualIntro: { open: 10, close: 21 } });
    expect(d.handoff).toMatchObject({ reason: "human" });
    expect(d.statePatch.stage).toBe("with_manager");
    const t = toTurn(d, "Консультант", { locale: "kk" });
    expect(t.handoff).toMatchObject({ reason: "human_requested" });
    expect(t.reply).toBeTruthy();
  });

  it("вне рабочего времени — с часами, в рабочее — «скоро ответят»", async () => {
    const night = new Date("2026-09-25T18:00:00Z"); // 23:00 по Алматы
    const off = toTurn(await ask({}, { virtualIntro: { open: 10, close: 21 }, now: night }), "", {
      locale: "ru",
    });
    expect(off.reply).toContain("в рабочее время, с 10:00 до 21:00");
    const on = toTurn(await ask({}, { virtualIntro: { open: 10, close: 21 } }), "", {
      locale: "ru",
    });
    expect(on.reply).toContain("скоро ответят");
  });

  it("второй раз в том же разговоре — без новой передачи, фраза «уже передан»", async () => {
    const d = await ask({
      stage: "with_manager",
      handoff_at: new Date(DAY.getTime() - 600_000).toISOString(),
      recent: [{ role: "assistant", text: "Передала." }],
      last_reply_at: new Date(DAY.getTime() - 600_000).toISOString(),
    });
    expect(d.handoff).toBeNull();
    const t = toTurn(d, "Консультант", { locale: "ru" });
    expect(t.handoff).toBeNull();
    expect(t.reply).toContain("уже передан");
  });

  it("через сутки — снова передача: это новый разговор", async () => {
    const d = await ask({
      stage: "with_manager",
      last_reply_at: new Date(DAY.getTime() - 3 * 86_400_000).toISOString(),
    });
    expect(d.handoff).toMatchObject({ reason: "human" });
  });
});

describe("малая модель зависла — основной ответ не ждёт её (найдено проверкой 19.12)", () => {
  it("спорный ход: через 3 с идём по словарям и отвечаем основной моделью", async () => {
    const seen: string[] = [];
    const d = await decidePricelistReply(dataOf({}), {
      text: "Дорого конечно, но наверное возьму",
      state: {},
      now: DAY,
      fetchImage: async () => null,
      call: async (req) => {
        seen.push(req.model ?? "main");
        if (req.model) return new Promise(() => {}); // малая модель не отвечает
        return {
          content: [{ type: "text", text: "Понимаю." }],
          stop_reason: "end_turn",
        } as unknown as Anthropic.Message;
      },
    });
    expect(seen[0]).toBe("claude-haiku-5-5");
    expect(seen).toContain("main");
    expect(d.tools).toContain("classify:none");
  }, 10_000);
});

describe("найдено строгой проверкой 19.12", () => {
  const noModel = async () => {
    throw new Error("модель не должна вызываться");
  };
  const ask = (text: string, state: PricelistState, o: Opts = {}) =>
    decidePricelistReply(dataOf(o), {
      text,
      state,
      now: o.now ?? DAY,
      fetchImage: async () => null,
      call: noModel,
    });

  it("снова зовёт человека через час после передачи — новая передача, а не «уже передан»", async () => {
    const hourAgo = new Date(DAY.getTime() - 3600_000).toISOString();
    const d = await ask("позовите менеджера", {
      stage: "with_manager",
      handoff_at: hourAgo,
      last_reply_at: new Date(DAY.getTime() - 60_000).toISOString(),
    });
    expect(d.handoff).toMatchObject({ reason: "human" });
  });

  it("ночью без виртуального консультанта — не обещаем «скоро свяжется»", async () => {
    const night = new Date("2026-09-25T18:30:00Z"); // 23:30 по Алматы, магазин 10–21
    const t = toTurn(
      await decidePricelistReply(
        { ...dataOf({ now: night }), hoursSet: true },
        {
          text: "позовите менеджера",
          state: {},
          now: night,
          fetchImage: async () => null,
          call: noModel,
        },
      ),
      "",
      { locale: "ru" },
    );
    expect(t.reply).not.toContain("скоро");
    expect(t.reply).toContain("с 10:00 до 21:00");
  });

  it("часы не заданы продавцом — ночью без часов, нейтральная фраза", async () => {
    const night = new Date("2026-09-25T18:30:00Z");
    const t = toTurn(await ask("позовите менеджера", {}, { now: night }), "", { locale: "ru" });
    expect(t.reply).not.toContain("10:00");
  });

  it("«я из России» без города убирает город Казахстана из профиля", async () => {
    const d = await decidePricelistReply(dataOf({}), {
      text: "я из России",
      state: { profile: { city: "Алматы" } },
      now: DAY,
      fetchImage: async () => null,
      call: async () =>
        ({
          content: [{ type: "text", text: "Хорошо." }],
          stop_reason: "end_turn",
        }) as unknown as Anthropic.Message,
    });
    expect(d.statePatch.profile).toMatchObject({ country: "Россия" });
    expect(d.statePatch.profile?.city).toBeUndefined();
  });

  it("город Казахстана в вопросе не запирает страну: потом российский город включает рубли", async () => {
    const first = await decidePricelistReply(dataOf({}), {
      text: "Вы в Алматы находитесь?",
      state: {},
      now: DAY,
      fetchImage: async () => null,
      call: async () =>
        ({
          content: [{ type: "text", text: "Да, бутик в Алматы." }],
          stop_reason: "end_turn",
        }) as unknown as Anthropic.Message,
    });
    expect(first.statePatch.profile?.country).toBeUndefined();
    const sent: string[] = [];
    await decidePricelistReply(dataOf({}), {
      text: "Я из Новосибирска, сколько стоит полотенце?",
      state: { profile: first.statePatch.profile },
      now: DAY,
      fetchImage: async () => null,
      call: async (req) => {
        sent.push(JSON.stringify(req.messages));
        return {
          content: [{ type: "text", text: "Есть." }],
          stop_reason: "end_turn",
        } as unknown as Anthropic.Message;
      },
    });
    expect(sent[0]).toContain("Россия");
  });
});
