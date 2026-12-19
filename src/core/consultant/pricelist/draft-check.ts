/** Проверка черновика ответа перед отправкой (перенос consultant-v2/draft-check.ts v1). */
/**
 * Проверка черновика ответа v2 перед отправкой.
 *
 * Модель решает, что сказать; код сверяет с данными то, что сверяется
 * механически, и при расхождении даёт модели одну попытку переписать.
 * Покупатель видит только исправленный ответ. Это не фильтры, которые правят
 * текст за модель (путь v1 с семнадцатью чистками), а проверка, после которой
 * пишет снова она сама.
 *
 * Что проверяется — то, что эталонный набор 25.09 находил в ответах Haiku:
 * - цена чужой позиции (сверка с прайсом, price-check.ts);
 * - пересказ служебного покупателю («система сама переведёт в рубли»);
 * - два вопроса в одном сообщении;
 * - «ты» и «привет» вместо «вы»;
 * - «Беру?» от лица бота;
 * - вопрос о бюджете: магазин просил не спрашивать, а Haiku спрашивает
 *   («Какой размер и примерный бюджет?», прогон 25.09);
 * - «Передаю менеджеру» без вызова передачи: покупателю обещан человек, а
 *   задачи у менеджера нет (прогон v2.6, «Беру белое Zero Twist 70х140»);
 * - оценки из базы знаний и длина: на «Риволта — какое качество?» Haiku
 *   трижды из трёх пересказала статью с «премиальный», «элегантный» и
 *   «лучшие отели», однажды на 570 знаков (прогон 25.09, 03:03). Запрет в
 *   промпте стоял, в прогоне это ловилось, а до покупателя доходило.
 *
 * - страна марки не та, что в списке марок магазина: «Dorelan и Traumina
 *   (Италия)», «Weseta (Голландия)» (прогон 25.09, 13:20) — Traumina немецкая,
 *   Weseta швейцарская;
 * - марка кириллицей: «Травматина мягкая» вместо Traumina;
 * - свойство, которого нет в данных магазина, и наматрасник не по высоте
 *   матраса (живой диалог BOVI 27.09, ниже);
 * - второе уточнение подряд или фото покупателя без поиска (BOVI 12.10);
 * - разбор переписки BOVI 18.12: вопрос вместо цены, вопрос после «спасибо»,
 *   сигнал покупки или опт без передачи менеджеру, «нет в наличии» вместо
 *   «уточню у менеджера», просьба о фото без фото, просьба перепечатать
 *   вложение, которое не открылось.
 *
 * Черновик проверяется, только когда модель менеджера не звала.
 */
import type { ConsultantProduct } from "./catalog";
import { checkPrices, indexCatalog, type CatalogIndex } from "./price-match";
import { editDistance, latinFold, translitFold } from "./typos";
import { asksKnown } from "./conversation";
import type { V2Profile } from "./v2-tools";
import {
  buySignal,
  customerSignedOff,
  mediaAsked,
  priceAsked,
  wholesaleSignal,
} from "./customer-signals";

export type DraftProblem = {
  kind:
    | "price"
    | "service"
    | "questions"
    | "address"
    | "persona"
    | "promise"
    | "budget"
    | "ads"
    | "length"
    | "country"
    | "latin"
    | "property"
    | "height"
    | "clarify"
    | "photo_stall"
    | "signed_off"
    | "asks_known"
    | "price_first"
    | "purchase"
    | "wholesale"
    | "not_found"
    | "media"
    | "attachment";
  detail: string;
};

const indexCache = new WeakMap<ConsultantProduct[], CatalogIndex>();

function indexFor(catalog: ConsultantProduct[]): CatalogIndex {
  let index = indexCache.get(catalog);
  if (!index) {
    index = indexCatalog(catalog.filter((p) => p.stock));
    indexCache.set(catalog, index);
  }
  return index;
}

// Кухня перевода в рубли: модель пишет тенге, код меняет на ₽. Покупателю об
// этом знать незачем (BOVI 15.10 на «А в рублях?»: «Цены привожу в тенге, вы
// увидите их в рублях», «Цены всё равно называю в тенге — для вас они
// отобразятся в рублях автоматически»).
const SERVICE_RE =
  /(?:^|[^а-яёәіңғүұқөһ])систем\S*|цены буду писать|в тенге считаем|пометк|инструкци|промпт|цен\S*\s+(?:[а-яё]+\s+){0,2}(?:привож|указыва|называ|пишу|даю)\S*\s+в\s+тенге|отобраз\S*[^.?!\n]{0,40}в\s+рубл|увидите[^.?!\n]{0,40}в\s+рубл|автоматическ\S*[^.?!\n]{0,30}в\s+рубл|в\s+рубл\S*\s+автоматическ/i;
// Границы слова — с казахскими буквами: «түсін» — не «ты».
const INFORMAL_RE =
  /(?:^|[^а-яёәіңғүұқөһ])(?:ты|тебе|тебя|твой|твоя|твои|привет)(?:[^а-яёәіңғүұқөһ]|$)/i;
const BERU_RE = /(?:^|[^а-яёәіңғүұқөһ])беру(?:[^а-яёәіңғүұқөһ]|$)/i;
/** Оценки вместо фактов. «Рекомендуется стирать при 40°» — факт, «рекомендую» — оценка. */
export const AD_WORDS_RE =
  /красив|премиальн|премиум|уникальн|элегантн|идеальн|отличн(?:ый|ая|ое|ые|ого)|прекрасн|роскошн|шикарн|великолепн|многовеков|хороший выбор|рекомендую|качественн/gi;
/** Одно-три предложения; длиннее — это уже пересказ статьи или список. */
export const DRAFT_MAX_CHARS = 500;
const PROMISE_RE =
  /менеджер\S*[^.?]{0,40}(?:подключ|оформ|свяж|напиш|пришл|ответ|вед[её]т)|(?:переда[юм]|подключу|позову)\S*[^.?]{0,20}менеджер/i;

/** Ответ обещает покупателю менеджера: «передаю менеджеру», «менеджер напишет». */
export function promisesManager(text: string): boolean {
  return PROMISE_RE.test(text);
}

const COUNTRIES: [RegExp, string][] = [
  [/^итал/i, "Италия"],
  [/^(?:герман|немец|немецк)/i, "Германия"],
  [/^япон/i, "Япония"],
  [/^(?:голланд|нидерланд)/i, "Нидерланды"],
  [/^швейцар/i, "Швейцария"],
  [/^португал/i, "Португалия"],
  [/^бельги/i, "Бельгия"],
  [/^австри/i, "Австрия"],
  [/^испан/i, "Испания"],
  [/^(?:англ|британ)/i, "Англия"],
  [/^франц/i, "Франция"],
  [/^(?:турц|турец)/i, "Турция"],
];

/** Страна по слову: «итальянские», «Италия», «немецкий» — или null. */
export function countryOf(word: string): string | null {
  const w = word.trim();
  for (const [re, country] of COUNTRIES) if (re.test(w)) return country;
  return null;
}

/**
 * Страны марок из списка марок магазина (синонимы): «traumina, немецкие,
 * германия» → traumina → Германия. Ключ — марка в нижнем регистре.
 */
export function brandCountries(groups: string[][]): Map<string, string> {
  const out = new Map<string, string>();
  for (const group of groups) {
    const brand = group[0]?.trim().toLowerCase();
    if (!brand || !/[a-z]/.test(brand)) continue;
    const country = group.slice(1).map(countryOf).find(Boolean);
    if (country) out.set(brand, country);
  }
  return out;
}

function brandsIn(segment: string, countries: Map<string, string>): string[] {
  const hay = segment.toLowerCase();
  return [...countries.keys()].filter((b) =>
    new RegExp(`(?:^|[^a-z])${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[^a-z]|$)`).test(hay),
  );
}

/** «Марка (Страна)» и «итальянские Марка» — страна не та, что в списке марок. */
export function countryMistakes(text: string, countries: Map<string, string>): string[] {
  if (countries.size === 0) return [];
  const out = new Set<string>();
  const check = (brands: string[], stated: string) => {
    for (const b of brands) {
      const real = countries.get(b);
      if (real && real !== stated) out.add(`${b} — ${real}, не ${stated}`);
    }
  };
  for (const m of text.matchAll(/\(([^()]{3,40})\)/g)) {
    const stated = m[1]!
      .split(/[\s,]+/)
      .map(countryOf)
      .find(Boolean);
    if (!stated) continue;
    const before = text.slice(0, m.index);
    const cut = Math.max(
      ...[".", ":", ";", "\n", "•", ",", "(", ")"].map((c) => before.lastIndexOf(c)),
    );
    check(brandsIn(before.slice(cut + 1), countries), stated);
  }
  for (const m of text.matchAll(
    /(итальянск|немецк|японск|голландск|швейцарск|португальск|бельгийск|австрийск|испанск|английск|французск|турецк)[а-яё]*\s+(?:(?:марк|бренд|производител)[а-яё]*\s+)?([A-Za-z][A-Za-z-]+)/gi,
  )) {
    const stated = countryOf(m[1]!);
    if (stated) check([m[2]!.toLowerCase()], stated);
  }
  return [...out];
}

/**
 * Марки прайса — первое слово названия, если название начинается латиницей
 * («Traumina подушка…», «RIVOLTA IMPERIALE…»). Модели внутри названия
 * («… CLARA», «… LUXOR») сюда не попадают: с ними «класса» и «лучшие»
 * сходили за марку.
 */
export function catalogBrands(catalog: ConsultantProduct[]): string[] {
  const out = new Map<string, string>();
  for (const p of catalog) {
    const first = /^[A-Za-z][A-Za-z-]+/.exec(p.name.trim())?.[0];
    if (first && first.length >= 5 && !out.has(first.toLowerCase()))
      out.set(first.toLowerCase(), first);
  }
  return [...out.values()];
}

/** Марка прайса, написанная кириллицей: «Травматина» — это Traumina. */
export function cyrillicBrands(text: string, brands: string[]): string[] {
  const folded = brands.filter((b) => b.length >= 5).map((b) => ({ b, f: latinFold(b) }));
  const out = new Set<string>();
  for (const word of text.match(/[А-Яа-яЁё]{5,}/g) ?? []) {
    const f = translitFold(word);
    for (const { b, f: bf } of folded) {
      if (f.slice(0, 3) !== bf.slice(0, 3)) continue;
      // Чем короче марка, тем точнее совпадение: у короткой одна-две правки
      // дают любое слово («белья» — Bellana). Три — только для длинной марки
      // и слова не короче неё («Травматина» — Traumina; «травмы» — нет).
      const limit = bf.length >= 8 ? (f.length >= bf.length ? 3 : 2) : bf.length >= 6 ? 1 : 0;
      if (editDistance(f, bf) <= limit) out.add(`${word} → ${b}`);
    }
  }
  return [...out];
}

/**
 * Свойства, о которых покупатель спрашивает «да или нет». 27.09, живой диалог
 * BOVI: на «нешуршащий непромокаемый наматрасник» модель назвала Dorelan
 * FIBERSAN «непромокаемым» — ни в прайсе, ни в базе знаний этого слова нет.
 * Свойство в ответе без опоры в данных — черновик переписывается.
 */
const PROPERTY_STEMS = [
  "непромокаем",
  "водонепроницаем",
  "водоотталкива",
  "мембран",
  "нешуршащ",
  "бесшумн",
  "гипоаллерген",
  "антиаллерген",
  "антибактериальн",
  "антиклещ",
  "антистатич",
  "терморегул",
  "охлаждающ",
  "несминаем",
  "немнущ",
];
/** Свойство не утверждают, а оговаривают: «в описании этого нет», «уточню». */
const HEDGE_RE =
  /(?:^|[^а-яё])нет(?:[^а-яё]|$)|не указ|не знаю|неизвестн|уточн|не могу (?:сказать|подтвердить)|не подтвержд/i;

/** Свойства из ответа, которых нет ни в прайсе, ни в базе знаний (evidence). */
export function unsupportedProperties(text: string, evidence: string): string[] {
  const data = evidence.toLowerCase();
  const out = new Set<string>();
  for (const sentence of text.toLowerCase().split(/(?<=[.!?\n])/)) {
    if (HEDGE_RE.test(sentence)) continue;
    for (const stem of PROPERTY_STEMS) {
      const at = sentence.indexOf(stem);
      if (at < 0 || data.includes(stem)) continue;
      out.add(/^[а-яё-]+/.exec(sentence.slice(at))?.[0] ?? stem);
    }
  }
  return [...out];
}

/** Высота матраса из слов покупателя: «160*200*25», «высота 25 см». */
export function mattressHeightIn(text: string): number | null {
  const said =
    /\d{2,3}\s*[xх×*]\s*\d{2,3}\s*[xх×*]\s*(\d{1,2})(?!\d)/i.exec(text) ??
    /высот\S*\s*(?:матрас\S*\s*)?[-—:]?\s*(\d{1,2})\s*см/i.exec(text) ??
    /(\d{1,2})\s*см\s*(?:в\s*)?высот/i.exec(text);
  const height = said ? Number(said[1]) : NaN;
  return height >= 5 && height <= 50 ? height : null;
}

/** Ответ сам говорит, что по высоте не подойдёт. */
const HEIGHT_WARNING_RE =
  /не подойд|не подход|будет велик|великоват|маловат|свобод|не сядет|рассчитан на/i;

/**
 * Наматрасник не по высоте матраса. 27.09: матрас 160х200х25, а бот предложил
 * FIBERSAN «высота 32-37 см» как подходящий.
 */
export function heightMismatches(text: string, customerText: string): string[] {
  const height = mattressHeightIn(customerText);
  if (height === null) return [];
  const out: string[] = [];
  for (const sentence of text.split(/(?<=[.!?\n])/)) {
    if (HEIGHT_WARNING_RE.test(sentence)) continue;
    const ranges = [
      ...[
        ...sentence.matchAll(
          /высот\S*\s*(?:матрас\S*\s*)?(?:от\s*)?(\d{1,2})\s*(?:[-–—]|до)\s*(\d{1,2})\s*см/gi,
        ),
      ].map((m) => [Number(m[1]), Number(m[2])]),
      ...[...sentence.matchAll(/высот\S*\s*(?:матрас\S*\s*)?до\s*(\d{1,2})\s*см/gi)].map((m) => [
        0,
        Number(m[1]),
      ]),
    ];
    for (const [from, to] of ranges) {
      if (height < from! - 2 || height > to! + 2)
        out.push(`матрас ${height} см, в ответе высота ${from}–${to} см`);
    }
  }
  return out;
}

export type DraftContext = {
  brandCountries?: Map<string, string>;
  brands?: string[];
  /** Названия прайса и статьи базы знаний — чем подтверждается свойство товара. */
  evidence?: string;
  /** Что покупатель писал в этом диалоге — высота матраса для наматрасника. */
  customerText?: string;
  /** В этот ход модель искала по прайсу (search_products). */
  searched?: boolean;
  /** Прошлый ответ бота уже был уточняющим вопросом (не ответ на первое сообщение). */
  askedBefore?: boolean;
  /** Покупатель прислал фото в этот ход. */
  photo?: boolean;
  /** Суммы в тенге из статей базы знаний (ориентир доставки) — не цены позиций. */
  knowledgeAmounts?: ReadonlySet<number>;
  /** Сообщение покупателя, на которое этот ответ. */
  customerNow?: string;
  /** В этот ход модель вызывала send_product_photo. */
  mediaTried?: boolean;
  /** Что о покупателе уже известно: вопрос об этом — переспрос (conversation.ts). */
  known?: V2Profile;
  /** Покупатель в этом или недавнем сообщении прислал вложение, которое не открылось. */
  invisibleAttachment?: boolean;
};

/** Вложение без ссылки так приходит текстом (channels/zernio/message messageAsText). */
export const INVISIBLE_ATTACHMENT_TEXT = "[вложение без ссылки]";
/** Сумма в ответе: «45 000 ₸», «от 15 000», «27 000 тг». */
const MONEY_RE = /\d[\d \u00a0\u202f]*\s?(?:₸|тг|тенге|₽|руб)|(?:от|до)\s+\d/i;
/** «Нет в наличии», «не нашла», «такого нет» — товар объявлен отсутствующим. */
const NOT_FOUND_RE =
  /нет\s+в\s+наличии|нет\s+в\s+продаже|не\s+нашл\p{L}*|не\s+нашёл|не\s+нашлось|не\s+найден\p{L}*|(?:такого|такой|таких)\s+(?:у\s+нас\s+)?нет|нет\s+(?:такого|такой|таких)|отсутству\p{L}*|закончил\p{L}*|не\s+прода[её]м|не\s+продаётся|не\s+продается/iu;
/** «Подскажите/уточните, что именно…» — уточнение без знака вопроса. */
const CLARIFY_IMPERATIVE_RE =
  /(?:подскажите|уточните|напишите|скажите|назовите)[^.!?]{0,40}(?:что\s+именно|какой|какая|какое|какие|какую|что\s+вас|о\s+каком|чем\s+интерес)/iu;
/** «Пришлите скрин или название» — просьба прислать вложение заново. */
const RESEND_RE =
  /(?:пришлите|отправьте|напишите|скиньте|продублируйте)[^.?!]{0,50}(?:скрин|названи|фото|ссылк|ещё\s+раз|еще\s+раз)/iu;

/**
 * Прошлая реплика бота — уточняющий вопрос: в ней «?», и она не ответ на
 * первое сообщение диалога («Здравствуйте. Что подсказать?» — приветствие, а
 * не уточнение).
 */
const COMMENT_MARK = "[комментарий под публикацией]";

export function askedBefore(recent: { role: "customer" | "assistant"; text: string }[]): boolean {
  let i = recent.length - 1;
  while (i >= 0 && recent[i]!.role !== "assistant") i--;
  if (i < 0 || !recent[i]!.text.includes("?")) return false;
  // Комментарий под публикацией — не реплика диалога: ответ на «Здравствуйте»
  // после него — приветствие, а не уточнение (BOVI 15.10).
  return (
    recent.slice(0, i).filter((t) => t.role === "customer" && !t.text.startsWith(COMMENT_MARK))
      .length >= 2
  );
}

export function draftProblems(
  text: string,
  catalog: ConsultantProduct[],
  ctx: DraftContext = {},
): DraftProblem[] {
  const problems: DraftProblem[] = [];
  for (const flag of checkPrices(text, indexFor(catalog), ctx.knowledgeAmounts))
    problems.push({ kind: "price", detail: flag.detail });
  const service = SERVICE_RE.exec(text);
  if (service) problems.push({ kind: "service", detail: service[0].trim() });
  const questions = (text.match(/\?/g) ?? []).length;
  if (questions > 1) problems.push({ kind: "questions", detail: String(questions) });
  if (INFORMAL_RE.test(text)) problems.push({ kind: "address", detail: "" });
  if (BERU_RE.test(text)) problems.push({ kind: "persona", detail: "" });
  if (PROMISE_RE.test(text)) problems.push({ kind: "promise", detail: "" });
  if (/бюджет[^.?]*\?/i.test(text)) problems.push({ kind: "budget", detail: "" });
  const ads = [...new Set((text.match(AD_WORDS_RE) ?? []).map((w) => w.toLowerCase()))];
  if (ads.length) problems.push({ kind: "ads", detail: ads.join(", ") });
  if (text.trim().length > DRAFT_MAX_CHARS)
    problems.push({ kind: "length", detail: String(text.trim().length) });
  const wrongCountry = countryMistakes(text, ctx.brandCountries ?? new Map());
  if (wrongCountry.length) problems.push({ kind: "country", detail: wrongCountry.join("; ") });
  const cyrillic = cyrillicBrands(text, ctx.brands ?? []);
  if (cyrillic.length) problems.push({ kind: "latin", detail: cyrillic.join("; ") });
  const properties = ctx.evidence ? unsupportedProperties(text, ctx.evidence) : [];
  if (properties.length) problems.push({ kind: "property", detail: properties.join(", ") });
  const heights = ctx.customerText ? heightMismatches(text, ctx.customerText) : [];
  if (heights.length) problems.push({ kind: "height", detail: heights.join("; ") });
  // Два уточнения подряд или фото без поиска: правило промпта, которое модель
  // нарушала (BOVI 12.10: четыре вопроса подряд, ни одного поиска и цены).
  if (!ctx.searched && (ctx.askedBefore || ctx.photo) && text.includes("?"))
    problems.push({ kind: "clarify", detail: ctx.photo ? "photo" : "again" });
  // Затягивание с фото: модель требует размер/цвет перед отправкой фото («тогда пришлю фото»,
  // «подскажите размер — пришлю фото»). Фото не зависит от размера.
  if (
    /(?:тогда\s+)?(?:пришлю|отправлю)\s+фото|(?:пришлю|отправлю)\s+фото\s+нужного|(?:подскажите|уточните|назовите)[^.?!]*размер[^.?!]*(?:фото|видео)|(?:фото|видео)[^.?!]*(?:когда|если|после\s+того\s+как)[^.?!]*(?:размер|цвет)/i.test(
      text,
    )
  ) {
    problems.push({
      kind: "photo_stall",
      detail:
        "Не требуйте размер и не обещайте «тогда пришлю фото» — фото не зависит от размера. Вызовите send_product_photo (любой размер модели) или handoff_to_manager (photo), если фото нет.",
    });
  }
  const customer = ctx.customerNow ?? "";
  // Уточнение без знака вопроса — тоже вопрос: «Подскажите, что именно вас
  // интересует - тогда назову точную цену.» (живой прогон 19.12, be53a537).
  const asks = text.includes("?") || CLARIFY_IMPERATIVE_RE.test(text);
  // Покупатель закрыл разговор («спасибо», «ок», «подумаю») — одна фраза без
  // вопроса: в 103 из 267 диалогов BOVI с вопросами покупатель ушёл, не
  // ответив на вопрос бота.
  if (asks && customerSignedOff(customer)) problems.push({ kind: "signed_off", detail: "" });
  // Переспрос: «Какой размер нужен?», когда покупатель уже написал «160х200».
  const known = asks ? asksKnown(text, ctx.known) : [];
  if (known.length) problems.push({ kind: "asks_known", detail: known.join("; ") });
  // Спросили цену, а в ответе вопрос и ни одной суммы: «Какой размер?» вместо
  // «50х100 — 15 000 ₸, 70х140 — 30 000 ₸».
  if (asks && priceAsked(customer) && !MONEY_RE.test(text) && !ctx.photo)
    problems.push({ kind: "price_first", detail: "" });
  // Проверка идёт, только когда менеджера не звали: сигнал покупки или опт
  // без передачи — горячий покупатель остаётся с ботом.
  if (wholesaleSignal(customer)) problems.push({ kind: "wholesale", detail: "" });
  else if (buySignal(customer)) problems.push({ kind: "purchase", detail: "" });
  if (NOT_FOUND_RE.test(text)) problems.push({ kind: "not_found", detail: "" });
  if (mediaAsked(customer) && !ctx.mediaTried && !ctx.photo)
    problems.push({ kind: "media", detail: "" });
  if (
    (ctx.invisibleAttachment || customer.includes(INVISIBLE_ATTACHMENT_TEXT)) &&
    RESEND_RE.test(text)
  )
    problems.push({ kind: "attachment", detail: "" });
  return problems;
}

/** Пометка модели: что не так с черновиком. Покупатель её не видит. */
export function draftFixNote(problems: DraftProblem[]): string {
  const lines = problems.map((p) => {
    switch (p.kind) {
      case "price":
        return `• Цена не той позиции: ${p.detail}. Возьмите цену из выдачи поиска.`;
      case "service":
        return `• «${p.detail}» — служебное, покупателю об этом не пишут.`;
      case "questions":
        return "• В ответе больше одного вопроса — оставьте один.";
      case "address":
        return "• К покупателю — на «вы», без «привет».";
      case "persona":
        return "• «Беру» — слово покупателя, от себя его не пишите.";
      case "budget":
        return "• Бюджет не спрашивайте — спросите, что важно в товаре (размер, цвет, для чего).";
      case "ads":
        return `• Оценки (${p.detail}) уберите: покупателю нужны факты — страна, состав, плотность, уход.`;
      case "length":
        return `• Ответ длинный (${p.detail} знаков): оставьте главное, одно-три предложения.`;
      case "country":
        return `• Страна марки не та: ${p.detail}. Страну берите из списка марок в промпте; марки, которой там нет, страну не называйте.`;
      case "latin":
        return `• Марку пишите латиницей, как в прайсе: ${p.detail}.`;
      case "property":
        return `• «${p.detail}» — этого нет ни в прайсе, ни в базе знаний. Не утверждайте: скажите, что в описании позиции этого не указано.`;
      case "height":
        return `• Не та высота: ${p.detail}. Скажите, что эта позиция на другую высоту матраса, и как подходящую не предлагайте.`;
      case "clarify":
        return p.detail === "photo"
          ? "• Покупатель прислал фото, а вы только переспрашиваете. Если речь о товаре — поймите по фото вид вещи, цвет и узор, найдите похожее поиском (search_products) и назовите 1–3 варианта с ценами; уточнить можно одним вопросом после. Не нашлось — так и скажите."
          : "• Вы уже задавали уточняющий вопрос, это было бы второе подряд. Если речь о товаре — найдите поиском (search_products) по тому, что уже известно (вид вещи, цвет, размер), и назовите 1–3 варианта с ценами; уточнить можно одним вопросом после. Не нашлось — так и скажите. Если вопрос не о товаре (оплата, доставка) — оставьте свой ответ как есть.";
      case "promise":
        return "• Вы обещаете покупателю менеджера, но не вызвали handoff_to_manager. Нужен менеджер — вызовите его с причиной; не нужен — не обещайте.";
      case "photo_stall":
        return `• ${p.detail}`;
      case "asks_known":
        return `• Покупатель это уже сказал: ${p.detail}. Не переспрашивайте — подберите по известному или задайте другой вопрос, если он нужен.`;
      case "signed_off":
        return "• Покупатель закрыл разговор («спасибо», «ок», «подумаю»). Ответьте одной короткой фразой без вопроса, например «Пожалуйста. Будут вопросы — пишите.»";
      case "price_first":
        return "• Покупатель спросил цену, а в ответе вопрос и ни одной цены. Найдите товар поиском (search_products) по тому, что уже известно, и назовите цены сразу: все размеры или комплект одним сообщением, или «от … до … ₸». Уточнить можно одним вопросом после цены. Если по разговору не понятно, о каком товаре речь, — назовите цены «от … ₸» двух-трёх ходовых видов из прайса (например, постельное бельё и полотенца) и одним вопросом спросите, что смотрят.";
      case "purchase":
        return "• Покупатель готов купить (хочет заказать, берёт, спрашивает, как оплатить, просит посчитать). Вызовите handoff_to_manager (purchase) сейчас, в summary — что и в каком размере берёт. Покупателю одной фразой: менеджер напишет здесь, и в этом же сообщении попросите телефон и город доставки или самовывоз. Не переспрашивайте модель, если она понятна из разговора. Если это жалоба на уже сделанный заказ — handoff_to_manager (complaint).";
      case "wholesale":
        return "• Покупка для дела или предложение магазину (опт, магазин, гостиница, сотрудничество). Вызовите handoff_to_manager (wholesale) сейчас, не переспрашивайте «что и сколько»: если покупатель этого не сказал, попросите написать в том же сообщении, что условия пришлёт менеджер.";
      case "not_found":
        return "• Вы пишете, что товара нет. В выгрузке магазина бывает не всё. Если покупатель спрашивал конкретный товар, вызовите handoff_to_manager (no_answer), в summary — что именно он ищет, и напишите «Уточню наличие у менеджера, она напишет вам здесь». Похожий товар вместо названного не предлагайте. Если нет только размера или цвета, а другие у этой модели есть, — назовите, какие есть.";
      case "media":
        return "• Покупатель просит фото или видео. Вызовите send_product_photo для модели, о которой разговор; если фото нет (found: false) — handoff_to_manager (photo) и одной фразой, что фото пришлёт менеджер.";
      case "attachment":
        return "• Вложение покупателя не открылось, а вы просите прислать его заново. Не просите: если по разговору понятно, о каком товаре речь, ответьте о нём; иначе вызовите handoff_to_manager (photo), в summary — что покупатель прислал вложение, которое не открылось, и напишите, что менеджер посмотрит его и ответит здесь.";
    }
  });
  return `[Черновик не отправлен:\n${lines.join("\n")}\nНапишите ответ целиком заново с этими исправлениями — покупатель увидит только новый вариант. Пишите только сам ответ покупателю: без пояснений к этой пометке и без рассуждений о покупателе.]`;
}
