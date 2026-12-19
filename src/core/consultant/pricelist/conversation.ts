/**
 * Состояние разговора консультанта по прайсу (этап 2 переделки, 19.12).
 *
 * Бот не знал, на какой стадии покупатель: выбирает, сравнивает показанное
 * или уже готов платить, — и потому начинал подбор заново и переспрашивал
 * размер, который покупатель назвал два сообщения назад (проверочный набор
 * BOVI 18.12). Здесь код сам ведёт стадию продажи и достаёт из слов
 * покупателя размер, цвет и город. Всё хранится в уже существующем состоянии
 * покупателя (bot_users.state, поле consultant): схема базы не меняется.
 */
import { russianPlaceIn } from "./geo";
import type { PlanTurn } from "./policy";
import type { V2Profile } from "./v2-tools";

/**
 * Стадия продажи: new — ещё не говорили; exploring — выясняем, что нужно;
 * offered — бот показал варианты с ценами; ready — покупатель хочет купить;
 * with_manager — разговор у менеджера; closed — покупатель попрощался.
 */
export const SALE_STAGES = [
  "new",
  "exploring",
  "offered",
  "ready",
  "with_manager",
  "closed",
] as const;
export type SaleStage = (typeof SALE_STAGES)[number];

export function isSaleStage(v: unknown): v is SaleStage {
  return typeof v === "string" && (SALE_STAGES as readonly string[]).includes(v);
}

/** Сумма в ответе бота: «45 000 ₸», «от 15 000 тг». */
const MONEY_RE = /\d[\d \u00a0\u202f]*\s?(?:₸|тг|тенге|₽|руб)/i;

/**
 * Стадия после хода. prev — что было, plan — разбор слов покупателя,
 * outcome — чем ход кончился: передача менеджеру, ответ с ценами.
 */
export function nextStage(
  prev: SaleStage | undefined,
  plan: Pick<PlanTurn, "intent">,
  outcome: { handoff: boolean; reply: string },
): SaleStage {
  if (outcome.handoff) return "with_manager";
  if (plan.intent === "signoff") return "closed";
  if (plan.intent === "buy" || plan.intent === "wholesale") return "ready";
  if (MONEY_RE.test(outcome.reply)) return "offered";
  // После прощания или передачи покупатель вернулся — выясняем заново, но
  // показанное ранее остаётся в истории.
  if (!prev || prev === "new" || prev === "closed" || prev === "with_manager") return "exploring";
  return prev;
}

/**
 * Пометка модели о стадии. Пусто для начала разговора: там промпт ведёт сам.
 */
export function stageNote(stage: SaleStage | undefined): string | null {
  switch (stage) {
    case "offered":
      return "[Стадия разговора: вы уже показали варианты с ценами. Помогите выбрать из показанного, не начинайте подбор заново и не переспрашивайте то, что покупатель уже сказал.]";
    // «ready» без пометки: сигнал покупки широкий («оплатить Kaspi можно?»), а на
    // самом ходе покупки модель и так видит план хода (policy.ts).
    case "with_manager":
      return "[Стадия разговора: вопрос уже передан менеджеру. Если покупатель пишет о том же — коротко скажите, что менеджер ответит здесь; новый вопрос — отвечайте как обычно.]";
    default:
      return null;
  }
}

/* ── факты из слов покупателя ─────────────────────────────────────────── */

const B = "(?:^|[^\\p{L}])";
const E = "(?=[^\\p{L}]|$)";

/** «160х200», «160 на 200», «200*220», «200/220», «50x100». */
const SIZE_NUM_RE = /(?<!\d)(\d{2,3})\s*(?:[xхXХ×*/]|на)\s*(\d{2,3})(?!\d)/u;
/** Размер словом: «евро», «двуспальный», «полуторка», «king size». */
const SIZE_WORD_RE = new RegExp(
  `${B}(евро\\p{L}*|двуспальн\\p{L}*|полутор\\p{L}*|односпальн\\p{L}*|семейн\\p{L}*|king(?:\\s+size)?|queen(?:\\s+size)?|екі\\s+орынды\\p{L}*|бір\\s+орынды\\p{L}*)${E}`,
  "iu",
);

/** Цвета на четырёх языках; основа слова — как её пишут покупатели. */
const COLOR_RE = new RegExp(
  `${B}(?<!не\\s)(бел(?:ый|ая|ое|ые|ого|ую)|сер(?:ый|ая|ое|ые|ого|ую)|ч[её]рн(?:ый|ая|ое|ые|ого|ую)|бежев\\p{L}*|голуб\\p{L}*|син(?:ий|яя|ее|ие|его|юю)|розов\\p{L}*|зел[её]н\\p{L}*|красн\\p{L}*|коричнев\\p{L}*|бордов\\p{L}*|сирен\\p{L}*|фиолетов\\p{L}*|ж[её]лт\\p{L}*|оранжев\\p{L}*|молочн\\p{L}*|графит\\p{L}*|мятн\\p{L}*|пудров\\p{L}*|изумрудн\\p{L}*|терракот\\p{L}*|white|gr[ae]y|black|beige|blue|pink|green|kulrang|qora|pushti|сұр|қара|ақ|көк)${E}`,
  "iu",
);

/** Города Казахстана: основа → как назвать в профиле. */
const KZ_CITIES: [RegExp, string][] = [
  [/(?<!\p{L})(?:алмат|алмааты|almaty)/iu, "Алматы"],
  [/(?<!\p{L})(?:астан|нур-султан|astana)/iu, "Астана"],
  [/(?<!\p{L})(?:шымкент|shymkent)/iu, "Шымкент"],
  [/(?<!\p{L})(?:караганд|қарағанд)/iu, "Караганда"],
  [/(?<!\p{L})(?:актоб|ақтөбе)/iu, "Актобе"],
  [/(?<!\p{L})(?:костана|қостана|kostanay)/iu, "Костанай"],
  [/(?<!\p{L})(?:павлодар)/iu, "Павлодар"],
  [/(?<!\p{L})(?:атырау)/iu, "Атырау"],
  [/(?<!\p{L})(?:актау|ақтау|aktau)/iu, "Актау"],
  [/(?<!\p{L})(?:уральск|орал(?:\p{L}|$))/iu, "Уральск"],
  [/(?<!\p{L})(?:усть-каменогорск|өскемен|оскемен)/iu, "Усть-Каменогорск"],
  [/(?:^|[^\p{L}])семе[йе](?!н)/iu, "Семей"],
  [/(?<!\p{L})(?:тараз)/iu, "Тараз"],
  [/(?<!\p{L})(?:кокшетау|көкшетау)/iu, "Кокшетау"],
  [/(?<!\p{L})(?:петропавловск)/iu, "Петропавловск"],
  [/(?<!\p{L})(?:кызылорд|қызылорд)/iu, "Кызылорда"],
  [/(?<!\p{L})(?:талдыкорган|талдықорған)/iu, "Талдыкорган"],
  [/(?<!\p{L})(?:туркестан|түркістан)/iu, "Туркестан"],
  [/(?<!\p{L})(?:экибастуз|екібастұз)/iu, "Экибастуз"],
];

/**
 * Что покупатель сказал о себе этим сообщением: размер, цвет, город.
 * Только явное: число на число, слово цвета, название города. Догадки — у
 * модели (remember_customer).
 */
export function factsFrom(text: string | undefined): V2Profile {
  const t = (text ?? "").trim();
  if (!t) return {};
  const out: V2Profile = {};
  const num = SIZE_NUM_RE.exec(t);
  // Меньше 30 — не размер вещи, а дата («к 20/12») или количество.
  if (num && Number(num[1]) >= 30 && Number(num[2]) >= 30) out.size = `${num[1]}x${num[2]}`;
  else if (!num) {
    const word = SIZE_WORD_RE.exec(t);
    if (word) out.size = word[1]!.toLowerCase();
  }
  const color = COLOR_RE.exec(t);
  if (color) out.color = color[1]!.toLowerCase();
  const ru = russianPlaceIn(t);
  if (ru) {
    out.country = ru.country;
    if (ru.city) out.city = ru.city;
  } else {
    const kz = KZ_CITIES.find(([re]) => re.test(t));
    // Только город: «вы в Алматы?» — вопрос о магазине, а не о покупателе, и
    // страна «Казахстан» заперла бы рубли для покупателя из России.
    if (kz) out.city = kz[1];
  }
  return out;
}

/**
 * К профилю — факты этого сообщения. Город и страну код пишет только в пустые
 * поля; размер и цвет — заменяет: их называют под каждую вещь заново.
 */
export function withFacts(profile: V2Profile | undefined, facts: V2Profile): V2Profile | undefined {
  const keys = Object.keys(facts) as (keyof V2Profile)[];
  // Размер и цвет покупатель называет под каждую вещь: новое слово заменяет старое.
  // Город и страна не меняются от одного упоминания.
  const fresh = keys.filter(
    (k) =>
      facts[k] && (!profile?.[k] || ((k === "size" || k === "color") && profile[k] !== facts[k])),
  );
  if (fresh.length === 0) return profile;
  const next: V2Profile = { ...(profile ?? {}) };
  for (const k of fresh) next[k] = facts[k];
  return next;
}

/* ── вопрос о том, что уже известно ───────────────────────────────────── */

const ASK_FIELD: { field: keyof V2Profile; re: RegExp; label: string }[] = [
  {
    field: "size",
    re: /как(?:ой|ого|ом)\s+размер|размер\s+как|(?:подскажите|уточните|напишите|назовите)\s+размер|қандай\s+өлшем|өлшемі\s+қандай|what\s+size|which\s+size|qaysi\s+o[‘'ʻ]?lcham/iu,
    label: "размер",
  },
  {
    field: "color",
    re: /как(?:ой|ого|ом)\s+цвет|цвет\s+как|(?:подскажите|уточните|напишите)\s+цвет|қандай\s+түс|түсі\s+қандай|what\s+colou?r|which\s+colou?r|qaysi\s+rang/iu,
    label: "цвет",
  },
  {
    field: "city",
    re: /как(?:ой|ом)\s+город|из\s+какого\s+города|куда\s+доставить|где\s+вы\s+находитесь|қай\s+қала|what\s+city|which\s+city|qaysi\s+shahar/iu,
    label: "город",
  },
];

/**
 * Черновик спрашивает то, что покупатель уже сказал: «Какой размер нужен?»
 * при известном «160x200». Возвращает подписи полей для пометки модели.
 */
export function asksKnown(draft: string, profile: V2Profile | undefined): string[] {
  if (!profile) return [];
  const questions = draft.split(/(?<=[.!?\n])/).filter((s) => s.trim().endsWith("?"));
  const out: string[] = [];
  for (const { field, re, label } of ASK_FIELD) {
    const known = profile[field];
    if (known && questions.some((q) => re.test(q))) out.push(`${label} — ${known}`);
  }
  return out;
}

/**
 * Что покупатель сказал в последних сообщениях (до четырёх своих реплик и это):
 * переспросом считается вопрос о свежем, а не о размере другой вещи неделю назад.
 */
export function recentFacts(
  recent: readonly { role: string; text: string }[],
  text: string,
): V2Profile | undefined {
  const own = recent
    .filter((t) => t.role === "customer")
    .slice(-4)
    .map((t) => t.text);
  let p: V2Profile | undefined;
  for (const t of [...own, text]) p = withFacts(p, factsFrom(t));
  return p;
}
