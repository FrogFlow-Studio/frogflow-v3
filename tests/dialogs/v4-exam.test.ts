import type { PGlite } from "@electric-sql/pglite";
import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveProduct } from "@/v4/core/platform";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { laneOf } from "@/core/tenant/directory";
import { runShopHook, type ShopEvent } from "@/v4/channels/shop-hook";
import type { CheckoutShop } from "@/v4/channels/checkout-card";
import type { ShopTap } from "@/v4/channels/shop-turn";
import { orderActOf, type CardChannel } from "@/v4/channels/card";
import { setTracking } from "@/v4/core/tracking";
import { runNotifications } from "@/v4/jobs/notify";
import { recordPayment } from "@/v4/core/money/money";
import { caseAction } from "@/v4/screens/actions";
import { SCENARIOS } from "./scenarios";

/**
 * Экзамен (план недели, ср 02.12): золотые диалоги v3 против хода v4 без модели.
 * Где v3 продавал, выдавал или передавал продавцу, v4 обязан сделать то же.
 *
 * Тексты v3 и v4 разные, поэтому сценарий v3 не прогоняется дословно: каждый
 * отнесён к проверке намерения («одна карточка», «продавцу дело», «заказ один»)
 * на настоящем пути v4 — runShopHook, база PGlite под ролью арендатора, подставной
 * отправитель. Итог — таблица reports/v4-audit/v4-exam-v3-dialogs-2026-12-02.md
 * (пересобирается: V4_EXAM_OUT=путь npx vitest run tests/dialogs/v4-exam.test.ts).
 *
 * Прогон падает, если хотя бы одна применимая строка «не сдал». PASSED_FLOOR
 * остаётся защитой от отката и больше не единственное условие зелёного прогона.
 * «Сдал» — подставной отправитель получил текст и кнопки (или честную тишину).
 * Заказ в базе без этого сообщения строку не закрывает.
 */

const BOT = "e0e0e0e0-0000-4000-8000-000000000042";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: BOT });
let palitra = "";
let notebook = "";

const shopOne: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [{ id: "transfer", label: { ru: "Kaspi", kk: "Kaspi", en: "Kaspi", uz: "Kaspi" } }],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};
const shopTwo: CheckoutShop = {
  ...shopOne,
  countries: [
    ...shopOne.countries,
    { id: "RU", label: { ru: "Россия", kk: "Ресей", en: "Russia", uz: "Rossiya" } },
  ],
};

/** Оплата картой через шлюз (Robokassa): ссылка, а не реквизиты. */
const shopCard: CheckoutShop = {
  ...shopOne,
  payMethods: [
    { id: "robokassa", label: { ru: "Картой", kk: "Картамен", en: "Card", uz: "Karta" } },
  ],
};

type Sent = { chatId: string; text: string; buttons: string[]; edit?: string };

/** Комната v4: один покупатель, настоящий ход магазина, подставной отправитель. */
function room(
  channel: CardChannel,
  chatId: string,
  shop: CheckoutShop = shopOne,
  ids: "keep" | "none" = "keep",
) {
  const sent: Sent[] = [];
  let n = 0;
  let seq = 0;
  const event = (tap: ShopTap, eventId?: string): ShopEvent => ({
    eventId: eventId ?? `${chatId}:${++n}`,
    channel,
    chatId,
    tap,
  });
  const say = async (tap: ShopTap, eventId?: string) => {
    const before = sent.length;
    await runShopHook(db(), {
      botId: BOT,
      event: event(tap, eventId),
      shop,
      appUrl: "https://app.test",
      payLink: async () => "https://pay.test/link",
      send: async (m) => {
        const id = ids === "none" ? null : (m.editMessageId ?? `m${++seq}`);
        sent.push({
          chatId,
          text: m.text,
          // Кнопки заказа несут id (12.8): сравниваем по действию.
          buttons: m.buttons.map((b) => b.url || (orderActOf(b.data)?.act ?? b.data) || ""),
          ...(m.editMessageId ? { edit: m.editMessageId } : {}),
        });
        return { outcome: "sent", messageId: id };
      },
    });
    return sent.slice(before);
  };
  return { sent, say, event, chatId };
}

async function count(sql: string): Promise<number> {
  const r = await pg.query<{ n: number }>(sql, [BOT]);
  return Number(r.rows[0]?.n ?? 0);
}
const cases = (kind?: string) =>
  count(
    `select count(*)::int n from v4.cases where bot_id = $1${kind ? ` and kind = '${kind}'` : ""}`,
  );
const orders = () => count("select count(*)::int n from v4.orders where bot_id = $1");

/** Купить «Палитру» до карточки оплаты; номер заказа в памяти покупателя. */
async function buy(r: ReturnType<typeof room>, lang?: "ru" | "kk" | "uz") {
  await r.say({ kind: "start" });
  await r.say({ kind: "button", data: `v4buy:${palitra}` });
  const offer = r.sent.at(-1)!.buttons.find((b) => b.startsWith("offer:"));
  if (offer) await r.say({ kind: "button", data: offer });
  for (let i = 0; i < 4; i++) {
    const last = r.sent.at(-1)!;
    const next =
      (lang && last.buttons.find((b) => b === `lang:${lang}`)) ||
      last.buttons.find((b) => /^(lang|country|pay):/.test(b));
    if (!next) break;
    await r.say({ kind: "button", data: next });
  }
  return r.sent.at(-1)!;
}

let chat = 5000;
const nextChat = () => String(++chat);

type Probe = { title: string; run: () => Promise<boolean>; note: string };

/**
 * Трек-номер на настоящем пути: продавец вводит номер (setTracking, как экран
 * заказа и помощник), очередь уведомлений v4 (runNotifications) шлёт покупателю
 * на язык из его адреса (buyer_address). Номер вводится дважды — второй молчит.
 */
async function trackRun(
  channel: CardChannel,
  lang: "ru" | "kk" | "uz",
  text: string,
): Promise<string[]> {
  const r = room(channel, nextChat());
  await buy(r, lang);
  const order = await pg.query<{ id: string }>(
    "select id from v4.orders where bot_id = $1 order by created_at desc, id desc limit 1",
    [BOT],
  );
  const orderId = order.rows[0]!.id;
  for (let i = 0; i < 2; i++) {
    const t = await setTracking(db(), { botId: BOT, orderId, text, by: "seller" });
    if (!t.ok) return [];
  }
  const before = r.sent.length;
  const svc = pgliteV4(pg);
  await runNotifications(
    {
      db: svc,
      panelUrl: () => "https://app.test/admin/v4-today",
      botIds: [BOT],
      resolve: async (n) => {
        if (n.audience !== "buyer" || typeof n.params.buyer_id !== "string") return null;
        const addr = (
          await svc.call("buyer_address", { p_bot_id: BOT, p_buyer_id: n.params.buyer_id })
        )[0]?.buyer_address as { external_id?: string; language?: string } | null;
        if (!addr || String(addr.external_id) !== r.event({ kind: "start" }).chatId) return null;
        const l = addr.language === "kk" || addr.language === "uz" ? addr.language : "ru";
        return {
          lang: l,
          send: async (body) => {
            r.sent.push({ chatId: String(addr.external_id), text: body, buttons: [] });
            return "sent";
          },
        };
      },
    },
    "now",
  );
  return r.sent.slice(before).map((m) => m.text);
}

/** Оплатить последний заказ магазина по книге (как подтверждённый платёж). */
async function payLast(): Promise<boolean> {
  const o = await pg.query<{ id: string; total: string; currency: string }>(
    "select id, total_minor::text total, currency from v4.orders where bot_id = $1 order by created_at desc, id desc limit 1",
    [BOT],
  );
  const row = o.rows[0];
  if (!row) return false;
  const paid = await recordPayment(pgliteV4(pg), {
    botId: BOT,
    orderId: row.id,
    amountMinor: Number(row.total),
    currency: row.currency,
    method: "manual",
    externalRef: `exam-${row.id}`,
    by: "seller",
  });
  return paid.ok && paid.value.becamePaid;
}

const SHIPPED = { ru: "отправлен", kk: "жөнелтілді", uz: "joʻnatildi" } as const;
const TRACK_CHANNELS = { tg: "telegram", ig: "instagram", wa: "whatsapp" } as const;

const TRACK_PROBES: Record<string, Probe> = Object.fromEntries(
  (Object.keys(TRACK_CHANNELS) as Array<keyof typeof TRACK_CHANNELS>).flatMap((ch) =>
    (["ru", "kk", "uz"] as const).map((lang) => [
      `track-${ch}-${lang}`,
      {
        title: "продавец ввёл трек-номер: покупателю одно сообщение на его языке, повтор молчит",
        note: "v4: setTracking (044) и очередь уведомлений, ключ «один раз» — номер",
        run: async () => {
          const out = await trackRun(TRACK_CHANNELS[ch], lang, "1234567890");
          return (
            out.length === 1 && out[0]!.includes(SHIPPED[lang]) && out[0]!.includes("1234567890")
          );
        },
      },
    ]),
  ),
);

/**
 * Проверки намерения. note — что именно требует v3 и чем ответил v4.
 * Возвращают true, если v4 сделал то же, что v3 по сути.
 */
const PROBES: Record<string, Probe> = {
  ...TRACK_PROBES,
  "track-plain": {
    title: "номер не СДЭК и не Казпочты — номер текстом, без ссылки и названия службы",
    note: "v4: ссылка только для однозначного формата (СДЭК 10 цифр, Казпочта UPU)",
    run: async () => {
      for (const n of ["123456789", "12345678901", "LP00123456789CN"]) {
        const out = await trackRun("instagram", "ru", n);
        if (out.length !== 1 || !out[0]!.includes(n) || /http|СДЭК|Казпочта/.test(out[0]!))
          return false;
      }
      return true;
    },
  },
  "track-kazpost": {
    title: "Казпочта строчными с пробелами — номер приведён, ссылка на сайт Казпочты",
    note: "v4: normalizeTrackNumber и формат UPU",
    run: async () => {
      const out = await trackRun("whatsapp", "uz", "rr 123 456 785 kz");
      return out.length === 1 && out[0]!.includes("RR123456785KZ") && out[0]!.includes("post.kz");
    },
  },
  start: {
    title: "/start открывает каталог одной карточкой",
    note: "v4: одна карточка с товаром",
    run: async () => {
      const r = room("instagram", nextChat());
      const out = await r.say({ kind: "start" });
      return out.length === 1 && /Палитра|Тетрадь/.test(out[0]!.text);
    },
  },
  "start-telegram": {
    title: "/start в Telegram открывает каталог",
    note: "v4: одна карточка с товаром",
    run: async () => {
      const r = room("telegram", nextChat());
      const out = await r.say({ kind: "start" });
      return out.length === 1 && /Палитра|Тетрадь/.test(out[0]!.text);
    },
  },
  "call-human": {
    title: "«позови человека» словами: ответ покупателю и дело продавцу",
    note: "v4 без модели на свободный текст молчит; продавцу передаёт только кнопка «Человек»",
    run: async () => {
      const r = room("instagram", nextChat());
      await r.say({ kind: "start" });
      const before = await cases("handoff");
      const out = await r.say({ kind: "text", text: "позовите человека пожалуйста" });
      return out.length === 1 && (await cases("handoff")) === before + 1;
    },
  },
  "call-human-long": {
    title: "«человек» внутри длинного вопроса — не вызов продавца",
    note: "v4 на текст молчит и дела не открывает",
    run: async () => {
      const r = room("instagram", nextChat());
      await r.say({ kind: "start" });
      const before = await cases("handoff");
      await r.say({ kind: "text", text: "сколько человек может пройти этот курс вместе со мной?" });
      return (await cases("handoff")) === before;
    },
  },
  ...Object.fromEntries(
    (Object.keys(TRACK_CHANNELS) as Array<keyof typeof TRACK_CHANNELS>).flatMap((ch) =>
      (["ru", "kk", "uz"] as const).map((lang) => [
        `reorder-${ch}-${lang}`,
        {
          title:
            "«как в прошлый раз» — товары оплаченного заказа одним предложением на языке покупателя",
          note: "v4: last_paid_products (052) — последний оплаченный заказ, новое предложение с итогом",
          run: async () => {
            const r = room(TRACK_CHANNELS[ch], nextChat());
            await r.say({ kind: "text", text: "каталог" });
            await r.say({ kind: "text", text: "1, 2" });
            const offer = r.sent.at(-1)!.buttons.find((b) => b.startsWith("offer:"));
            if (!offer) return false;
            await r.say({ kind: "button", data: offer });
            for (let i = 0; i < 4; i++) {
              const last = r.sent.at(-1)!;
              const next =
                last.buttons.find((b) => b === `lang:${lang}`) ||
                last.buttons.find((b) => /^(country|pay):/.test(b));
              if (!next) break;
              await r.say({ kind: "button", data: next });
            }
            if (!(await payLast())) return false;
            const before = await orders();
            const words = { ru: "как в прошлый раз", kk: "өткендегідей", uz: "avvalgidek" }[lang];
            const out = await r.say({ kind: "text", text: words });
            const total = { ru: "Итого", kk: "Барлығы", uz: "Jami" }[lang];
            return (
              out.length === 1 &&
              out[0]!.text.includes(total) &&
              out[0]!.buttons.length > 0 &&
              /Палитра/.test(out[0]!.text) &&
              /Тетрадь/.test(out[0]!.text) &&
              (await orders()) === before
            );
          },
        },
      ]),
    ),
  ),
  "reorder-none": {
    title: "«как в прошлый раз» без оплаченных заказов — честный ответ и каталог",
    note: "v4: неоплаченный заказ не служит повтором; ответ и каталог одним сообщением",
    run: async () => {
      const r = room("instagram", nextChat());
      await buy(r);
      const before = await orders();
      const out = await r.say({ kind: "text", text: "как в прошлый раз" });
      return (
        out.length === 1 &&
        out[0]!.text.includes("Оплаченных заказов") &&
        out[0]!.buttons.length > 0 &&
        /Палитра|Тетрадь/.test(out[0]!.text) &&
        (await orders()) === before
      );
    },
  },
  phone: {
    title: "номер телефона не превращается в коды товаров",
    note: "v4: телефон вне шага оформления не создаёт заказ (v3 ещё записывал телефон — в v4 телефон берётся на шаге оформления)",
    run: async () => {
      const r = room("instagram", nextChat());
      await r.say({ kind: "start" });
      const before = await orders();
      await r.say({ kind: "text", text: "+7 701 123 45 67" });
      await r.say({ kind: "text", text: "+7 701 123 45 67" });
      return (await orders()) === before;
    },
  },
  "voice-telegram": {
    title: "голосовое в Telegram: один понятный ответ",
    note: "v4: карточка «пишите текстом»",
    run: async () => {
      const r = room("telegram", nextChat());
      await r.say({ kind: "start" });
      return (await r.say({ kind: "voice" })).length === 1;
    },
  },
  "voice-direct": {
    title: "голосовое в Instagram/WhatsApp: один ответ «пишите текстом»",
    note: "v4: вложение audio из Zernio — голосовое, ответ один",
    run: async () => {
      const { zernioShopEvent } = await import("@/v4/channels/shop-hook");
      const ev = zernioShopEvent({
        id: `v-${chat}`,
        message: {
          platform: "instagram",
          text: "",
          sender: { id: String(chat) },
          attachments: [{ type: "audio", url: "https://cdn.test/v.ogg" }],
        },
      });
      if (ev?.tap.kind !== "voice") return false;
      const r = room("instagram", nextChat());
      await r.say({ kind: "start" });
      return (await r.say({ kind: "voice" })).length === 1;
    },
  },
  "voice-three": {
    title: "три голосовых подряд — один ответ",
    note: "v4 отвечает на каждое голосовое",
    run: async () => {
      const r = room("telegram", nextChat());
      await r.say({ kind: "start" });
      let n = 0;
      for (let i = 0; i < 3; i++) n += (await r.say({ kind: "voice" })).length;
      return n === 1;
    },
  },
  "voice-stranger": {
    title: "голосовое тому, с кем бот не говорил, — тишина",
    note: "v4 отвечает и незнакомцу",
    run: async () => {
      const r = room("telegram", nextChat());
      return (await r.say({ kind: "voice" })).length === 0;
    },
  },
  "photo-no-order": {
    title: "фото вне оплаты — продавцу уведомление",
    note: "v4 фото без заказа молча пропускает, дела нет",
    run: async () => {
      const r = room("instagram", nextChat());
      await r.say({ kind: "start" });
      const before = await cases();
      await r.say({ kind: "photo", bytes: new Uint8Array([1, 2, 3]) });
      return (await cases()) > before;
    },
  },
  "express-buy": {
    title: "«Купить» из сообщения правила — сразу оформление одним сообщением",
    note: "v4: v4buy:<товар> — одно сообщение: товар, сумма и первый шаг оформления",
    run: async () => {
      const r = room("instagram", nextChat());
      const out = await r.say({ kind: "button", data: `v4buy:${palitra}` });
      return out.length === 1 && out[0]!.text.includes("Палитра");
    },
  },
  "cart-numbers": {
    title: "номера товаров «1, 2» — одна корзина с итогом",
    note: "v4: номера каталога — одно предложение со всеми товарами и итогом, один заказ",
    run: async () => {
      const r = room("instagram", nextChat());
      await r.say({ kind: "text", text: "каталог" });
      const out = await r.say({ kind: "text", text: "1, 2" });
      return out.length === 1 && /\n2\. /.test(out[0]!.text) && out[0]!.text.includes("Итого");
    },
  },
  "cart-lang": {
    title: "корзина на языке покупателя, а не по-русски",
    note: "v4: предложение по номерам на языке из памяти покупателя",
    run: async () => {
      const r = room("whatsapp", nextChat());
      await buy(r, "uz");
      await r.say({ kind: "text", text: "каталог" });
      const out = await r.say({ kind: "text", text: "1, 2" });
      return out.length === 1 && out[0]!.text.includes("Jami") && !out[0]!.text.includes("Итого");
    },
  },
  "tag-keyword": {
    title: "«#кпп» в фразе открывает товар с этой меткой в ключевых словах",
    note: "v4: products_by_tag (052) — слово целиком, без регистра и решётки",
    run: async () => {
      const r = room("instagram", nextChat());
      const out = await r.say({ kind: "text", text: "Здравствуйте. Хочу приобрести #кпп" });
      const caps = await room("whatsapp", nextChat()).say({ kind: "text", text: "#КРАСКИ" });
      return (
        out.length === 1 &&
        out[0]!.text.includes("Тетрадь") &&
        !out[0]!.text.includes("Палитра") &&
        caps.length === 1 &&
        caps[0]!.text.includes("Палитра")
      );
    },
  },
  "tag-several": {
    title: "метка у двух товаров — оба списком с номерами",
    note: "v4: выдача метки списком «1. … 2. …» с кнопкой на каждый",
    run: async () => {
      const out = await room("instagram", nextChat()).say({ kind: "text", text: "Хочу #набор" });
      return (
        out.length === 1 &&
        /1\. (Палитра|Тетрадь)/.test(out[0]!.text) &&
        /2\. (Палитра|Тетрадь)/.test(out[0]!.text)
      );
    },
  },
  "tag-part": {
    title: "часть слова метки не подходит — бот молчит",
    note: "v4: «#кп» не совпадает с «кпп»",
    run: async () =>
      (await room("instagram", nextChat()).say({ kind: "text", text: "Хочу #кп" })).length === 0,
  },
  "owned-delivered": {
    title:
      "«Купить» по только что выданному — второго заказа нет, «у вас уже есть, заказ выдан»; повтор молчит",
    note: "v4: owned_order (053) — цифровой товар, выдан не больше трёх дней назад",
    run: async () => {
      const r = room("instagram", nextChat());
      await buy(r);
      if (!(await payLast())) return false;
      const before = await orders();
      const first = await r.say({ kind: "button", data: `v4buy:${palitra}` });
      const again = await r.say({ kind: "button", data: `v4buy:${palitra}` });
      return (
        first.length === 1 &&
        /уже есть|уже оплачен/.test(first[0]!.text) &&
        again.length === 0 &&
        (await orders()) === before
      );
    },
  },
  "owned-review": {
    title: "«Купить» по товару, чей чек на проверке, — второго заказа нет, «чек уже на проверке»",
    note: "v4: owned_order (053) — открытый заказ с чеком «waiting»",
    run: async () => {
      const r = room("instagram", nextChat());
      await buy(r);
      await r.say({ kind: "button", data: "receipt" });
      await r.say({ kind: "photo", bytes: new Uint8Array([4, 5, 6, Number(chat) % 255]) });
      const before = await orders();
      const out = await r.say({ kind: "button", data: `v4buy:${palitra}` });
      return (
        out.length === 1 && out[0]!.text.includes("на проверке") && (await orders()) === before
      );
    },
  },
  "owned-old": {
    title: "выдан больше трёх дней назад — «Купить» оформляет новый заказ, как раньше",
    note: "v4: owned_order смотрит только последние три дня",
    run: async () => {
      const r = room("instagram", nextChat());
      await buy(r);
      if (!(await payLast())) return false;
      await pg.query(
        `update v4.orders set created_at = now() - interval '4 days'
          where id = (select id from v4.orders where bot_id = $1 order by created_at desc, id desc limit 1)`,
        [BOT],
      );
      await pg.query(
        "update v4.order_events set created_at = now() - interval '4 days' where bot_id = $1 and kind = 'fulfilled' and created_at > now() - interval '1 minute'",
        [BOT],
      );
      const out = await r.say({ kind: "button", data: `v4buy:${palitra}` });
      return (
        out.length === 1 && !out[0]!.text.includes("уже есть") && out[0]!.text.includes("Палитра")
      );
    },
  },
  "locale-words": {
    title: "на вопрос о языке «На русском» словами — язык выбран, вопрос не повторяется",
    note: "v4: languageWord на шаге языка",
    run: async () => {
      const r = room("instagram", nextChat());
      await r.say({ kind: "button", data: `v4buy:${palitra}` });
      const offer = r.sent.at(-1)!.buttons.find((b) => b.startsWith("offer:"));
      if (offer) await r.say({ kind: "button", data: offer });
      if (!r.sent.at(-1)!.buttons.some((b) => b.startsWith("lang:"))) return false;
      const out = await r.say({ kind: "text", text: "На русском" });
      return out.length === 1 && !out[0]!.buttons.some((b) => b.startsWith("lang:"));
    },
  },
  "list-hint-once": {
    title:
      "после списка в Direct написал словами — одна подсказка про номер, второй раз молчит, номер открывает товар",
    note: "v4: memory.listedAt/listHinted, LIST_HINT (30 минут после списка)",
    run: async () => {
      const r = room("instagram", nextChat());
      await r.say({ kind: "text", text: "каталог" });
      const words = "Классный руководитель и руссовед";
      const first = await r.say({ kind: "text", text: words });
      const again = await r.say({ kind: "text", text: words });
      const one = await r.say({ kind: "text", text: "1" });
      return (
        first.length === 1 &&
        /напишите номер из списка/i.test(first[0]!.text) &&
        !again.some((m) => /номер из списка/i.test(m.text)) &&
        one.length === 1
      );
    },
  },
  "list-hint-burst": {
    title: "после списка три реплики словами подряд — подсказка одна",
    note: "v4: подсказку ставит память покупателя один раз на список",
    run: async () => {
      const r = room("instagram", nextChat());
      await r.say({ kind: "text", text: "каталог" });
      const out = [];
      for (const t of ["Напишите пожалуйста точно цену", "Оформление на доску", "Не понятно"])
        out.push(...(await r.say({ kind: "text", text: t })));
      return out.filter((m) => /номер из списка/i.test(m.text)).length === 1;
    },
  },
  "seller-silence": {
    title: "продавец ответил руками — бот на свободный текст молчит",
    note: "v4: исходящее Zernio от человека (sentVia human) ставит паузу 30 минут",
    run: async () => {
      const r = room("instagram", nextChat());
      await r.say({ kind: "start" });
      await r.say({ kind: "seller" });
      return (await r.say({ kind: "text", text: "тетрадь" })).length === 0;
    },
  },
  "seller-command": {
    title: "продавец писал руками, но «каталог» — явная команда: бот отвечает",
    note: "v4: в паузе отвечает на кнопки, «каталог», /start и чек",
    run: async () => {
      const r = room("instagram", nextChat());
      await r.say({ kind: "start" });
      await r.say({ kind: "seller" });
      return (await r.say({ kind: "text", text: "каталог" })).length === 1;
    },
  },
  "seller-old": {
    title: "реплика продавца старше 30 минут — бот снова отвечает",
    note: "v4: SELLER_PAUSE_MS; подставной отправитель получает карточку товара",
    run: async () => {
      const r = room("instagram", nextChat());
      await r.say({ kind: "start" });
      await r.say({ kind: "seller" });
      await pg.query(
        `update v4.buyer_channels
            set shop_memory = jsonb_set(shop_memory, '{sellerAt}', to_jsonb($2::bigint))
          where bot_id = $1 and external_id = $3`,
        [BOT, Date.now() - 31 * 60_000, r.chatId],
      );
      const out = await r.say({ kind: "text", text: "тетрадь" });
      return out.length === 1 && out[0]!.text.includes("Тетрадь") && out[0]!.buttons.length > 0;
    },
  },
  "repeat-buy": {
    title: "«Купить» по уже оформленному нажато четыре раза одновременно — заказ один",
    note: "v4: память покупателя под условием версии, заказ по оферте один",
    run: async () => {
      const r = room("instagram", nextChat());
      await buy(r);
      const before = await orders();
      await Promise.all(
        [1, 2, 3, 4].map(() => r.say({ kind: "button", data: `v4buy:${palitra}` })),
      );
      return (await orders()) === before;
    },
  },
  "duplicate-update": {
    title: "повторная доставка того же события — один ответ",
    note: "v4: claimInbound по номеру события",
    run: async () => {
      const r = room("telegram", nextChat());
      const a = await r.say({ kind: "start" }, "dup-1");
      const b = await r.say({ kind: "start" }, "dup-1");
      return a.length === 1 && b.length === 0;
    },
  },
  search: {
    title: "слово вне шага — найденные товары",
    note: "в v4 поиска словами нет: текст ждёт модель или ключ воронки",
    run: async () => {
      const r = room("telegram", nextChat());
      await r.say({ kind: "start" });
      const out = await r.say({ kind: "text", text: "тетрадь" });
      return out.length === 1 && out[0]!.text.includes("Тетрадь");
    },
  },
  "catalog-word": {
    title: "слово «каталог» открывает каталог",
    note: "v4 на «каталог» без воронки молчит",
    run: async () => {
      const r = room("telegram", nextChat());
      await r.say({ kind: "start" });
      const out = await r.say({ kind: "text", text: "каталог" });
      return out.length === 1;
    },
  },
  "stranger-question": {
    title: "новый человек с вопросом к продавцу — бот не вмешивается",
    note: "v4: на текст незнакомца без воронки тишина",
    run: async () => {
      const r = room("whatsapp", nextChat());
      return (
        (await r.say({ kind: "text", text: "Здравствуйте, вы завтра работаете?" })).length === 0
      );
    },
  },
  "awaiting-proof-silent": {
    title: "ждём чек, покупатель спрашивает — бот молчит",
    note: "v4: вопрос во время оплаты без модели — тишина, карточка не сбивается",
    run: async () => {
      const r = room("instagram", nextChat());
      await buy(r);
      return (await r.say({ kind: "text", text: "а сколько ждать?" })).length === 0;
    },
  },
  "awaiting-proof-to-seller": {
    title: "Telegram: ждём чек, вопрос уходит продавцу",
    note: "v4 вопрос продавцу не передаёт (дела нет)",
    run: async () => {
      const r = room("telegram", nextChat());
      await buy(r);
      const before = await cases();
      await r.say({ kind: "text", text: "а можно оплатить завтра?" });
      return (await cases()) > before;
    },
  },
  "sole-country": {
    title: "страна оплаты одна — бот её не спрашивает",
    note: "v4: шаг страны пропускается при одной стране",
    run: async () => {
      const r = room("telegram", nextChat());
      await buy(r);
      return !r.sent.some((s) => s.buttons.some((b) => b.startsWith("country:")));
    },
  },
  "two-countries": {
    title: "стран оплаты две — бот спрашивает какая",
    note: "v4: кнопки стран",
    run: async () => {
      const r = room("telegram", nextChat(), shopTwo);
      await r.say({ kind: "button", data: `v4buy:${palitra}` });
      const offer = r.sent.at(-1)!.buttons.find((b) => b.startsWith("offer:"));
      if (offer) await r.say({ kind: "button", data: offer });
      for (let i = 0; i < 2; i++) {
        const lang = r.sent.at(-1)!.buttons.find((b) => b.startsWith("lang:"));
        if (lang) await r.say({ kind: "button", data: lang });
      }
      return r.sent.some((s) => s.buttons.some((b) => b.startsWith("country:")));
    },
  },
  "pay-link": {
    title: "оплата картой: ссылка на оплату приходит покупателю",
    note: "v4: кнопка «Оплатить» со ссылкой шлюза (pay_links)",
    run: async () => {
      const r = room("instagram", nextChat(), shopCard);
      await buy(r);
      const out = await r.say({ kind: "button", data: "paynow" });
      return out.length === 1 && out[0]!.buttons.some((b) => b.startsWith("https://pay.test"));
    },
  },
  "handoff-buttons": {
    title: "после передачи менеджеру кнопки по-прежнему работают",
    note: "v4: нажатие кнопки снимает передачу",
    run: async () => {
      const r = room("whatsapp", nextChat());
      await buy(r);
      await r.say({ kind: "button", data: "human" });
      const out = await r.say({ kind: "button", data: "cart" });
      return out.length === 1;
    },
  },
  "paid-report": {
    title: "кнопка «Я оплатил» просит фото чека, сообщение доходит",
    note: "v4: кнопка receipt на ru, kk, en и uz. Свободный текст «оплатила» без модели строку не закрывает",
    run: async () => {
      const phrase = {
        ru: "Пришлите фото",
        kk: "Чектің фотосын",
        en: "Send a photo",
        uz: "Chek rasmini",
      } as const;
      for (const lang of ["ru", "kk", "en", "uz"] as const) {
        const r = room("telegram", nextChat());
        await r.say({ kind: "button", data: `v4buy:${palitra}` });
        const offer = r.sent.at(-1)!.buttons.find((b) => b.startsWith("offer:"));
        if (offer) await r.say({ kind: "button", data: offer });
        const langBtn = r.sent.at(-1)!.buttons.find((b) => b === `lang:${lang}`);
        if (!langBtn) return false;
        await r.say({ kind: "button", data: langBtn });
        for (let i = 0; i < 4; i++) {
          const last = r.sent.at(-1)!;
          const next = last.buttons.find((b) => /^(country|pay):/.test(b));
          if (!next) break;
          await r.say({ kind: "button", data: next });
        }
        if (!r.sent.at(-1)!.buttons.includes("receipt")) return false;
        const ask = await r.say({ kind: "button", data: "receipt" });
        if (
          ask.length !== 1 ||
          !ask[0]!.text.includes(phrase[lang]) ||
          ask[0]!.buttons.includes("receipt")
        )
          return false;
      }
      return true;
    },
  },
};

/** Разряд сценария v3: проверка v4, «нет функции» с доказательством или «не применимо». */
type Verdict = { probe: keyof typeof PROBES } | { missing: string } | { na: string };

const NEEDS_MODEL =
  "нужна модель (консультант, разбор чека, страны, почты ИИ): модели в v4 пока нет";

function verdictOf(s: (typeof SCENARIOS)[number]): Verdict {
  const id = s.id;
  const ai =
    s.consultant !== undefined ||
    s.consultantOrder ||
    s.pricelist ||
    s.receiptAi ||
    s.postpay ||
    s.countryAi ||
    s.triage ||
    s.consultantRounds;
  if (ai) return { na: NEEDS_MODEL };
  const p = id.replace(/-(tg|ig|wa)-(ru|kk|uz|en)$/, "");
  if (p === "start") return { probe: s.channel === "telegram" ? "start-telegram" : "start" };
  if (p === "call-human") return { probe: "call-human" };
  if (p === "call-human-long-question") return { probe: "call-human-long" };
  if (p === "reorder") {
    const ch = s.channel === "telegram" ? "tg" : s.channel === "whatsapp" ? "wa" : "ig";
    const lang = /-kk$/.test(id) ? "kk" : /-uz$/.test(id) ? "uz" : "ru";
    return { probe: `reorder-${ch}-${lang}` as keyof typeof PROBES };
  }
  if (p === "reorder-none" || p === "reorder-unpaid") return { probe: "reorder-none" };
  if (p.startsWith("reorder")) return { missing: "вариант повтора заказа не разобран" };
  if (/^track-(tg|ig|wa)$/.test(p) || /^track$/.test(p)) {
    const ch = s.channel === "telegram" ? "tg" : s.channel === "whatsapp" ? "wa" : "ig";
    const lang = /-kk$/.test(id) ? "kk" : /-uz$/.test(id) ? "uz" : "ru";
    return { probe: `track-${ch}-${lang}` as keyof typeof PROBES };
  }
  if (/^track-(foreign-number|edge-9|edge-11)$/.test(p)) return { probe: "track-plain" };
  if (p === "track-kazpost-spaces") return { probe: "track-kazpost" };
  if (p.startsWith("track")) return { missing: "вариант трек-номера не разобран" };
  if (p === "reason") return { na: "причины ответов в «Чате» — экран v3; в v4 журнал хода свой" };
  if (/^(phone|phone-plus-spaces|phone-twice)$/.test(p)) return { probe: "phone" };
  if (p === "voice") return { probe: s.channel === "telegram" ? "voice-telegram" : "voice-direct" };
  if (p === "voice-three") return { probe: "voice-three" };
  if (p === "voice-stranger") return { probe: "voice-stranger" };
  if (p === "photo-no-order") return { probe: "photo-no-order" };
  if (/^two-step-buy-express($|-prodamus|-off)|^two-step-buy-long-description$/.test(p))
    return { probe: "express-buy" };
  if (p === "repeat-buy-concurrent") return { probe: "repeat-buy" };
  if (p === "locale-in-words") return { probe: "locale-words" };
  if (p === "express-buy-after-delivered") return { probe: "owned-delivered" };
  if (p === "express-buy-under-review") return { probe: "owned-review" };
  if (p === "express-buy-old-delivered") return { probe: "owned-old" };
  if (p === "duplicate-update") return { probe: "duplicate-update" };
  if (/^search/.test(p)) return { probe: "search" };
  if (p === "catalog-word" || p === "how-to-buy-shows-catalog") return { probe: "catalog-word" };
  if (p === "tag-keyword" || p === "tag-keyword-case") return { probe: "tag-keyword" };
  if (p === "tag-keyword-several") return { probe: "tag-several" };
  if (p === "tag-keyword-part") return { probe: "tag-part" };
  if (p === "tag-keyword-bare")
    return {
      na: "слово без решётки в v4 ищется по названию товара (решение экзамена 29.11), строгого режима v3 нет",
    };
  if (/^tag-keyword/.test(p)) return { missing: "вариант метки не разобран" };
  if (p === "codes") return { probe: "cart-numbers" };
  if (p === "cart-header") return { probe: "cart-lang" };
  if (p === "list-words-hint-once") return { probe: "list-hint-once" };
  if (p === "list-words-hint-burst") return { probe: "list-hint-burst" };
  if (/^cancel-keeps-cart$/.test(p))
    return {
      na: "корзина v4 — одно предложение по номерам «1, 3». Вторую, накопительную корзину не делаем",
    };
  if (/^stranger-question$|^language-then-question$/.test(p)) return { probe: "stranger-question" };
  if (/^awaiting-proof-(question-silent|other-product-question-silent)$/.test(p))
    return { probe: "awaiting-proof-silent" };
  if (p === "awaiting-proof-question-to-seller") return { probe: "awaiting-proof-to-seller" };
  if (
    /^(awaiting-proof-paid-report-asks-receipt|paid-kaspi-no-menu-buttons|paid-report-not-text-receipt)$/.test(
      p,
    )
  )
    return { probe: "paid-report" };
  if (p === "sole-country" || p === "checkout-single-country") return { probe: "sole-country" };
  if (p === "two-countries") return { probe: "two-countries" };
  if (
    /prodamus|kaspi-link|robokassa|rubles-get-card-link|russian-region|checkout-kaspi-card-buttons/.test(
      p,
    )
  )
    return { probe: "pay-link" };
  if (/^handoff-(pay|my-orders)-button/.test(p)) return { probe: "handoff-buttons" };
  if (/email|receipt-as-text|proof-eta|receipt-how-to|receipt-asks/.test(p))
    return {
      na: "почта покупателя и чек текстом — правила v3; в v4 выдача в кабинет по ссылке, чек — фото по кнопке «Я оплатил» (решения v4)",
    };
  if (p === "seller-typed-silence") return { probe: "seller-silence" };
  if (p === "seller-typed-command") return { probe: "seller-command" };
  if (p === "seller-typed-old") return { probe: "seller-old" };
  if (/^seller-typed/.test(p)) return { missing: "вариант ответа продавца руками не разобран" };
  if (
    /^(dm-|plus-|code-word|foreign-buyer|express-buy-|express-pay-|pay-amount-rub|all-prices|unpaid-number|choose-pay|pay-trouble|checkout-again|checkout-email|checkout-no-phone|locale-in-words|pay-card-remembered|country-words)/.test(
      p,
    )
  )
    return {
      na: "свободный текст v3 («не смогла оплатить», сумма в рублях рядом с тенге, кодовое слово): без модели не повторяем. Чек просит кнопка «Я оплатил»",
    };
  return { missing: "не разобран" };
}

/** Сдано на 30.11 (трек-номер, узбекский в Direct, повтор заказа, метки «#кпп», купленное второй раз, язык словом, продавец руками, подсказка про номер). Меньше — откат. */
const PASSED_FLOOR = 131;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [BOT]);
  await pg.query(
    `insert into v4.payment_methods (bot_id, kind, country, currency, details)
     values ($1, 'transfer', 'KZ', 'KZT', 'Kaspi Gold 4400 0000 1111 2222'),
            ($1, 'robokassa', 'KZ', 'KZT', '')`,
    [BOT],
  );
  const a = await saveProduct(pgliteV4(pg), {
    botId: BOT,
    title: "Палитра",
    kind: "file",
    priceMinor: 170_000,
    description: "",
  });
  const b = await saveProduct(pgliteV4(pg), {
    botId: BOT,
    title: "Тетрадь КПП",
    kind: "file",
    priceMinor: 90_000,
    description: "",
  });
  if (!a.ok || !b.ok) throw new Error("товар");
  palitra = a.value;
  notebook = b.value;
  // Ключевые слова продавца для меток «#кпп» (как у AATeach): фраза, решётка, общее слово.
  await pg.query("update v4.products set keywords = $2 where id = $1", [
    b.value,
    ["кпп, план", "набор"],
  ]);
  await pg.query("update v4.products set keywords = $2 where id = $1", [
    a.value,
    ["#краски", "набор"],
  ]);
}, 60_000);
afterAll(async () => pg?.close());

describe("экзамен: золотые диалоги v3 через ход v4", () => {
  it("каждый сценарий v3 разобран, сдано не меньше записанного", async () => {
    const probeResult: Record<string, boolean> = {};
    for (const [key, probe] of Object.entries(PROBES)) {
      try {
        probeResult[key] = await probe.run();
      } catch (e) {
        console.log("PROBE-ERR", key, e instanceof Error ? e.message : e);
        probeResult[key] = false;
      }
    }
    const rows = SCENARIOS.map((s) => {
      const v = verdictOf(s);
      if ("probe" in v)
        return {
          id: s.id,
          title: s.title,
          result: probeResult[v.probe] ? "сдал" : "не сдал",
          why: `${PROBES[v.probe]!.title}. ${PROBES[v.probe]!.note}`,
          probe: v.probe,
        };
      if ("missing" in v) return { id: s.id, title: s.title, result: "не сдал", why: v.missing };
      return { id: s.id, title: s.title, result: "не применимо", why: v.na };
    });
    const out = process.env.V4_EXAM_OUT;
    if (out) writeFileSync(out, JSON.stringify({ probes: probeResult, rows }, null, 1));
    const failed = rows.filter((r) => r.result === "не сдал");
    expect(failed.map((r) => `${r.id}: ${r.why}`)).toEqual([]);
    expect(rows.filter((r) => r.why === "не разобран").map((r) => r.id)).toEqual([]);
    expect(rows.filter((r) => r.result === "сдал").length).toBeGreaterThanOrEqual(PASSED_FLOOR);
    // Факт на входе (30.11): 131 из 163 применимых. Числа 226 в итоге нет.
    expect(PASSED_FLOOR).toBe(131);
    expect(PASSED_FLOOR + 32).toBe(163);
    void notebook;
  }, 120_000);
});

describe("экзамен: чек и голосовое из Instagram доходят (найдено на экзамене)", () => {
  it("фото из Direct вложением ложится чеком к заказу, качается после отметки", async () => {
    const { zernioShopEvent } = await import("@/v4/channels/shop-hook");
    const r = room("instagram", nextChat());
    await buy(r);
    await r.say({ kind: "button", data: "receipt" });
    const ev = zernioShopEvent({
      id: `ph-${chat}`,
      message: {
        platform: "instagram",
        text: "",
        sender: { id: String(chat) },
        attachments: [{ type: "image", url: "https://cdn.test/receipt.jpg" }],
      },
    });
    expect(ev?.tap.kind).toBe("photo");
    let loads = 0;
    const hook = (id: string) =>
      runShopHook(db(), {
        botId: BOT,
        event: { ...ev!, eventId: id },
        shop: shopOne,
        loadPhoto: async () => (loads++, new Uint8Array([9, 8, 7, chat % 255])),
        send: async () => ({ outcome: "sent", messageId: "x" }),
      });
    await hook(`ph-${chat}`);
    await hook(`ph-${chat}`);
    expect(loads).toBe(1);
    expect(await cases("receipt_review")).toBeGreaterThanOrEqual(1);
  });
});

describe("экзамен: узбекский в Direct (найдено на экзамене 30.11)", () => {
  it("в Instagram кнопки языка — русский, казахский, узбекский; английский — словом", async () => {
    const r = room("instagram", nextChat());
    await r.say({ kind: "start" });
    await r.say({ kind: "button", data: `v4buy:${palitra}` });
    const offer = r.sent.at(-1)!.buttons.find((b) => b.startsWith("offer:"));
    if (offer) await r.say({ kind: "button", data: offer });
    expect(r.sent.at(-1)!.buttons).toEqual(["lang:ru", "lang:kk", "lang:uz"]);
    const out = await r.say({ kind: "text", text: "English" });
    expect(out).toHaveLength(1);
    expect(out[0]!.buttons.some((b) => b.startsWith("lang:"))).toBe(false);
    expect(out[0]!.text).toMatch(/[A-Za-z]{4}/);
    expect(out[0]!.text).not.toMatch(/[а-яё]{4}/i);
  });

  it("слово языка вне оформления не меняет ничего", async () => {
    const r = room("whatsapp", nextChat());
    await r.say({ kind: "start" });
    const before = r.sent.length;
    await r.say({ kind: "text", text: "uzbek" });
    expect(r.sent.slice(before).every((m) => !m.buttons.some((b) => b.startsWith("pay:")))).toBe(
      true,
    );
  });
});

describe("исходящее Zernio не реплика покупателя (найдено 30.11)", () => {
  it("продавец руками — пауза; наш ответ через API и сценарий — пропуск; покупатель — participantId", async () => {
    const { zernioShopEvent, zernioSellerEvent } = await import("@/v4/channels/shop-hook");
    const { zernioIntent } = await import("@/v4/channels/adapt");
    const base = {
      id: "out-1",
      event: "message.received",
      conversation: { participantId: "buyer-77" },
      message: {
        platform: "instagram",
        direction: "outgoing",
        text: "Здравствуйте, сейчас посмотрю",
        sender: { id: "shop-account" },
      },
    };
    const human = { ...base, message: { ...base.message, sentVia: null } };
    expect(zernioShopEvent(human)).toEqual({
      eventId: "out-1",
      channel: "instagram",
      chatId: "buyer-77",
      tap: { kind: "seller" },
    });
    expect(zernioShopEvent({ ...base, message: { ...base.message, sentVia: "api" } })).toBeNull();
    expect(zernioShopEvent(base)).toBeNull();
    expect(
      zernioSellerEvent({ ...human, message: { ...human.message, automationId: "a1" } }),
    ).toBeNull();
    expect(zernioIntent(human).type).toBe("ignore");
    expect(zernioIntent(base).type).toBe("ignore");
  });
});

async function memoryMessageId(chatId: string): Promise<string | null> {
  const r = await pg.query<{ id: string | null }>(
    "select shop_memory->>'messageId' id from v4.buyer_channels where bot_id = $1 and external_id = $2",
    [BOT, chatId],
  );
  return r.rows[0]?.id ?? null;
}

describe("экзамен: карточка статуса в Instagram и WhatsApp", () => {
  it("id из ответа пишется в память, карточка статуса правит то же сообщение", async () => {
    for (const channel of ["instagram", "whatsapp"] as const) {
      const r = room(channel, nextChat());
      await buy(r);
      const id = await memoryMessageId(r.chatId);
      expect(id).toBeTruthy();
      const out = await r.say({ kind: "refresh" });
      expect(out).toHaveLength(1);
      expect(out[0]!.edit).toBe(id);
      expect(out[0]!.text.length).toBeGreaterThan(0);
      expect(out[0]!.buttons.length).toBeGreaterThan(0);
    }
  });

  it("ответа без id — ровно одно новое сообщение, пачки нет", async () => {
    for (const channel of ["instagram", "whatsapp"] as const) {
      const r = room(channel, nextChat(), shopOne, "none");
      await buy(r);
      expect(await memoryMessageId(r.chatId)).toBeNull();
      const out = await r.say({ kind: "refresh" });
      expect(out).toHaveLength(1);
      expect(out[0]!.edit).toBeUndefined();
      expect(out[0]!.text.length).toBeGreaterThan(0);
      expect(out[0]!.buttons.length).toBeGreaterThan(0);
    }
  });

  it("повтор того же события вторую карточку не шлёт", async () => {
    const r = room("instagram", nextChat());
    const first = await r.say({ kind: "start" }, "same-event");
    const again = await r.say({ kind: "start" }, "same-event");
    expect(first).toHaveLength(1);
    expect(first[0]!.buttons.length).toBeGreaterThan(0);
    expect(again).toHaveLength(0);
  });
});

describe("экзамен: магазин не на v4 и двойное «Принять»", () => {
  it("магазин не на v4 тем же диалогом в v4.orders не пишет", async () => {
    const before = await orders();
    if (laneOf("v2") === "v4") {
      const blocked = room("instagram", nextChat());
      await buy(blocked);
    }
    expect(laneOf("v2") === "v4").toBe(false);
    expect(await orders()).toBe(before);
    const live = room("instagram", nextChat());
    await buy(live);
    expect(live.sent.some((m) => m.text.length > 0 && m.buttons.length > 0)).toBe(true);
    expect(await orders()).toBe(before + 1);
  });

  it("двойное «Принять» — одна запись книги, покупатель видит «Оплачено» один раз", async () => {
    const r = room("telegram", nextChat());
    await buy(r);
    expect(r.sent.at(-1)!.buttons).toContain("receipt");
    await r.say({ kind: "button", data: "receipt" });
    await r.say({ kind: "photo", bytes: new Uint8Array([8, 8, 8, chat % 250]) });
    const caseRow = await pg.query<{ id: string; order_id: string }>(
      `select id, order_id from v4.cases
        where bot_id = $1 and kind = 'receipt_review' and status = 'open'
        order by created_at desc, id desc limit 1`,
      [BOT],
    );
    const caseId = caseRow.rows[0]!.id;
    const orderId = caseRow.rows[0]!.order_id;
    const both = await Promise.all([
      caseAction(db(), { botId: BOT, caseId, action: "receipt_accept", by: "seller" }),
      caseAction(db(), { botId: BOT, caseId, action: "receipt_accept", by: "seller" }),
    ]);
    expect(both.filter((x) => x.ok && "becamePaid" in x && x.becamePaid)).toHaveLength(1);
    const ledger = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.ledger where order_id = $1",
      [orderId],
    );
    expect(ledger.rows[0]!.n).toBe(1);
    const notes: string[] = [];
    const svc = pgliteV4(pg);
    const deliver = async () => {
      const before = notes.length;
      await runNotifications(
        {
          db: svc,
          panelUrl: () => "https://app.test/admin/v4-today",
          botIds: [BOT],
          resolve: async (n) => {
            if (n.audience !== "buyer" || typeof n.params.buyer_id !== "string") return null;
            const addr = (
              await svc.call("buyer_address", { p_bot_id: BOT, p_buyer_id: n.params.buyer_id })
            )[0]?.buyer_address as { external_id?: string } | null;
            if (!addr || String(addr.external_id) !== r.chatId) return null;
            return {
              lang: "ru" as const,
              send: async (body: string) => {
                notes.push(body);
                r.sent.push({ chatId: r.chatId, text: body, buttons: [] });
                return "sent" as const;
              },
            };
          },
        },
        "now",
      );
      return notes.slice(before);
    };
    const first = await deliver();
    expect(first).toHaveLength(1);
    expect(first[0]).toMatch(/оплата получена/);
    expect(await deliver()).toHaveLength(0);
    const card = await r.say({ kind: "refresh" });
    expect(card).toHaveLength(1);
    expect(card[0]!.text).toContain("Оплачено");
    expect(card[0]!.buttons.length).toBeGreaterThan(0);
    expect(r.sent.filter((m) => m.text.includes("Оплачено"))).toHaveLength(1);
  });
});
