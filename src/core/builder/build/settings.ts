import type {
  BotSpec,
  Condition,
  FieldType,
  Lang,
  LocalText,
  Media,
  Menu,
  Step,
  Table,
} from "../spec";
import { setMedia, setPlaceName, type CardItem } from "./media";
import { filledByBot, freeId, prune, setLink, stepOrder, tidyPayments } from "./edit";
import { everyLang } from "./screen";
import { changeable, findable, newField } from "./columns";
import { LIMITS } from "./limits";
import { starter } from "./starter";
import { answerKey } from "../engine/blocks/web";
import { safeWebhookUrl } from "@/core/crm/safe-url";
import {
  GIFT_FIELDS,
  giftTable,
  PROMO_FIELDS,
  promoTable,
  readTips,
  readWays,
  syncCurrency,
  type Way,
} from "./pay";
import { ACQUIRER_KEYS, STARS_MONTHLY_MAX } from "../spec/acquirers";
import { ASK_INPUTS } from "../spec/schema";
import { MAX_PHOTOS, type AskInput, type AskStep } from "../spec/answers";
import { breaksOf, daysOffOf } from "../spec/calendar";
import { stepsBefore, stepVars, varsBefore, type VarInfo } from "./vars";

/**
 * Настройки шага, которые владелец меняет руками. Описание настройки — данные: экран рисует поле
 * по её виду, а не знает про каждый блок. Чистые функции, как в screen.ts: null — так нельзя.
 */
export type Setting = {
  /** Что меняем: ключ для setSetting и для подписи на экране. */
  key: string;
  /** Подпись из описания бота (столбец таблицы); иначе словарь экрана по key. */
  label?: LocalText;
} & (
  | { kind: "number"; value: number | null; min: number; max: number; fallback?: number }
  | { kind: "bool"; value: boolean }
  | { kind: "time"; value: string }
  | { kind: "days"; value: number[] }
  /** Строка, куда можно вставить ответы клиента. */
  | { kind: "line"; value: string; vars: VarInfo[] }
  /** Текст на языках бота. usual — его можно не писать, тогда блок скажет своё. */
  | { kind: "text"; value: LocalText; vars: VarInfo[]; usual: boolean }
  | { kind: "amount"; value: string | number; vars: VarInfo[] }
  | { kind: "select"; value: string; options: string[]; of: SelectOf; table?: string }
  | { kind: "columns"; value: string[]; table: string }
  /** Что записать в столбцы найденной строки. */
  | { kind: "cells"; value: Record<string, string>; table: string; vars: VarInfo[] }
  | { kind: "url"; value: string }
  /** Файл, альбом, свои карточки, точка на карте: у каждого своё поле (build/media.ts). */
  | { kind: "media"; value: Media | null }
  | { kind: "cards"; value: CardItem[] }
  | { kind: "place"; value: { lat: number; lng: number } }
  /** Обычная строка без ответов клиента. */
  | { kind: "plain"; value: string; mode?: "tel" }
  /** Способы получить заказ: подпись, цена, адрес. */
  | { kind: "ways"; value: Way[] }
  /** Длинный текст на одном языке. */
  | { kind: "long"; value: string; max: number }
  /** Какие таблицы владельца видны. */
  | { kind: "tables"; value: string[]; options: string[] }
  /** Что отправить в чужой сервис: название поля и значение. */
  | { kind: "pairs"; value: Pair[]; vars: VarInfo[] }
);
export interface Pair {
  name: string;
  value: string;
}
export const MAX_PAIRS = 30;
const MAX_RETURNS = 10;
/** Сколько сведений владельца и таблиц читает ИИ: столько же принимает блок. */
const FACTS_MAX = 20_000;
const AI_TABLES = 10;

/** Из чего выбирают: экран подписывает варианты по-своему. */
export type SelectOf =
  "input" | "table" | "column" | "currency" | "var" | "option" | "scale" | "row" | "way";

type Params = Record<string, unknown>;

const put = (spec: BotSpec, id: string, step: Step): BotSpec => ({
  ...spec,
  steps: { ...spec.steps, [id]: step },
});

const CURRENCIES = ["KZT", "KGS", "UZS", "RUB", "USD"];
/** Вопрос с вариантами меняется только на другой с вариантами: иначе пропали бы сами варианты. */
const PICKED: readonly string[] = ["choice", "many"];
const inputsFor = (now: string): string[] =>
  PICKED.includes(now) ? [...PICKED] : ASK_INPUTS.filter((x) => !PICKED.includes(x));

/** Границы ответа: у каждого вида свои слова и свои пределы. */
const RANGE: Partial<Record<AskInput, { name: string; from: number; to: number }>> = {
  text: { name: "Chars", from: 1, to: 4000 },
  number: { name: "Number", from: -1_000_000_000, to: 1_000_000_000 },
  date: { name: "Date", from: -36_500, to: 3650 },
  period: { name: "Date", from: -36_500, to: 3650 },
  time: { name: "Time", from: 0, to: 23 },
  many: { name: "Count", from: 1, to: 12 },
  photos: { name: "Count", from: 1, to: MAX_PHOTOS },
};

function askSettings(step: AskStep): Setting[] {
  const range = RANGE[step.input];
  const bool = (key: "own" | "calendar" | "back" | "skip" | "known"): Setting => ({
    key,
    kind: "bool",
    value: step[key] === true,
  });
  const edge = (side: "min" | "max"): Setting[] =>
    range
      ? [
          {
            key: `${side}${range.name}`,
            kind: "number",
            value: step.check?.[side] ?? null,
            min: range.from,
            // Отметить можно не больше, чем вариантов в вопросе.
            max: step.input === "many" ? (step.choices?.length ?? range.to) : range.to,
          },
        ]
      : [];
  return [
    {
      key: "input",
      kind: "select",
      value: step.input,
      options: inputsFor(step.input),
      of: "input",
    },
    ...(step.input === "phone" ? [bool("own")] : []),
    ...(step.input === "date" ? [bool("calendar")] : []),
    ...(step.input === "rating"
      ? [
          {
            key: "scale",
            kind: "select" as const,
            value: String(step.scale ?? 5),
            options: ["5", "10"],
            of: "scale" as const,
          },
        ]
      : []),
    bool("back"),
    bool("skip"),
    ...edge("min"),
    ...edge("max"),
    ...(step.input === "text"
      ? [{ key: "like", kind: "plain" as const, value: step.check?.like ?? "" }]
      : []),
    { key: "error", kind: "text", value: step.error ?? {}, vars: [], usual: true },
    bool("known"),
  ];
}

/** Настройка вопроса; undefined — это не она. */
function setAsk(step: AskStep, key: string, value: SettingValue): AskStep | null | undefined {
  const flag = ["own", "calendar", "back", "skip", "known"].find((k) => k === key) as
    "own" | undefined;
  if (flag) {
    const { [flag]: _, ...bare } = step;
    return value === true ? { ...bare, [flag]: true } : bare;
  }
  if (key === "scale") {
    const { scale: _, ...bare } = step;
    return value === "10" ? { ...bare, scale: 10 } : bare;
  }
  if (key === "error") {
    const { error: _, ...bare } = step;
    return emptyText(local(value)) ? bare : { ...bare, error: local(value) };
  }
  if (key === "input") {
    // Границы, календарь и шкала у другого вида ответа значат другое.
    const { own: _o, calendar: _c, scale: _s, check: _k, ...bare } = step;
    return { ...bare, input: value as AskInput };
  }
  const side = /^(min|max)[A-Z]/.exec(key)?.[1] as "min" | "max" | undefined;
  if (!side && key !== "like") return undefined;
  const { check, ...bare } = step;
  const { [side ?? "like"]: _, ...rest } = check ?? {};
  const like = str(value).trim();
  if (key === "like" && like.length > 40) return null;
  const next = side
    ? value === null
      ? rest
      : { ...rest, [side]: value as number }
    : like
      ? { ...rest, like }
      : rest;
  return Object.keys(next).length ? { ...bare, check: next } : bare;
}

/** Таблицы, которые ведёт владелец: из них бот показывает и продаёт. */
export function ownerTables(spec: BotSpec): string[] {
  const filled = filledByBot(spec);
  return Object.keys(spec.tables).filter((k) => !filled.has(k));
}
const having = (spec: BotSpec, keys: string[], ...fields: string[]) =>
  keys.filter((k) => fields.every((f) => Object.hasOwn(spec.tables[k]!.fields, f)));

const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const num = (v: unknown) => (typeof v === "number" ? v : null);
const local = (v: unknown): LocalText =>
  typeof v === "object" && v !== null ? (v as LocalText) : {};

/** Текст, куда вписывают: и строка на все языки, и отдельный на каждый. */
const localOf = (spec: BotSpec, v: unknown): LocalText =>
  typeof v === "string" ? everyLang(spec, v) : local(v);

export function stepSettings(spec: BotSpec, id: string): Setting[] {
  const step = spec.steps[id];
  if (!step) return [];
  const vars = varsBefore(spec, id);
  const texts = vars.filter((v) => v.kind !== "photo");
  const numbers = vars.filter((v) => v.kind === "number");
  switch (step.type) {
    case "message":
      return [
        { key: "media", kind: "media", value: step.media ?? null },
        ...(step.buttons?.length
          ? [{ key: "replace", kind: "bool" as const, value: step.replace === true }]
          : []),
        { key: "typing", kind: "number", value: step.typing ?? null, min: 1, max: 5 },
        { key: "pin", kind: "bool", value: step.pin === true },
        { key: "deleteAfter", kind: "number", value: step.deleteAfter ?? null, min: 1, max: 2820 },
      ];
    case "place":
      return [
        { key: "place", kind: "place", value: { lat: step.lat, lng: step.lng } },
        { key: "title", kind: "text", value: step.title ?? {}, vars: [], usual: true },
        { key: "address", kind: "text", value: step.address ?? {}, vars: [], usual: true },
      ];
    case "contact":
      return [
        { key: "phone", kind: "plain", value: step.phone, mode: "tel" },
        { key: "contactName", kind: "plain", value: step.name },
      ];
    case "cards": {
      const fields = Object.entries(spec.tables[step.from ?? ""]?.fields ?? {});
      return [
        ...(step.items ? [{ key: "items", kind: "cards" as const, value: step.items }] : []),
        ...(step.from
          ? [
              {
                key: "from",
                kind: "select" as const,
                value: step.from,
                options: tablesWith(spec, step.from, ownerTables(spec)),
                of: "table" as const,
              },
              {
                key: "photoColumn",
                kind: "select" as const,
                value: step.photo ?? "",
                options: ["", ...fields.filter(([, f]) => f.type === "text").map(([k]) => k)],
                of: "column" as const,
                table: step.from,
              },
            ]
          : []),
        { key: "choose", kind: "text", value: step.choose ?? {}, vars: [], usual: true },
      ];
    }
    case "ask":
      return askSettings(step);
    case "review":
      return [{ key: "reviewOk", kind: "text", value: step.ok ?? {}, vars: [], usual: true }];
    case "form":
      return [{ key: "formButton", kind: "text", value: step.button ?? {}, vars: [], usual: true }];
    case "poll":
      return [
        {
          key: "correct",
          kind: "select",
          value: step.correct === undefined ? "" : String(step.correct),
          options: ["", ...step.options.map((_, i) => String(i))],
          of: "option",
        },
        ...(step.correct === undefined
          ? []
          : [
              {
                key: "explanation",
                kind: "text" as const,
                value: step.explanation ?? {},
                vars: [],
                usual: true,
              },
            ]),
      ];
    case "pick":
      return [
        {
          key: "from",
          kind: "select",
          value: step.from,
          options: tablesWith(spec, step.from, ownerTables(spec)),
          of: "table",
        },
        {
          key: "label",
          kind: "select",
          value: step.label,
          options: Object.keys(spec.tables[step.from]?.fields ?? {}),
          of: "column",
          table: step.from,
        },
      ];
    case "save":
      return [
        {
          key: "saveTo",
          kind: "select",
          value: step.table,
          options: tablesWith(
            spec,
            step.table,
            Object.keys(spec.tables).filter((k) => !spec.tables[k]!.rows?.length),
          ),
          of: "table",
        },
        ...Object.entries(spec.tables[step.table]?.fields ?? {}).map(([k, f]) => ({
          key: `value.${k}`,
          label: f.label,
          kind: "line" as const,
          value: step.values[k] ?? "",
          vars,
        })),
      ];
    case "notify_owner": {
      const photos = vars.filter((v) => v.kind === "photo").map((v) => v.ref);
      return photos.length
        ? [
            {
              key: "notePhoto",
              kind: "select",
              value: step.photo ?? "",
              options: ["", ...photos],
              of: "var",
            },
          ]
        : [];
    }
    case "block":
      return blockSettings(spec, id, step.block, step.params ?? {}, texts, numbers);
    default:
      return [];
  }
}

/** Столбцы таблицы одного вида; без вида все, что можно показать словами. */
const columnsOf = (spec: BotSpec, table: string, type?: FieldType) =>
  Object.entries(spec.tables[table]?.fields ?? {})
    .filter(([, f]) => (type ? f.type === type : f.type !== "photo" && f.type !== "file"))
    .map(([k]) => k);

/** Переменные, где лежит строка, которую бот может поменять: их находит table.find. */
export const rowVars = (spec: BotSpec, id: string): Array<{ name: string; table: string }> => {
  const own = changeable(spec);
  const seen = new Set<string>();
  return [...stepsBefore(spec, id)].flatMap((at) => {
    const s = spec.steps[at];
    if (s?.type !== "block" || s.block !== "table.find") return [];
    const [name, table] = [str(s.params?.saveAs), str(s.params?.table)];
    if (!own.includes(table) || seen.has(name)) return [];
    seen.add(name);
    return [{ name, table }];
  });
};

/** Кто принимает: строка, которую клиент выбрал раньше (мастер, кабинет), но не сама услуга. */
export const masterVars = (spec: BotSpec, id: string, service: string) =>
  [...stepsBefore(spec, id)].flatMap((at) => {
    const s = spec.steps[at];
    return s?.type === "pick" && s.saveAs !== service
      ? [{ name: s.saveAs, table: s.from, label: s.label }]
      : [];
  });

function masterSettings(spec: BotSpec, id: string, p: Params): Setting[] {
  const all = masterVars(spec, id, str(p.service));
  const now = /^\{([a-z][a-z0-9_]*)\.[a-z0-9_]+\}$/.exec(str(p.resource))?.[1] ?? "";
  if (!all.length && !now) return [];
  const table = all.find((m) => m.name === now)?.table;
  return [
    {
      key: "resource",
      kind: "select",
      value: now,
      options: ["", ...all.map((m) => m.name)],
      of: "row",
    },
    ...(table
      ? [
          {
            key: "daysOffField",
            kind: "select" as const,
            value: str(p.daysOffField),
            options: ["", ...columnsOf(spec, table, "text")],
            of: "column" as const,
            table,
          },
        ]
      : []),
  ];
}

/** Сертификат на столько, сколько заплатили. */
const PAID_SUM = "{payment.amount}";

const tablesWith = (spec: BotSpec, now: string, keys: string[]) =>
  Object.hasOwn(spec.tables, now) && !keys.includes(now) ? [now, ...keys] : keys;

function blockSettings(
  spec: BotSpec,
  id: string,
  block: string,
  p: Params,
  vars: VarInfo[],
  numbers: VarInfo[],
): Setting[] {
  const text = (key: string, usual = true): Setting => ({
    key,
    kind: "text",
    value: localOf(spec, p[key]),
    vars,
    usual,
  });
  const line = (key: string): Setting => ({ key, kind: "line", value: str(p[key]), vars });
  const number = (key: string, min: number, max: number, fallback?: number): Setting => ({
    key,
    kind: "number",
    value: num(p[key]),
    min,
    max,
    ...(fallback === undefined ? {} : { fallback }),
  });
  const bool = (key: string): Setting => ({ key, kind: "bool", value: p[key] === true });
  const plain = (key: string): Setting => ({ key, kind: "plain", value: str(p[key]) });
  const table = (fallback: string, ...fields: string[]): Setting => {
    const value = str(p.table, fallback);
    return {
      key: "table",
      kind: "select",
      value,
      options: tablesWith(spec, value, having(spec, ownerTables(spec), ...fields)),
      of: "table",
    };
  };
  const currency: Setting = {
    key: "currency",
    kind: "select",
    value: str(p.currency, "KZT"),
    options: CURRENCIES,
    of: "currency",
  };
  const waiting = [number("remindAfter", 1, 10080), number("cancelAfter", 5, 43200)];
  const amount: Extract<Setting, { kind: "amount" }> = {
    key: "amount",
    kind: "amount",
    value: typeof p.amount === "number" || typeof p.amount === "string" ? p.amount : "",
    vars: numbers,
  };
  switch (block) {
    case "booking.slots":
      return [
        {
          key: "workDays",
          kind: "days",
          value: Array.isArray(p.workDays) ? (p.workDays as number[]) : [1, 2, 3, 4, 5, 6],
        },
        { key: "open", kind: "time", value: str(p.open, "10:00") },
        { key: "close", kind: "time", value: str(p.close, "19:00") },
        number("durationMinutes", 5, 1440, 60),
        number("stepMinutes", 5, 1440, 30),
        number("daysAhead", 1, 60, 7),
        number("leadMinutes", 0, 10080, 60),
        plain("breaks"),
        plain("daysOff"),
        ...masterSettings(spec, id, p),
        bool("waitlist"),
        bool("calendar"),
        bool("toCalendar"),
      ];
    case "shop.cart": {
      const goods = str(p.table, "products");
      const counts = columnsOf(spec, goods, "number");
      return [
        table("products", "name", "price"),
        currency,
        ...(counts.length || p.stock
          ? [
              {
                key: "stock",
                kind: "select" as const,
                value: str(p.stock),
                options: ["", ...counts],
                of: "column" as const,
                table: goods,
              },
            ]
          : []),
        bool("storefront"),
      ];
    }
    case "table.find": {
      const key = str(p.table);
      const cols = columnsOf(spec, key);
      const column = (name: "by" | "label", options: string[]): Setting => ({
        key: name,
        kind: "select",
        value: str(p[name], name === "label" ? cols[0] : ""),
        options,
        of: "column",
        table: key,
      });
      return [
        {
          key: "table",
          kind: "select",
          value: key,
          options: tablesWith(spec, key, findable(spec)),
          of: "table",
        },
        ...(filledByBot(spec).has(key) ? [bool("mine")] : []),
        column("by", [...(p.mine === true ? [""] : []), ...cols]),
        ...(p.by ? [line("value")] : []),
        column("label", cols),
        text("text"),
      ];
    }
    case "table.change":
    case "table.drop": {
      const rows = rowVars(spec, id);
      const row: Setting = {
        key: "row",
        kind: "select",
        value: str(p.row),
        options: rows.map((r) => r.name),
        of: "row",
      };
      if (block === "table.drop") return [row];
      const set = (p.set ?? {}) as Record<string, string>;
      return [row, { key: "set", kind: "cells", value: set, table: str(p.table), vars }];
    }
    case "pay.transfer":
      return [text("title", false), amount, currency, text("to", false), text("text"), ...waiting];
    case "pay.invoice": {
      const stars = str(p.currency, "XTR").toUpperCase() === "XTR";
      if (p.monthly === true)
        return [text("title", false), number("amount", 1, STARS_MONTHLY_MAX), text("description")];
      if (stars) return [text("title", false), amount, text("description"), ...waiting];
      return [
        text("title", false),
        amount,
        currency,
        {
          key: "provider",
          kind: "select",
          value: str(p.provider),
          options: ["", ...ACQUIRER_KEYS],
          of: "way",
        },
        text("description"),
        ...waiting,
      ];
    }
    case "pay.terms":
      return [
        amount,
        // Звёзды в расчёт приходят от самого счёта: сменить их здесь значит сломать оплату.
        ...(p.currency === "XTR" ? [] : [currency]),
        { key: "delivery", kind: "ways", value: readWays(p.delivery ?? []) ?? [] },
        number("discountPercent", 1, 100),
        ...(p.discountPercent ? [number("discountFrom", 0, 1_000_000_000)] : []),
        { key: "promo", kind: "bool", value: typeof p.promo === "string" },
        { key: "gifts", kind: "bool", value: typeof p.gifts === "string" },
        { key: "tips", kind: "plain", value: Array.isArray(p.tips) ? p.tips.join(", ") : "" },
        number("prepay", 1, 99),
      ];
    case "gift.issue":
      return [
        {
          ...amount,
          value: amount.value === "" ? PAID_SUM : amount.value,
          vars: [known("payment.amount", "number", null, "payment.amount"), ...numbers],
        },
        currency,
        { key: "giftDays", kind: "number", value: num(p.days), min: 1, max: 3650 },
        text("text"),
      ];
    case "ai.answer": {
      const value = (p.tables ?? []) as string[];
      const options = [...new Set([...ownerTables(spec), ...value])];
      return [
        { key: "facts", kind: "long", value: str(p.facts), max: FACTS_MAX },
        ...(options.length ? [{ key: "tables", kind: "tables" as const, value, options }] : []),
        text("text"),
      ];
    }
    case "web.send":
      return [
        { key: "url", kind: "url", value: str(p.url) },
        { key: "fields", kind: "pairs", value: (p.fields ?? []) as Pair[], vars },
        bool("wait"),
        ...(p.wait === true
          ? [
              {
                key: "returns",
                kind: "plain" as const,
                value: Array.isArray(p.returns) ? p.returns.join(", ") : "",
              },
            ]
          : []),
      ];
    case "access.invite":
      return [line("channel"), number("days", 1, 3650), text("text")];
    case "access.revoke":
      return [line("channel")];
    case "channel.member":
      return [line("channel"), plain("link"), text("text")];
    case "access.approve":
      return [bool("decline")];
    case "invite.link":
      return [text("text"), text("share"), text("button")];
    case "invite.credit":
      return [text("notify")];
    case "table.show": {
      const key = str(p.table);
      return [
        {
          key: "table",
          kind: "select",
          value: key,
          options: Object.keys(spec.tables),
          of: "table",
        },
        {
          key: "columns",
          kind: "columns",
          value: Array.isArray(p.columns) ? (p.columns as string[]) : [],
          table: key,
        },
        ...(filledByBot(spec).has(key) ? [bool("mine")] : []),
        number("limit", 1, 30, 15),
        text("text"),
        text("empty"),
      ];
    }
    case "ticket.issue":
      return [line("event"), line("holder"), text("text")];
    case "seats.pick":
      return [
        table("seats", str(p.label, "seat")),
        number("max", 1, 20, 4),
        number("holdMinutes", 5, 1440, 60),
        text("text"),
      ];
    case "seats.release":
      return [text("text")];
    default:
      return [];
  }
}

export type SettingValue =
  | string
  | number
  | boolean
  | number[]
  | string[]
  | LocalText
  | Media
  | Record<string, string>
  | Way[]
  | Pair[]
  | null;

/** Пустой текст на всех языках — владелец его убрал: блок скажет обычное. */
const emptyText = (v: LocalText) => Object.values(v).every((x) => !x?.trim());

export function setSetting(
  spec: BotSpec,
  id: string,
  key: string,
  value: SettingValue,
): BotSpec | null {
  const step = spec.steps[id];
  const setting = stepSettings(spec, id).find((s) => s.key === key);
  if (!step || !setting) return null;
  if (setting.kind === "select" && !setting.options.includes(String(value ?? ""))) return null;
  if (setting.kind === "number" && value !== null) {
    if (typeof value !== "number" || !Number.isInteger(value)) return null;
    if (value < setting.min || value > setting.max) return null;
  }
  if (step.type === "block") return setParam(spec, id, step, setting, value);
  if (step.type === "ask") {
    const next = setAsk(step, key, value);
    if (next !== undefined) return next && put(spec, id, next);
  }
  switch (key) {
    case "media":
      return setMedia(spec, id, value as Media | null);
    case "typing":
    case "deleteAfter": {
      if (step.type !== "message") return null;
      const { [key]: _, ...bare } = step;
      return put(spec, id, value === null ? bare : { ...bare, [key]: value as number });
    }
    case "pin": {
      if (step.type !== "message") return null;
      const { pin: _, ...bare } = step;
      return put(spec, id, value === true ? { ...bare, pin: true } : bare);
    }
    case "title":
    case "address":
      return setPlaceName(spec, id, { [key]: local(value) });
    case "phone": {
      const phone = str(value).trim();
      return step.type === "contact" && /^\+?[0-9][0-9 ()-]{5,24}$/.test(phone)
        ? put(spec, id, { ...step, phone })
        : null;
    }
    case "contactName": {
      const name = str(value).trim();
      return step.type === "contact" && name && name.length <= 64
        ? put(spec, id, { ...step, name })
        : null;
    }
    case "photoColumn": {
      if (step.type !== "cards") return null;
      const { photo: _, ...bare } = step;
      return put(spec, id, value ? { ...bare, photo: String(value) } : bare);
    }
    case "choose": {
      if (step.type !== "cards") return null;
      const { choose: _, ...bare } = step;
      // Без кнопки карточки только листают: дальше вести нечему.
      if (!emptyText(local(value))) return put(spec, id, { ...step, choose: local(value) });
      const { next, ...stay } = bare;
      return next ? prune(put(spec, id, stay), next) : put(spec, id, stay);
    }
    case "replace": {
      if (step.type !== "message") return null;
      const { replace: _, ...bare } = step;
      return put(spec, id, value === true ? { ...bare, replace: true } : bare);
    }
    case "reviewOk": {
      if (step.type !== "review") return null;
      const { ok: _, ...bare } = step;
      return put(spec, id, emptyText(local(value)) ? bare : { ...bare, ok: local(value) });
    }
    case "formButton": {
      if (step.type !== "form") return null;
      const { button: _, ...bare } = step;
      return put(spec, id, emptyText(local(value)) ? bare : { ...bare, button: local(value) });
    }
    case "correct": {
      if (step.type !== "poll") return null;
      const { correct: _, explanation: __, ...bare } = step;
      return put(spec, id, value === "" ? bare : { ...step, correct: Number(value) });
    }
    case "explanation": {
      if (step.type !== "poll") return null;
      const { explanation: _, ...bare } = step;
      return put(spec, id, emptyText(local(value)) ? bare : { ...step, explanation: local(value) });
    }
    case "from": {
      if (step.type === "cards") {
        const { photo: _, ...bare } = step;
        return put(spec, id, { ...bare, from: String(value) });
      }
      if (step.type !== "pick") return null;
      const fields = Object.entries(spec.tables[String(value)]!.fields);
      const label = (fields.find(([, f]) => f.type === "text") ?? fields[0])?.[0];
      return label ? put(spec, id, { ...step, from: String(value), label }) : null;
    }
    case "label":
      return put(spec, id, { ...step, label: value } as Step);
    case "saveTo": {
      if (step.type !== "save") return null;
      // Столбцы другой таблицы другие: одноимённые остаются, остальное владелец заполнит.
      const fields = spec.tables[String(value)]!.fields;
      const values = Object.fromEntries(
        Object.entries(step.values).filter(([k]) => Object.hasOwn(fields, k)),
      );
      return put(spec, id, { ...step, table: String(value), values });
    }
    case "notePhoto": {
      if (step.type !== "notify_owner") return null;
      const { photo: _, ...bare } = step;
      return put(spec, id, value ? { ...bare, photo: String(value) } : bare);
    }
  }
  if (key.startsWith("value.") && step.type === "save") {
    const { [key.slice(6)]: _, ...values } = step.values;
    const line = str(value);
    return put(spec, id, {
      ...step,
      values: line ? { ...step.values, [key.slice(6)]: line } : values,
    });
  }
  return null;
}

/** Запасной выход: если не вышло, клиенту отвечает человек. */
function withHuman(spec: BotSpec, id: string): BotSpec {
  const step = spec.steps[id];
  if (step?.type !== "block" || step.onFail) return spec;
  const found = Object.entries(spec.steps).find(([, s]) => s.type === "handoff")?.[0];
  const onFail = found ?? freeId(spec.steps, "step");
  const out = found ? spec : put(spec, onFail, { type: "handoff", text: starter(spec, "human") });
  return put(out, id, { ...step, onFail });
}

function setParam(
  spec: BotSpec,
  id: string,
  step: Extract<Step, { type: "block" }>,
  setting: Setting,
  value: SettingValue,
): BotSpec | null {
  const { key } = setting;
  const { [key]: _, ...rest } = step.params ?? {};
  const wrote = (v: unknown, more: Params = {}) =>
    put(spec, id, {
      ...step,
      params: { ...rest, ...more, ...(v === undefined ? {} : { [key]: v }) },
    });
  switch (setting.kind) {
    case "text": {
      const v = local(value);
      return setting.usual && emptyText(v) ? wrote(undefined) : wrote(v);
    }
    case "line": {
      const out = wrote(str(value) || undefined);
      const end = key === "channel" ? step.params?.onExpire : undefined;
      const close = typeof end === "string" ? spec.steps[end] : undefined;
      // Закрывать в конце срока надо тот же канал, куда пустили.
      return typeof end === "string" && close?.type === "block" && close.block === "access.revoke"
        ? put(out, end, { ...close, params: { ...close.params, channel: str(value) } })
        : out;
    }
    case "amount": {
      if (typeof value === "number") return value > 0 ? wrote(value) : null;
      return setting.vars.some((v) => `{${v.ref}}` === value) ? wrote(value) : null;
    }
    case "ways": {
      const list = readWays(value);
      return list && wrote(list.length ? list : undefined);
    }
    case "url": {
      const url = str(value).trim();
      return safeWebhookUrl(url) ? wrote(url) : null;
    }
    case "long": {
      const v = str(value).trim();
      return v.length <= setting.max ? wrote(v || undefined) : null;
    }
    case "tables": {
      const list = Array.isArray(value) ? (value as string[]) : [];
      const known = list.filter((k) => Object.hasOwn(spec.tables, k));
      return known.length <= AI_TABLES ? wrote(known.length ? known : undefined) : null;
    }
    case "pairs": {
      const list = value as Pair[];
      // Два одинаковых названия — одно поле: второе молча затёрло бы первое.
      const names = list.map((x) => x.name.trim());
      if (list.length > MAX_PAIRS || new Set(names).size < names.length) return null;
      if (names.some((n) => !n || n.length > 60) || list.some((x) => x.value.length > 1000))
        return null;
      return wrote(list.map((x, i) => ({ name: names[i], value: x.value })));
    }
    case "bool":
      if (step.block === "web.send" && key === "wait") {
        const { returns: _r, ...params } = rest;
        if (value !== true) return put(spec, id, { ...step, params });
        // Сервис может не ответить: клиент не должен застрять, его подхватит человек.
        return withHuman(wrote(true), id);
      }
      if (step.block === "pay.terms" && (key === "promo" || key === "gifts")) {
        if (value !== true) return wrote(undefined);
        const made = key === "promo" ? promoTable(spec) : giftTable(spec);
        const params = { ...rest, [key]: made.key };
        return put(made.spec, id, { ...step, params });
      }
      // Искать «любую строку любого клиента» нельзя: без своих строк нужен столбец.
      if (step.block === "table.find" && key === "mine" && value !== true && !rest.by)
        return wrote(undefined, { by: columnsOf(spec, str(rest.table))[0] });
      return wrote(value === true ? true : undefined);
    case "plain": {
      const v = str(value).trim();
      if (!v) return wrote(undefined);
      if (key === "link") return /^https:\/\/t\.me\/\S{1,180}$/.test(v) ? wrote(v) : null;
      if (key === "tips") {
        const list = readTips(v);
        return list && wrote(list);
      }
      if (key === "returns") {
        const list = [
          ...new Set(
            v
              .split(/[,;\n]/)
              .filter((x) => x.trim())
              .map(answerKey),
          ),
        ];
        return list.length <= MAX_RETURNS && list.every((k) => /^[a-z]/.test(k))
          ? wrote(list)
          : null;
      }
      // Каждый кусок обязан быть понятен: молча пропущенный отпуск обернётся записью.
      const parts = v.split(/[,;\n]/).filter((x) => x.trim());
      const read = key === "breaks" ? breaksOf(v) : daysOffOf(v);
      return read.length === parts.length && v.length <= (key === "breaks" ? 300 : 1000)
        ? wrote(v)
        : null;
    }
    case "cells": {
      const fields = spec.tables[setting.table]?.fields ?? {};
      const set = Object.fromEntries(
        Object.entries((value ?? {}) as Record<string, string>).filter(
          ([k, x]) => fields[k] && fields[k].type !== "calc" && typeof x === "string",
        ),
      );
      return Object.values(set).every((x) => x.length <= 1000) ? wrote(set) : null;
    }
    case "days": {
      const days = Array.isArray(value) ? [...new Set(value as number[])].sort() : [];
      return days.length ? wrote(days) : null;
    }
    case "time": {
      const next = { open: str(rest.open, "10:00"), close: str(rest.close, "19:00"), [key]: value };
      const at = (v: unknown) => {
        const [h, m] = String(v).split(":").map(Number);
        return h! * 60 + m!;
      };
      return at(next.close) > at(next.open) ? wrote(value) : null;
    }
    case "columns": {
      const fields = spec.tables[setting.table]?.fields ?? {};
      const cols = Array.isArray(value) ? (value as string[]).filter((c) => fields[c]) : [];
      if (!cols.length || cols.length > 4) return null;
      return wrote(cols, { headers: cols.map((c) => fields[c]!.label) });
    }
    case "number":
      if (key === "days" && step.block === "access.invite")
        return setAccessDays(spec, id, step, value as number | null);
      if (key === "giftDays") {
        const { days: _d, ...bare } = rest;
        return put(spec, id, { ...step, params: value ? { ...bare, days: value } : bare });
      }
      return wrote(value ?? undefined);
    case "select": {
      if (key === "currency") return syncCurrency(wrote(value), id, String(value));
      if (step.block === "table.show" && key === "table") {
        const { where: _w, sort: _s, desc: _d, mine: _m, ...plain } = rest;
        const fields = spec.tables[String(value)]!.fields;
        const columns = Object.keys(fields).slice(0, 3);
        return put(spec, id, {
          ...step,
          params: {
            ...plain,
            table: value,
            columns,
            headers: columns.map((c) => fields[c]!.label),
          },
        });
      }
      if (step.block === "table.find" && key === "table") {
        // Ищут по столбцу прежней таблицы: в новой берём её первый.
        const cols = columnsOf(spec, String(value));
        const { by: _b, label: _l, mine: _m, ...plain } = rest;
        return put(spec, id, {
          ...step,
          params: { ...plain, table: value, by: cols[0], label: cols[0] },
        });
      }
      if (key === "row") {
        const row = rowVars(spec, id).find((r) => r.name === value)!;
        const same = row.table === step.params?.table;
        const { set: old, ...plain } = rest;
        return put(spec, id, {
          ...step,
          params: {
            ...plain,
            table: row.table,
            row: row.name,
            ...(step.block === "table.change" ? { set: same ? old : {} } : {}),
          },
        });
      }
      if (key === "resource") {
        const { daysOffField: _d, ...plain } = rest;
        const m = masterVars(spec, id, str(rest.service)).find((x) => x.name === value);
        const resource = m ? { resource: `{${m.name}.${m.label}}` } : {};
        return put(spec, id, { ...step, params: { ...plain, ...resource } });
      }
      return wrote(value === "" ? undefined : value);
    }
    default:
      return null;
  }
}

/** Срок доступа: без него доступ навсегда, а с ним нужен шаг, который его закроет. */
function setAccessDays(
  spec: BotSpec,
  id: string,
  step: Extract<Step, { type: "block" }>,
  days: number | null,
): BotSpec {
  const { days: _, ...params } = step.params ?? {};
  if (days === null) {
    const { onExpire: old, ...bare } = params;
    const out = put(spec, id, { ...step, params: bare });
    return typeof old === "string" ? prune(out, old) : out;
  }
  if (typeof params.onExpire === "string")
    return put(spec, id, { ...step, params: { ...params, days } });
  const bye = freeId(spec.steps, "step");
  let out = put(spec, bye, { type: "end", text: starter(spec, "accessEnded") });
  // Продлил до срока: закрывать нечего, разговор заканчивается молча.
  let quiet = Object.entries(out.steps).find(([, s]) => s.type === "end" && !s.text)?.[0];
  if (!quiet) {
    quiet = freeId(out.steps, "step");
    out = put(out, quiet, { type: "end" });
  }
  const revoke = freeId(out.steps, "step");
  out = put(out, revoke, {
    type: "block",
    block: "access.revoke",
    params: { channel: params.channel },
    next: bye,
    onFail: quiet,
  });
  return put(out, id, { ...step, params: { ...params, days, onExpire: revoke } });
}

/* ─── Варианты ответа ─────────────────────────────────────────────────────────────────── */

/** Кнопок под вопросом и строк в опросе Telegram принимает не больше 12. */
export const MAX_CHOICES = 12;

const choicesOf = (step: Step | undefined) =>
  step?.type === "ask" && PICKED.includes(step.input)
    ? (step.choices ?? [])
    : step?.type === "poll"
      ? step.options
      : null;

const withChoices = (step: Step, list: Array<{ value: string; text: LocalText }>): Step =>
  step.type === "poll" ? { ...step, options: list } : ({ ...step, choices: list } as Step);

export function addChoice(spec: BotSpec, id: string): BotSpec | null {
  const list = choicesOf(spec.steps[id]);
  if (!list || list.length >= MAX_CHOICES) return null;
  const taken = Object.fromEntries(list.map((c) => [c.value, true]));
  const text = starter(spec, "option");
  return put(
    spec,
    id,
    withChoices(spec.steps[id]!, [...list, { value: freeId(taken, "option"), text }]),
  );
}

/** null — вариантов и так два: выбирать стало бы не из чего. */
export function removeChoice(spec: BotSpec, id: string, index: number): BotSpec | null {
  const step = spec.steps[id];
  const list = choicesOf(step);
  if (!step || !list?.[index] || list.length <= 2) return null;
  const next = withChoices(
    step,
    list.filter((_, i) => i !== index),
  );
  if (next.type === "poll" && next.correct !== undefined) {
    const { correct, explanation, ...bare } = next;
    // Убрали правильный ответ: викторина снова просто опрос.
    if (correct === index) return put(spec, id, bare);
    return put(spec, id, {
      ...bare,
      correct: correct > index ? correct - 1 : correct,
      ...(explanation ? { explanation } : {}),
    });
  }
  return put(spec, id, next);
}

/* ─── Развилка ────────────────────────────────────────────────────────────────────────── */

export interface ConditionChoice {
  /** Имя переменной условия. */
  name: string;
  info: VarInfo;
  /** Варианты ответа, если их список известен. */
  options: Array<{ value: string; text: LocalText }> | null;
  /** Не ответ клиента: метка, счётчик, время дня, день недели. */
  as?: "tags" | "calc" | "clock" | "day" | "many" | "buyer";
}

const FIELD_NAME = /^[a-z][a-z0-9_]{0,39}$/;
/** «Вариант: вопрос» — вариант впереди, чтобы его было видно в узком списке. */
const pairOf = (question: LocalText, option: LocalText): LocalText =>
  Object.fromEntries(
    Object.entries(option).map(([l, v]) => [l, `${v}: ${question[l as Lang] ?? ""}`]),
  );

/** Варианты ответа, если их список известен: у вопроса, опроса или кнопок, которые запоминают. */
function optionsOf(spec: BotSpec, info: VarInfo): ConditionChoice["options"] {
  const step = info.from ? spec.steps[info.from] : undefined;
  if (step?.type !== "message") return choicesOf(step);
  const all = Object.values(spec.steps).flatMap((x) =>
    x.type === "message"
      ? (x.buttons ?? []).flatMap((b) =>
          b.set?.as === info.ref ? [{ value: b.set.value, text: b.text }] : [],
        )
      : [],
  );
  return all.filter((o, i) => all.findIndex((x) => x.value === o.value) === i);
}

/** Имя того, о чём условие: ответ, столбец строки, метка, счётчик или время. */
export const nameOf = (c: Condition) => (c.field ? `${c.var}.${c.field}` : c.var);

/** Из чего собирают условие. now — уже стоящее: показываем, даже если до ответа не дойти. */
function conditionChoices(spec: BotSpec, infos: VarInfo[], now?: Condition): ConditionChoice[] {
  const seen = new Set<string>();
  const out: ConditionChoice[] = [];
  for (const info of infos) {
    const [name0, field] = info.ref.split(".");
    // Место на карте целиком: по ссылке на карту сравнивать нечего.
    const name = info.kind === "place" ? name0! : info.ref;
    if (name0 === "user" || name0 === "calc" || (field && info.kind === "photo")) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    const step = info.from ? spec.steps[info.from] : undefined;
    // Галочки: каждый вариант отмечен или нет сам по себе.
    if (step?.type === "ask" && step.input === "many") {
      for (const c of step.choices ?? [])
        if (FIELD_NAME.test(c.value))
          out.push({
            name: `${name}.${c.value}`,
            info: { ...info, ref: `${name}.${c.value}`, label: pairOf(step.text, c.text) },
            options: null,
            as: "many",
          });
      continue;
    }
    out.push({ name, info, options: optionsOf(spec, info) });
  }
  out.push(...worldChoices(spec));
  if (now && !out.some((v) => v.name === nameOf(now)) && now.var !== "user")
    out.unshift({ name: nameOf(now), info: known(nameOf(now), "text", null), options: null });
  return out;
}

const known = (
  ref: string,
  kind: VarInfo["kind"],
  label: LocalText | null,
  key: VarInfo["key"] = null,
): VarInfo => ({ ref, kind, from: null, label, key });

/** Метки, счётчики и время: известны на любом шаге. */
function worldChoices(spec: BotSpec): ConditionChoice[] {
  const named = (part: "tags" | "calc", list: Record<string, string> | undefined) =>
    Object.entries(list ?? {}).map(([key, name]) => ({
      name: `${part}.${key}`,
      info: known(`${part}.${key}`, "number", everyLang(spec, name)),
      options: null,
      as: part,
    }));
  return [
    // Платил ли клиент хоть раз: без оплаты в боте спрашивать не о чем.
    ...(spec.payments
      ? [
          {
            name: "buyer.n",
            info: known("buyer.n", "number", null, "buyer.n"),
            options: null,
            as: "buyer" as const,
          },
        ]
      : []),
    ...named("tags", spec.tags),
    ...named("calc", spec.counters),
    ...(["clock", "day"] as const).map((as) => ({
      name: `now.${as}`,
      info: known(`now.${as}`, "number", null, `now.${as}`),
      options: null,
      as,
    })),
  ];
}

/** О чём может спросить развилка: ответы клиента до неё, метки, счётчики и время. */
export function conditionVars(spec: BotSpec, id: string): ConditionChoice[] {
  const step = spec.steps[id];
  return conditionChoices(
    spec,
    varsBefore(spec, id).filter((v) => !v.ref.startsWith("now.")),
    step?.type === "branch" ? step.if : undefined,
  );
}

/** Для ветки с несколькими условиями: now — то, что правят сейчас. */
export const caseVars = (spec: BotSpec, id: string, now?: Condition): ConditionChoice[] =>
  conditionChoices(
    spec,
    varsBefore(spec, id).filter((v) => !v.ref.startsWith("now.")),
    now,
  );

/**
 * О чём может спросить кнопка: любой ответ в боте. В меню возвращаются, и к этому времени клиент
 * уже мог ответить на вопросы, которые идут после него.
 */
export const buttonVars = (spec: BotSpec, now?: Condition): ConditionChoice[] =>
  conditionChoices(
    spec,
    stepOrder(spec).flatMap(({ id }) => stepVars(spec, id)),
    now,
  );

export type ConditionOp = "eq" | "ne" | "gte" | "lte" | "lt" | "has" | "set" | "unset";
export interface ConditionChange {
  var?: string;
  op?: ConditionOp;
  value?: string;
}

/** Какие сравнения имеют смысл для такого ответа. */
export function conditionOps(v: ConditionChoice): ConditionOp[] {
  if (v.as === "tags" || v.as === "many" || v.info.kind === "place") return ["set", "unset"];
  if (v.as === "clock" || v.as === "buyer") return ["gte", "lt"];
  if (v.as === "day") return ["eq", "ne", "gte", "lte"];
  if (v.options) return ["eq", "ne", "set", "unset"];
  if (v.info.kind === "number") return ["gte", "lte", "eq"];
  return v.info.kind === "photo" ? ["set", "unset"] : ["eq", "ne", "has", "set", "unset"];
}

/** Новое условие из старого и правки; чего не хватает, берём первое подходящее. */
export function nextCondition(
  vars: ConditionChoice[],
  now: Condition | undefined,
  change: ConditionChange,
): Condition | null {
  const was = now && nameOf(now);
  const name = change.var ?? was;
  const about = name === undefined ? vars[0] : vars.find((v) => v.name === name);
  if (!about) return null;
  const [part, field] = about.name.split(".");
  const at = { var: part!, ...(field ? { field } : {}) };
  const ops = conditionOps(about);
  // Сменили ответ — сравнение начинаем с самого обычного для него.
  const want = change.op ?? (was === about.name ? (now!.op as ConditionOp) : undefined);
  const op = want && ops.includes(want) ? want : ops[0]!;
  if (op === "set" || op === "unset") return { ...at, op };
  if (about.as === "buyer") return { ...at, op, value: 1 };
  const same = was === about.name;
  const raw = change.value ?? (same && now?.value !== undefined ? String(now.value) : "");
  if (about.options) {
    const value = about.options.some((o) => o.value === raw) ? raw : about.options[0]?.value;
    return value === undefined ? null : { ...at, op, value };
  }
  if (about.info.kind !== "number") return { ...at, op, value: raw };
  const n = raw.trim() === "" ? (about.as === "clock" ? 900 : 1) : Number(raw.replace(",", "."));
  return Number.isFinite(n) ? { ...at, op, value: n } : null;
}

export function setCondition(spec: BotSpec, id: string, change: ConditionChange): BotSpec | null {
  const step = spec.steps[id];
  if (step?.type !== "branch") return null;
  const next = nextCondition(conditionVars(spec, id), step.if, change);
  return next && put(spec, id, { ...step, if: next });
}

/* ─── Время ───────────────────────────────────────────────────────────────────────────── */

export const UNITS = { minutes: 1, hours: 60, days: 1440 } as const;
export type Unit = keyof typeof UNITS;

export interface When {
  /** now — от этой минуты; booking — от времени записи. */
  base: "now" | "booking";
  amount: number;
  unit: Unit;
  before: boolean;
}

const bookingRef = (spec: BotSpec, id: string) =>
  varsBefore(spec, id)
    .find((v) => v.key === "booking.date")
    ?.ref.split(".")[0];

export const canUseBooking = (spec: BotSpec, id: string): boolean =>
  bookingRef(spec, id) !== undefined;

export function readWhen(step: Step | undefined): When | null {
  if (step?.type !== "schedule") return null;
  const min = Math.abs(step.offsetMinutes);
  const unit: Unit = min && min % 1440 === 0 ? "days" : min && min % 60 === 0 ? "hours" : "minutes";
  return {
    base: step.at === "now" ? "now" : "booking",
    amount: min / UNITS[unit],
    unit,
    before: step.offsetMinutes < 0,
  };
}

/** Дальше года отложить нельзя: за это время бота перепишут не раз. */
const YEAR = 366 * 1440;

export function setWhen(spec: BotSpec, id: string, change: Partial<When>): BotSpec | null {
  const step = spec.steps[id];
  const now = readWhen(step);
  if (step?.type !== "schedule" || !now) return null;
  const next = { ...now, ...change };
  if (!Number.isInteger(next.amount) || next.amount < 0) return null;
  const ref = bookingRef(spec, id);
  if (next.base === "booking" && !ref && step.at === "now") return null;
  // «До этой минуты» не бывает: от «сейчас» можно только вперёд.
  const before = next.base === "booking" && next.before;
  const min = next.amount * UNITS[next.unit];
  if (min > YEAR || (next.base === "now" && min < 1)) return null;
  return put(spec, id, {
    ...step,
    at: next.base === "now" ? "now" : ref ? `{${ref}.starts_at}` : step.at,
    offsetMinutes: before ? -min : min,
  });
}

/* ─── Команда меню ────────────────────────────────────────────────────────────────────── */

export const stepCommand = (spec: BotSpec, id: string): string =>
  Object.entries(spec.commands ?? {}).find(([c, to]) => to === id && c !== "start")?.[0] ?? "";

/** Команды, которые бот понимает сам. */
const OWN_COMMANDS = ["start", "scan"];

export function setCommand(spec: BotSpec, id: string, raw: string): BotSpec | null {
  const name = raw.trim().replace(/^\//, "").toLowerCase();
  const rest = Object.fromEntries(
    Object.entries(spec.commands ?? {}).filter(([c, to]) => to !== id || c === "start"),
  );
  if (name) {
    if (!/^[a-z0-9_]{1,32}$/.test(name) || OWN_COMMANDS.includes(name)) return null;
    if (Object.hasOwn(rest, name)) return null;
    rest[name] = id;
  }
  const { commands: _, ...bare } = spec;
  return Object.keys(rest).length ? { ...bare, commands: rest } : bare;
}

/* ─── Викторина ───────────────────────────────────────────────────────────────────────── */

export interface Quiz {
  questions: Array<{ text: LocalText; options: Array<{ text: LocalText; score?: number }> }>;
  results: Array<{ min: number; key: string; text?: LocalText }>;
}

export function readQuiz(step: Step | undefined): Quiz | null {
  if (step?.type !== "block" || step.block !== "quiz.run") return null;
  const p = step.params as Partial<Quiz> | undefined;
  return { questions: p?.questions ?? [], results: p?.results ?? [] };
}

export function setQuiz(spec: BotSpec, id: string, quiz: Quiz): BotSpec | null {
  const step = spec.steps[id];
  if (!readQuiz(step) || step?.type !== "block") return null;
  if (!quiz.questions.length || quiz.questions.length > 50) return null;
  if (quiz.questions.some((q) => q.options.length < 2 || q.options.length > MAX_CHOICES))
    return null;
  if (!quiz.results.length) return null;
  // Итог ищут сверху вниз по баллам, а самый низкий обязан подойти всем.
  const results = [...quiz.results].sort((a, b) => a.min - b.min);
  return put(spec, id, { ...step, params: { ...step.params, questions: quiz.questions, results } });
}

export const newQuestion = (spec: BotSpec): Quiz["questions"][number] => ({
  text: starter(spec, "question"),
  options: [
    { text: starter(spec, "optionA"), score: 0 },
    { text: starter(spec, "optionB"), score: 1 },
  ],
});

/* ─── Таблицы ─────────────────────────────────────────────────────────────────────────── */

export type ColumnType = FieldType;

/** Своя таблица с нуля: первая строка пустая, её владелец заполнит. */
export function addTable(
  spec: BotSpec,
  label: string,
  columns: Array<{ label: string; type: ColumnType; ref?: string }>,
): { spec: BotSpec; key: string } | null {
  const cols = columns.filter((c) => c.label.trim());
  if (!label.trim() || !cols.length || Object.keys(spec.tables).length >= LIMITS.tables)
    return null;
  const key = freeId(spec.tables, "table");
  const fields: Table["fields"] = {};
  // Расчёт опирается на столбцы, которые уже есть, поэтому он встаёт последним.
  const order = cols
    .map((c, i) => [i, c] as const)
    .sort(([, a], [, b]) => Number(a.type === "calc") - Number(b.type === "calc"));
  for (const [i, c] of order) {
    const label_ = everyLang(spec, c.label.trim());
    const made = newField(spec, c.type, label_, { label: label_, fields }, c.ref);
    if (!made) return null;
    fields[`col_${i + 1}`] = made;
  }
  const row = Object.fromEntries(Object.keys(fields).map((f) => [f, null]));
  return {
    key,
    spec: {
      ...spec,
      tables: {
        ...spec.tables,
        [key]: { label: everyLang(spec, label.trim()), fields, rows: [row] },
      },
    },
  };
}

/** Шаги, которым нужна таблица: пока они есть, убрать её нельзя. */
export function tableUsers(spec: BotSpec, key: string): string[] {
  const usual: Record<string, string> = {
    "shop.cart": "products",
    "seats.pick": "seats",
    "booking.slots": "bookings",
    "ticket.issue": "tickets",
    "invite.link": "invites",
    "invite.credit": "invites",
    "gift.issue": "gifts",
  };
  return Object.entries(spec.steps).flatMap(([id, s]) => {
    const uses =
      s.type === "pick"
        ? s.from === key
        : s.type === "save"
          ? s.table === key
          : s.type === "block"
            ? str(s.params?.table, usual[s.block]) === key ||
              (s.block === "shop.cart" && str(s.params?.ordersTable, "orders") === key) ||
              (s.block === "pay.terms" && [s.params?.promo, s.params?.gifts].includes(key)) ||
              (Array.isArray(s.params?.tables) && (s.params.tables as unknown[]).includes(key))
            : false;
    return uses ? [id] : [];
  });
}

export function removeTable(spec: BotSpec, key: string): BotSpec | null {
  if (!spec.tables[key] || tableUsers(spec, key).length || spec.payments?.table === key)
    return null;
  if (Object.values(spec.tables).some((t) => Object.values(t.fields).some((f) => f.ref === key)))
    return null;
  const { [key]: _, ...tables } = spec.tables;
  return { ...spec, tables };
}

export function renameTable(spec: BotSpec, key: string, lang: Lang, value: string): BotSpec | null {
  const t = spec.tables[key];
  if (!t || !value.trim()) return null;
  const label = { ...t.label, [lang]: value.trim() };
  return { ...spec, tables: { ...spec.tables, [key]: { ...t, label } } };
}

export function renameColumn(
  spec: BotSpec,
  key: string,
  field: string,
  lang: Lang,
  value: string,
): BotSpec | null {
  const t = spec.tables[key];
  const f = t?.fields[field];
  if (!t || !f || !value.trim()) return null;
  const fields = { ...t.fields, [field]: { ...f, label: { ...f.label, [lang]: value.trim() } } };
  return { ...spec, tables: { ...spec.tables, [key]: { ...t, fields } } };
}

/** Убрать столбец таблицы владельца. null — на него ссылается шаг, или он последний. */
export function removeColumn(spec: BotSpec, key: string, field: string): BotSpec | null {
  const t = spec.tables[key];
  const byBot = filledByBot(spec).has(key);
  if (!t?.fields[field] || Object.keys(t.fields).length < 2) return null;
  if (byBot && !changeable(spec).includes(key)) return null;
  for (const id of tableUsers(spec, key)) {
    const s = spec.steps[id]!;
    if (s.type === "pick") {
      const ref = `{${s.saveAs}.${field}}`;
      const service = Object.values(spec.steps).some(
        (x) =>
          x.type === "block" && x.params?.service === s.saveAs && x.params.durationField === field,
      );
      if (s.label === field || service || JSON.stringify(spec.steps).includes(ref)) return null;
    }
    if (s.type !== "block") continue;
    // Готовые блоки знают свои столбцы по имени.
    if (
      s.block === "shop.cart" &&
      ["name", "price", "description", "photo", "status", s.params?.stock].includes(field)
    )
      return null;
    if (s.block === "pay.terms" && s.params?.promo === key && PROMO_FIELDS.includes(field))
      return null;
    if (["pay.terms", "gift.issue"].includes(s.block) && s.params?.promo !== key)
      if (GIFT_FIELDS.includes(field)) return null;
    if (s.block === "booking.slots" && ["date", "time", "status"].includes(field)) return null;
    if (s.block.startsWith("table.") && JSON.stringify(s.params).includes(`"${field}"`))
      return null;
    if (s.block === "seats.pick") {
      const named = [str(s.params?.label, "seat"), s.params?.price, s.params?.group];
      if (named.includes(field)) return null;
    }
  }
  // На столбец опирается расчёт.
  if (Object.values(t.fields).some((f) => f.expr?.includes(`{${field}}`))) return null;
  const { [field]: _, ...fields } = t.fields;
  const rows = t.rows?.map(({ [field]: _r, ...r }) => r);
  // Бот больше не пишет в столбец, которого нет.
  const steps = Object.fromEntries(
    Object.entries(spec.steps).map(([id, s]) => {
      if (s.type !== "save" || s.table !== key) return [id, s];
      const { [field]: _v, ...values } = s.values;
      return [id, { ...s, values }];
    }),
  );
  return {
    ...spec,
    steps,
    tables: { ...spec.tables, [key]: { ...t, fields, ...(rows ? { rows } : {}) } },
  };
}

/* ─── Сам бот ─────────────────────────────────────────────────────────────────────────── */

export function renameBot(spec: BotSpec, name: string): BotSpec | null {
  const v = name.trim();
  return v && v.length <= 64 ? { ...spec, bot: { ...spec.bot, name: v } } : null;
}

/** Любой текст описания: объект, где все ключи — языки, а значения — строки. */
function mapTexts(v: unknown, langs: Set<string>, fn: (t: LocalText) => LocalText): unknown {
  if (Array.isArray(v)) return v.map((x) => mapTexts(x, langs, fn));
  if (typeof v !== "object" || v === null) return v;
  const entries = Object.entries(v);
  if (entries.length && entries.every(([k, x]) => langs.has(k) && typeof x === "string"))
    return fn(v as LocalText);
  return Object.fromEntries(entries.map(([k, x]) => [k, mapTexts(x, langs, fn)]));
}

/**
 * Языки бота. Новому языку тексты достаются с основного: бот работает сразу, а перевод владелец
 * вписывает потом. Убранный язык уходит из всех текстов.
 */
export function setLanguages(spec: BotSpec, languages: Lang[], main?: Lang): BotSpec | null {
  const defaultLanguage = main ?? spec.bot.defaultLanguage;
  if (!languages.length || !languages.includes(defaultLanguage)) return null;
  const known = new Set<string>(["ru", "kk", "uz", "en", "ky"]);
  const old = spec.bot.defaultLanguage;
  const fix = (t: LocalText): LocalText => {
    const spare = t[old] ?? Object.values(t)[0] ?? "";
    return Object.fromEntries(languages.map((l) => [l, t[l] ?? spare]));
  };
  return {
    ...spec,
    bot: { ...spec.bot, languages, defaultLanguage },
    steps: mapTexts(spec.steps, known, fix) as BotSpec["steps"],
    ...(spec.menu ? { menu: mapTexts(spec.menu, known, fix) as Menu } : {}),
    tables: Object.fromEntries(
      Object.entries(spec.tables).map(([k, t]) => [
        k,
        {
          ...t,
          label: fix(t.label),
          fields: Object.fromEntries(
            Object.entries(t.fields).map(([f, x]) => [
              f,
              {
                ...x,
                label: fix(x.label),
                ...(x.options
                  ? {
                      options: x.options.map((o) => ({
                        ...o,
                        text: fix(o.text),
                        ...(o.say ? { say: fix(o.say) } : {}),
                      })),
                    }
                  : {}),
              },
            ]),
          ),
        },
      ]),
    ),
  };
}

/** Выход шага ведёт в другой шаг; у оплаты заодно обновляется общее «после оплаты». */
export const linkTo = (
  spec: BotSpec,
  id: string,
  slot: string,
  to: string | null,
): BotSpec | null => {
  const step = spec.steps[id];
  return step ? tidyPayments(put(spec, id, setLink(step, slot, to))) : null;
};
