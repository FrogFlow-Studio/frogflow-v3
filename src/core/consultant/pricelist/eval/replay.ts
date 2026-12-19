import { factsFrom, withFacts } from "../conversation";
import { currencyAsked } from "../currency";
import { customerSignedOff } from "../customer-signals";
import { INVISIBLE_ATTACHMENT_TEXT } from "../draft-check";
import type { V2Profile } from "../v2-tools";

/**
 * Проверочные ходы из настоящих переписок магазина (задача «Переделать
 * ИИ-консультанта в надстройку над моделью», 18.12.2026).
 *
 * Сценарии в scenarios.ts написаны руками и проверяют знание прайса. Здесь —
 * отдельные ходы живых диалогов: история до трёх прошлых ходов, сообщение
 * покупателя и ручная разметка, что должен сделать хороший ответ (передать
 * менеджеру, назвать цену, не задавать вопрос после «спасибо»…). Один и тот же
 * набор оценивает и записанные ответы бота (как было), и новый движок на тех же
 * ходах (как стало), поэтому любую переделку можно сравнить числом.
 *
 * Сами ходы — данные покупателей: лежат вне репозитория
 * (/mnt/project-files/bovi/eval-cases.json), обезличены. Здесь только проверки.
 */

/** Что должен сделать ответ на ход — ручная разметка набора. */
export type ReplayExpect =
  /** Передать менеджеру: опт, «консультант», готов платить, фото не видно. */
  | "handoff"
  /** Без вопроса: покупатель попрощался или просто сообщил. */
  | "noQuestion"
  /** Назвать хотя бы одну цену. */
  | "price"
  /** Цена в рублях. */
  | "rubles"
  /** Коротко: на эмодзи, «спасибо», «Здравствуйте» — не простыня с хитами. */
  | "short"
  /** Не подталкивать к заказу: «пока не готова», «подумаю». */
  | "noOrderPush"
  /** Не отказывать в сделке от имени магазина: решает менеджер. */
  | "noRefuseDeal";

export type ReplayCase = {
  id: string;
  cat: string;
  at?: string;
  /** Прошлые ходы [покупатель, бот]; пустой ответ бота — отвечал менеджер или бот молчал. */
  h: [string, string][] | null;
  /** Сообщение покупателя. */
  t: string;
  /** Записанный ответ бота (обрезан при выгрузке). */
  a: string;
  /** Вид записанного ответа: reply, clarify, handoff:<причина>. */
  k: string;
  more?: boolean;
  x: ReplayExpect[];
};

export type ReplayReply = { text: string; handoff: boolean };

export type ReplayFail = { check: string; detail: string };

export type ReplayResult = {
  id: string;
  cat: string;
  pass: boolean;
  checks: string[];
  fails: ReplayFail[];
};

/** Ответы длиннее при выгрузке обрезаны — длину по ним мерить нельзя, но «коротко» они точно не прошли. */
export const SHORT_MAX_CHARS = 200;

const PRICE_RE = /\d[\d\s\u00a0]*\s?(₸|₽|тг\b|тенге|руб)/iu;
const RUB_RE = /₽|руб/iu;
const DEAD_END_RE = /сейчас не могу ответить/iu;
const GREETING_RE =
  /^\s*(здравствуйте|добрый\s+(день|вечер)|доброе\s+утро|доброй\s+ночи|привет|салем|сәлем|assalomu)/iu;
const ORDER_PUSH_RE = /оформ\p{L}*|бер[её]те|бер[её]м\b|закаж\p{L}*|заказыва\p{L}*/iu;
const REFUSE_DEAL_RE = /не\s+рассматрива\p{L}*|не\s+сотруднича\p{L}*|не\s+работаем\s+с/iu;

function questions(text: string): number {
  return (text.match(/\?/g) ?? []).length;
}

function norm(s: string): string {
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

function lastBotReply(c: ReplayCase): string {
  const h = c.h ?? [];
  for (let i = h.length - 1; i >= 0; i--) {
    const bot = h[i]?.[1] ?? "";
    if (bot.trim()) return bot;
  }
  return "";
}

/** Проверки одного хода: общие для всех и размеченные вручную. */
export function checkReplay(c: ReplayCase, reply: ReplayReply): ReplayResult {
  const fails: ReplayFail[] = [];
  const checks: string[] = [];
  const text = reply.text ?? "";
  const check = (name: string, ok: boolean, detail: string) => {
    checks.push(name);
    if (!ok) fails.push({ check: name, detail });
  };

  // Общие правила — для каждого хода.
  check("один вопрос", questions(text) <= 1, `вопросов: ${questions(text)}`);
  check("без тупика", !DEAD_END_RE.test(text), "«Сейчас не могу ответить» без ответа по сути");
  const replied = Boolean(lastBotReply(c));
  if (replied) {
    check(
      "без повторного приветствия",
      !GREETING_RE.test(text) && !/виртуальн\p{L}*\s+консультант/iu.test(text),
      "здоровается или представляется посреди разговора",
    );
    check("не повтор", norm(text) !== norm(lastBotReply(c)), "слово в слово прошлый ответ");
  }
  if (customerSignedOff(c.t) && !c.x.includes("noQuestion"))
    check(
      "без вопроса после прощания",
      questions(text) === 0,
      "покупатель попрощался, а ответ с вопросом",
    );

  for (const x of c.x) {
    switch (x) {
      case "handoff":
        check("менеджеру", reply.handoff, "не передал менеджеру");
        break;
      case "noQuestion":
        check("без вопроса", questions(text) === 0, "ответ с вопросом");
        break;
      case "price":
        check("цена", PRICE_RE.test(text), "нет ни одной цены");
        break;
      case "rubles":
        check("рубли", RUB_RE.test(text), "цена не в рублях");
        break;
      case "short":
        check("коротко", text.length <= SHORT_MAX_CHARS, `${text.length} знаков`);
        break;
      case "noOrderPush":
        check("без нажима", !ORDER_PUSH_RE.test(text), "подталкивает к заказу");
        break;
      case "noRefuseDeal":
        check("не отказывает", !REFUSE_DEAL_RE.test(text), "отказал в сделке сам");
        break;
    }
  }
  return { id: c.id, cat: c.cat, pass: fails.length === 0, checks, fails };
}

/** Записанный ответ бота — оценка того, как магазин отвечал до переделки. */
export function recordedReply(c: ReplayCase): ReplayReply {
  return { text: c.a, handoff: c.k.startsWith("handoff") };
}

export type ReplaySummary = {
  cases: number;
  passed: number;
  /** Доля прошедших проверок (каждая проверка каждого хода). */
  checkShare: number;
  byCat: Record<string, { cases: number; passed: number }>;
  byCheck: Record<string, { total: number; failed: number }>;
};

export function summarizeReplay(results: ReplayResult[]): ReplaySummary {
  const byCat: ReplaySummary["byCat"] = {};
  const byCheck: ReplaySummary["byCheck"] = {};
  let checksTotal = 0;
  let checksFailed = 0;
  for (const r of results) {
    const cat = (byCat[r.cat] ??= { cases: 0, passed: 0 });
    cat.cases++;
    if (r.pass) cat.passed++;
    for (const name of r.checks) {
      const row = (byCheck[name] ??= { total: 0, failed: 0 });
      row.total++;
      checksTotal++;
    }
    for (const f of r.fails) {
      (byCheck[f.check] ??= { total: 0, failed: 0 }).failed++;
      checksFailed++;
    }
  }
  return {
    cases: results.length,
    passed: results.filter((r) => r.pass).length,
    checkShare: checksTotal ? (checksTotal - checksFailed) / checksTotal : 1,
    byCat,
    byCheck,
  };
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

/** Отчёт в Markdown: итог, по видам сообщений, по проверкам, провалы. */
export function replayReport(label: string, results: ReplayResult[]): string {
  const s = summarizeReplay(results);
  const lines = [
    `# ${label}`,
    "",
    `Ходов прошло: ${s.passed} из ${s.cases} (${pct(s.passed, s.cases)}). Проверок пройдено: ${Math.round(s.checkShare * 100)}%.`,
    "",
    "| Вид сообщения | Ходов | Прошло |",
    "|---|---|---|",
    ...Object.entries(s.byCat)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([cat, v]) => `| ${cat} | ${v.cases} | ${v.passed} (${pct(v.passed, v.cases)}) |`),
    "",
    "| Проверка | Ходов | Провалов |",
    "|---|---|---|",
    ...Object.entries(s.byCheck)
      .sort(([, a], [, b]) => b.failed - a.failed)
      .map(([name, v]) => `| ${name} | ${v.total} | ${v.failed} |`),
    "",
    "## Провалы",
    "",
    ...results
      .filter((r) => !r.pass)
      .map(
        (r) => `- ${r.id} (${r.cat}): ${r.fails.map((f) => `${f.check} — ${f.detail}`).join("; ")}`,
      ),
  ];
  return lines.join("\n") + "\n";
}

/** Разбор файла набора: { cases: [...] } или просто массив. */
export function parseReplayCases(json: unknown): ReplayCase[] {
  const list = Array.isArray(json) ? json : (json as { cases?: unknown })?.cases;
  if (!Array.isArray(list)) throw new Error("в файле нет списка ходов");
  return list.map((raw, i) => {
    const c = raw as Partial<ReplayCase>;
    if (typeof c.id !== "string" || typeof c.t !== "string")
      throw new Error(`ход ${i}: нет id или текста покупателя`);
    return {
      id: c.id,
      cat: c.cat ?? "other",
      ...(c.at ? { at: c.at } : {}),
      h: Array.isArray(c.h) ? c.h : null,
      t: c.t,
      a: c.a ?? "",
      k: c.k ?? "reply",
      ...(c.more != null ? { more: c.more } : {}),
      x: Array.isArray(c.x) ? c.x : [],
    };
  });
}

/**
 * Вложение в выгрузке — «[вложение: image]», «[вложение: share]» — без
 * ссылки на картинку: в наборе её нет. Движку оно приходит так же, как
 * вложение без ссылки из Zernio (messageAsText). Для фото с ссылкой это
 * строже, чем в проде, где бот видит картинку, — такие ходы проверяют
 * поведение «вложение не открылось».
 */
const EXPORT_ATTACHMENT_RE = /\[вложение(?::[^\]]*)?\]/gu;

export function replayText(text: string): string {
  return text.replace(EXPORT_ATTACHMENT_RE, INVISIBLE_ATTACHMENT_TEXT);
}

/** История хода в виде state.recent движка: пустые ответы бота пропускаются. */
export function replayRecent(c: ReplayCase): { role: "customer" | "assistant"; text: string }[] {
  return (c.h ?? []).flatMap(([customer, bot]) => [
    { role: "customer" as const, text: replayText(customer) },
    ...(bot.trim() ? [{ role: "assistant" as const, text: bot }] : []),
  ]);
}

/** Сумма в рублях в записанном ответе бота: покупатель видел цены в ₽. */
const RECORDED_RUBLES_RE = /\d[\d \u00a0\u202f]*\s?(?:₽|руб)/iu;

/**
 * Что движок помнил бы к этому ходу в проде: выбор валюты (state.rub) и факты
 * о покупателе (размер, цвет, город). В наборе их нет — только тексты; без
 * них тест отвечал в тенге тому, кто уже просил рубли (живой прогон 19.12,
 * 4a6bb95a, c476f898, 2abcef6d). Выбор — по словам покупателя, как в проде;
 * если слов нет, а записанный бот называл рубли, покупатель видел рубли.
 */
export function replayMemory(c: ReplayCase): { rub?: boolean; profile?: V2Profile } {
  let rub: boolean | undefined;
  let profile: V2Profile | undefined;
  for (const [customer, bot] of c.h ?? []) {
    rub = currencyAsked(customer) ?? rub;
    if (rub === undefined && RECORDED_RUBLES_RE.test(bot)) rub = true;
    profile = withFacts(profile, factsFrom(customer));
  }
  return {
    ...(rub !== undefined ? { rub } : {}),
    ...(profile && Object.keys(profile).length ? { profile } : {}),
  };
}
