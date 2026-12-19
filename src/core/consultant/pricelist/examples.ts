/**
 * Примеры живых менеджеров для консультанта по прайсу (этап 4 переделки, 19.12).
 *
 * Модель отвечала правильно, но длинно и не в тоне магазина: как пишет
 * менеджер BOVI, она не видела (проверочный набор 18.12: на эмодзи и короткие
 * реплики — 3 из 8). Здесь банк пар «покупатель написал → менеджер ответил»:
 * он собирается из выгрузки переписки Zernio (scripts/zernio-export-dialogs.mjs,
 * её запускает владелец своим ключом), обезличивается и попадает в работу
 * только после одобрения каждой пары. К ходу подбираются 2–3 похожих пары по
 * словам и идут модели пометкой — как образец тона и длины, не как факты.
 *
 * Модуль без импортов: его же запускает scripts/consultant-examples.ts.
 */

/** Одна строка выгрузки Zernio (JSON Lines). */
export type ExportLine = {
  dialog: number;
  at: string | null;
  who: "customer" | "manager" | "bot" | "scenario";
  text: string;
  attachments?: string[];
};

/** Пара из банка: что написал покупатель и что ответил менеджер. */
export type ManagerExample = {
  id: string;
  q: string;
  a: string;
  /** Пара в работе только после одобрения владельцем. */
  approved: boolean;
};

export type ExampleBank = { version: 1; examples: ManagerExample[] };

/** Ключ app_settings магазина, где лежит банк (рядом с прайсом consultant_catalog_json). */
export const EXAMPLES_KEY = "consultant_examples_json";

const Q_MAX = 300;
const A_MIN = 4;
const A_MAX = 400;

/**
 * Имя покупателя в обращении: «Айгерим, здравствуйте», «Здравствуйте, Дана!».
 * Выгрузка уже заменила телефоны, ники, почту и ссылки — имена в тексте
 * остаются, их убираем здесь.
 */
const GREETING_RE =
  /^(?:здравствуйте|здравствуй|добрый|доброе|привет|спасибо|хорошо|конечно|да|нет|сәлеметсіз|салем|рахмет|hello|hi|thanks|salom|rahmat)$/iu;
const LEAD_NAME = /^(\p{Lu}\p{Ll}{2,15}),\s*/u;
const GREETING_THEN_NAME =
  /((?:[Зз]дравствуйте|[Дд]обрый\s+(?:день|вечер)|[Дд]оброе\s+утро|[Пп]ривет|[Сс]әлеметсіз\s+бе|[Сс]алем|[Hh]ello|[Hh]i|[Ss]alom))(?:,[ \t]*|[ \t]+)(\p{Lu}\p{Ll}{2,15})(?=[!.,]|[ \t]*$)/gmu;

/** Обычные первые слова ответа менеджера — не имена. */
const COMMON_LEAD = new Set([
  "отлично",
  "сейчас",
  "понятно",
  "пожалуйста",
  "хорошо",
  "конечно",
  "спасибо",
  "извините",
  "простите",
  "вот",
  "так",
  "итак",
  "уважаемый",
  "уважаемая",
  "супер",
  "верно",
  "точно",
  "увы",
  "здорово",
  "замечательно",
  "прекрасно",
  "ладно",
  "отличный",
  "есть",
  "нету",
  "минутку",
  "секунду",
  "смотрите",
  "подскажите",
  "скажите",
  "напишите",
  "можно",
  "нужно",
  "надо",
  "если",
  "тогда",
  "кстати",
  "также",
  "ещё",
  "еще",
  "сегодня",
  "завтра",
  "кешіріңіз",
  "жақсы",
  "иә",
  "great",
  "sure",
  "okay",
  "sorry",
  "please",
  "yes",
  "well",
  "yaxshi",
  "albatta",
  "kechirasiz",
]);

/** Приветствие сразу после обращения: «Айгерим, здравствуйте» — первое слово точно имя. */
const GREETING_AHEAD =
  /^(?:здравствуйте|добрый|доброе|привет|сәлеметсіз|салем|hello|hi|salom)(?![\p{L}])/iu;

export function scrubNames(text: string): string {
  const lead = LEAD_NAME.exec(text);
  // Слово впереди — имя, если за ним приветствие или если это не обычное начало
  // ответа: «Отлично, оформляю» и «Пожалуйста, будем рады» остаются как есть.
  const word = lead?.[1] ?? "";
  const isName =
    Boolean(lead) &&
    !GREETING_RE.test(word) &&
    (GREETING_AHEAD.test(text.slice(lead![0].length)) || !COMMON_LEAD.has(word.toLowerCase()));
  const rest = isName ? text.slice(lead![0].length) : text;
  return rest
    .replace(GREETING_THEN_NAME, (all, greet: string, name: string) =>
      GREETING_RE.test(name) ? all : greet,
    )
    .trim();
}

/**
 * Контакты в тексте — метками, как в выгрузке Zernio (scripts/zernio-export-
 * dialogs.mjs): телефоны и номера карт, почта, ссылки, @ники, адреса с номером
 * дома или квартиры. Пары из недельного разбора читаются из Zernio напрямую и
 * без этого несли бы чужие телефоны в подсказку другим покупателям.
 */
export function scrubContacts(text: string): string {
  return (
    text
      .replace(/https?:\/\/\S+|www\.\S+/giu, "[ссылка]")
      .replace(/[\p{L}\d._%+-]+@[\p{L}\d.-]+\.\p{L}{2,}/gu, "[почта]")
      .replace(/(?<![\p{L}\d])@[\p{L}\d._]{2,}/gu, "[ник]")
      // Номер карты: 16 цифр, можно группами по 4.
      .replace(/(?<!\d)(?:\d{4}[\s-]?){3}\d{4}(?!\d)/gu, "[номер карты]")
      // Телефон по форме: +7 или 8, потом 10 цифр (пробелы, скобки, дефисы между ними).
      .replace(
        /(?<![\d\p{L}])(?:\+7|8|7)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?!\d)/gu,
        "[телефон]",
      )
      // Другие длинные номера (телефоны других стран, ИИН): 10+ цифр подряд или
      // группами, если это не сумма («45 000-52 000 ₸»).
      .replace(
        /(?<![\d\p{L}])\+?\d(?:[\s()-]*\d){9,}(?![\d\p{L}])(?!\s*(?:₸|тг|тенге|₽|руб|т(?!\p{L})))/gu,
        "[номер]",
      )
      // Адрес: отдельное слово «ул», «пр», «мкр», «дом», «кв» (с точкой или без) и номер после.
      .replace(
        /(?<!\p{L})(?:ул\.?|улица|пр\.|проспект|мкр\.?|микрорайон|д\.|дом|кв\.?|квартира)(?!\p{L})\s*[\p{L}\d.\- ]{0,30}?\d+\p{L}?(?:\s*,?\s*(?:кв\.?|квартира)\s*\d+)?/giu,
        "[адрес]",
      )
  );
}

function idOf(q: string, a: string): string {
  let h = 2166136261;
  for (const ch of `${q}\u0000${a}`) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * Пары из выгрузки: на каждый ответ менеджера — сообщения покупателя с
 * прошлого исходящего. Ответ бота и сценария Zernio — не образец. Пустые,
 * длинные и повторы отбрасываются; все пары — неодобренные.
 */
export function examplesFromExport(lines: readonly ExportLine[]): ManagerExample[] {
  const out: ManagerExample[] = [];
  const seen = new Set<string>();
  const byDialog = new Map<number, ExportLine[]>();
  for (const l of lines) {
    if (!l || typeof l.dialog !== "number") continue;
    const list = byDialog.get(l.dialog) ?? [];
    list.push(l);
    byDialog.set(l.dialog, list);
  }
  for (const list of byDialog.values()) {
    let asked: string[] = [];
    for (const l of list) {
      const text = (l.text ?? "").trim();
      if (l.who === "customer") {
        if (text) asked.push(text);
        continue;
      }
      if (l.who === "manager" && asked.length) {
        const q = scrubContacts(scrubNames(asked.join("\n"))).slice(-Q_MAX);
        const a = scrubContacts(scrubNames(text));
        const key = `${norm(q)}|${norm(a)}`;
        if (q && a.length >= A_MIN && a.length <= A_MAX && !seen.has(key)) {
          seen.add(key);
          out.push({ id: idOf(q, a), q, a, approved: false });
        }
      }
      asked = [];
    }
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Основы слов: 3+ буквы, первые 5 букв — «полотенца» и «полотенце» совпадают. */
function stems(text: string): Set<string> {
  const words = text.toLowerCase().match(/\p{L}{3,}/gu) ?? [];
  return new Set(words.map((w) => w.slice(0, 5)));
}

/** Слова, которые есть почти в каждом сообщении, — по ним не подбираем. */
const COMMON = new Set(
  [
    "здрав",
    "добры",
    "спаси",
    "пожал",
    "подск",
    "можно",
    "скажи",
    "есть",
    "сколь",
    "салем",
    "рахме",
    "hello",
    "thank",
    "pleas",
  ].map((s) => s.slice(0, 5)),
);

/**
 * 2–3 одобренные пары, похожие на сообщение покупателя. Похожесть — общие
 * основы слов (без самых частых); для эмодзи и коротких реплик — такие же
 * короткие вопросы банка.
 */
export function pickExamples(
  text: string,
  bank: readonly ManagerExample[] | undefined,
  k = 3,
): ManagerExample[] {
  const approved = (bank ?? []).filter((e) => e.approved);
  if (approved.length === 0) return [];
  const own = [...stems(text)].filter((s) => !COMMON.has(s));
  if (own.length === 0) {
    // Эмодзи, «+», «ок» — образец короткого ответа на короткую реплику.
    const short = text.trim().length <= 3;
    return short
      ? approved.filter((e) => e.q.trim().length <= 3 && !/\p{L}{2,}/u.test(e.q)).slice(0, k)
      : [];
  }
  const scored = approved
    .map((e) => {
      const theirs = stems(e.q);
      const hit = own.filter((s) => theirs.has(s)).length;
      return { e, score: hit / Math.sqrt(Math.max(theirs.size, 1)) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.e.id.localeCompare(b.e.id));
  return scored.slice(0, k).map((x) => x.e);
}

/** Пометка модели с примерами: тон и длина, не факты. */
export function examplesNote(examples: readonly ManagerExample[]): string | null {
  if (examples.length === 0) return null;
  const pairs = examples.map((e) => `Покупатель: «${e.q}»\nМенеджер: «${e.a}»`).join("\n\n");
  return `[Так живой менеджер магазина отвечал на похожие сообщения — образец тона и длины, покупатель этого не видит. Цены, наличие и сроки в примерах могли устареть: берите их только из поиска и базы знаний.\n${pairs}]`;
}

/** Банк из app_settings; битый или чужой формат — пустой банк. */
export function parseExampleBank(raw: string | null | undefined): ManagerExample[] {
  if (!raw) return [];
  try {
    const json = JSON.parse(raw) as Partial<ExampleBank> | null;
    const list = Array.isArray(json?.examples) ? json.examples : [];
    return list.filter(
      (e): e is ManagerExample =>
        Boolean(e) &&
        typeof e.id === "string" &&
        typeof e.q === "string" &&
        typeof e.a === "string" &&
        typeof e.approved === "boolean",
    );
  } catch {
    return [];
  }
}

/** Сколько пар держит банк: больше — уходят самые старые неодобренные. */
export const EXAMPLES_CAP = 300;

/**
 * Новые пары — в банк неодобренными. Одобренные и уже лежащие (по id) не
 * трогаются; сверх EXAMPLES_CAP уходят самые старые неодобренные.
 */
export function mergeExamples(
  bank: readonly ManagerExample[],
  fresh: readonly ManagerExample[],
  cap = EXAMPLES_CAP,
): { bank: ManagerExample[]; added: number } {
  const have = new Set(bank.map((e) => e.id));
  const add = fresh.filter((e) => !have.has(e.id)).map((e) => ({ ...e, approved: false }));
  let next = [...bank, ...add];
  let extra = next.length - cap;
  if (extra > 0) next = next.filter((e) => (extra > 0 && !e.approved ? (extra--, false) : true));
  const kept = new Set(next.map((e) => e.id));
  return { bank: next, added: add.filter((e) => kept.has(e.id)).length };
}

/** Решение владельца по паре: одобрить, снять одобрение или удалить. */
export function decideExample(
  bank: readonly ManagerExample[],
  id: string,
  action: "approve" | "unapprove" | "delete",
): ManagerExample[] | null {
  if (!bank.some((e) => e.id === id)) return null;
  if (action === "delete") return bank.filter((e) => e.id !== id);
  return bank.map((e) => (e.id === id ? { ...e, approved: action === "approve" } : e));
}

export const serializeBank = (examples: ManagerExample[]): string =>
  JSON.stringify({ version: 1, examples } satisfies ExampleBank);
