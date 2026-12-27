import { parseMarkup } from "@/core/builder/spec/markup";
import type { AdminKey } from "@/app/i18n/admin";
import type { Locale } from "@/core/i18n/locale";
import { LIMITS, type LimitKey } from "@/core/builder/build/limits";
import { NEW_BUTTON } from "@/core/builder/build/palette";
import { varsBefore, type VarInfo } from "@/core/builder/build/vars";
import type { BotSpec, Field, Lang, LocalText, Step } from "@/core/builder/spec";
import { cellWords } from "@/core/builder/spec/cells";

/**
 * Подписи раздела «Свой бот»: что показать вместо ключей описания. Общие для экрана и выгрузки
 * в Excel, чтобы столбцы назывались одинаково.
 */
type T = (key: AdminKey, vars?: Record<string, string | number>) => string;

/** Текст на языке панели, иначе на основном языке бота, иначе любой. */
export function pickText(text: LocalText | null | undefined, locale: Locale, main?: Lang): string {
  if (!text) return "";
  return (
    text[locale as Lang] ??
    (main ? text[main] : undefined) ??
    Object.values(text).find((v) => v) ??
    ""
  );
}

const SYSTEM_TABLES = ["bookings", "orders", "invoices", "payments", "tickets", "invites"] as const;
const SYSTEM_COLUMNS = [
  "date",
  "time",
  "service",
  "resource",
  "duration_min",
  "number",
  "items",
  "total",
  "currency",
  "id",
  "title",
  "amount",
  "status",
  "product",
  "provider",
  "invoice_id",
  "confirmed_by",
  "event",
  "holder",
  "used_at",
  "referrer",
  "invitee_name",
  "client",
  "refunded",
  "note",
  "code",
  "rest",
  "address",
  "delivery_name",
  "left",
  "tip",
] as const;

export function tableTitle(t: T, key: string, label: LocalText | null, locale: Locale): string {
  if (label) return pickText(label, locale) || key;
  return (SYSTEM_TABLES as readonly string[]).includes(key)
    ? t(`builder.sys.${key}` as AdminKey)
    : key;
}

export function columnTitle(t: T, key: string, label: LocalText | null, locale: Locale): string {
  if (key === "at") return t("builder.at");
  if (label) return pickText(label, locale) || key;
  return (SYSTEM_COLUMNS as readonly string[]).includes(key)
    ? t(`builder.col.${key}` as AdminKey)
    : key;
}

/** Служебное слово в ячейке (оплачен, отменена) на языке владельца; остальное как есть. */
const STATUSES = new Set([
  "open",
  "reported",
  "missing",
  "paid",
  "mismatch",
  "duplicate",
  "valid",
  "used",
  "booked",
  "cancelled",
  "new",
  "prepaid",
  "refunded",
  "refund",
  "expired",
  "late",
  "active",
]);

const WAYS = ["stars", "kaspi", "kaspi_pay", "robokassa", "prodamus", "stripe", "crypto", "code"];
/** Чем платили: касса словами, свой способ перевода как его назвал владелец. */
export const wayTitle = (t: T, way: string): string =>
  WAYS.includes(way) ? t(`builder.way.${way}` as AdminKey) : way;

export function cellText(t: T, c: CellColumn, value: string, locale: Locale): string {
  if (c.options)
    return String(
      cellWords({ type: c.type ?? "list", options: c.options } as Field, value, locale as Lang) ??
        "",
    );
  if (c.key === "provider" && !c.label) return wayTitle(t, value);
  if (c.key === "status" && !c.label && STATUSES.has(value))
    return t(`builder.status.${value}` as AdminKey);
  if (c.type === "bool" && value) return t(value === "true" ? "builder.yes" : "builder.no");
  return value;
}
type CellColumn = { key: string; label: LocalText | null } & Partial<
  Pick<Field, "type" | "options">
>;

/** Готовый блок называется так же, как в списке «Добавить шаг». */
const BLOCK_KIND: Record<string, string> = {
  "booking.slots": "booking",
  "booking.mine": "bookings",
  "shop.cart": "shop",
  "pay.transfer": "transfer",
  "pay.terms": "terms",
  "gift.issue": "gift",
  "pay.invoice": "stars",
  "seats.pick": "seats",
  "seats.confirm": "confirm",
  "seats.release": "release",
  "ticket.issue": "ticket",
  "access.invite": "access",
  "access.revoke": "revoke",
  "quiz.run": "quiz",
  "invite.link": "invite",
  "invite.credit": "credit",
  "table.show": "show",
  "table.find": "find",
  "table.change": "change",
  "table.drop": "drop",
  "web.send": "send",
  "ai.answer": "answer_ai",
  "channel.member": "subscribed",
  "access.approve": "approve",
};

const invoiceKind = (p: Record<string, unknown> | undefined) =>
  p?.monthly === true ? "monthly" : (p?.currency ?? "XTR") === "XTR" ? "stars" : "card";

/** Вид шага словами: тот же, что владелец выбирал, когда добавлял. */
export function stepKind(t: T, step: Step): string {
  const kind =
    step.type === "ask"
      ? step.input === "text"
        ? "ask"
        : step.input
      : step.type === "block"
        ? step.block === "pay.invoice"
          ? invoiceKind(step.params)
          : BLOCK_KIND[step.block]
        : step.type === "schedule"
          ? step.repeat
            ? "repeat"
            : "remind"
          : step.type === "unschedule"
            ? "unremind"
            : step.type === "cards" && step.from
              ? "cards_table"
              : step.type;
  return kind ? t(`builder.kind.${kind}` as AdminKey) : step.type;
}

/** Ответ клиента словами: вопрос, на который он ответил, столбец строки или имя из словаря. */
export function varTitle(t: T, spec: BotSpec, v: VarInfo, locale: Locale): string {
  if (v.key) return t(`builder.var.${v.key}` as AdminKey);
  const line = pickText(v.label, locale, spec.bot.defaultLanguage).replace(/\s+/g, " ").trim();
  return line ? (line.length > 40 ? `${line.slice(0, 39)}…` : line) : v.ref;
}

/** Подпись выхода шага: «дальше», «если да», «кнопка «Записаться»». */
export function slotLabel(t: T, spec: BotSpec, step: Step, slot: string, locale: Locale): string {
  if (slot === NEW_BUTTON) return t("builder.slot.new");
  if (slot.startsWith("button:") && step.type === "message") {
    const b = step.buttons?.[Number(slot.slice(7))];
    return t("builder.slot.button", { text: pickText(b?.text, locale, spec.bot.defaultLanguage) });
  }
  const [part, n] = slot.split(":");
  if (part === "case" || part === "option") return t(`builder.slot.${part}`, { n: Number(n) + 1 });
  if (step.type === "choose" && slot === "else") return t("builder.slot.otherwise");
  if (step.type === "call" && slot === "run") return t("builder.slot.piece");
  return t(`builder.slot.${slot}` as AdminKey);
}

/** Короткая подпись шага в списке: начало его текста или вид шага. */
export function stepTitle(t: T, spec: BotSpec, id: string, locale: Locale): string {
  const step = spec.steps[id];
  if (!step) return id;
  const named = spec.notes?.[id]?.name;
  if (named) return named;
  const main = spec.bot.defaultLanguage;
  const names =
    step.type === "tag"
      ? [...(step.add ?? []), ...(step.remove ?? [])].map((k) => spec.tags?.[k] ?? k)
      : step.type === "calc"
        ? [spec.counters?.[step.set] ?? step.set]
        : [];
  if (names.length) return names.join(", ");
  const own =
    step.type === "cards"
      ? (step.text ?? step.items?.[0]?.text)
      : step.type === "place"
        ? step.title
        : "text" in step
          ? step.text
          : undefined;
  const text = step.type === "contact" ? step.name : parseMarkup(pickText(own, locale, main)).text;
  // Вместо {service_1.name} владелец видит название ответа: [Услуги: Название].
  const vars = text.includes("{") ? new Map(varsBefore(spec, id).map((v) => [v.ref, v])) : null;
  const line = text
    .replace(/\{([^{}|]+)(?:\|[^{}]*)?\}/g, (all, ref: string) => {
      const v = vars?.get(ref);
      return v ? `[${varTitle(t, spec, v, locale)}]` : all;
    })
    .replace(/\s+/g, " ")
    .trim();
  return line ? (line.length > 60 ? `${line.slice(0, 57)}…` : line) : stepKind(t, step);
}

const ISSUES = [
  "too_big",
  "unknown_step",
  "unknown_table",
  "unknown_field",
  "unreachable_step",
  "dead_end",
  "missing_translation",
  "empty_text",
  "button_without_target",
  "button_two_actions",
  "button_values",
  "menu_duplicate",
  "choices_required",
  "check_range",
  "review_empty",
  "form_empty",
  "unknown_variable",
  "text_too_long",
  "event_twice",
  "poll_limits",
  "place_name",
  "cards_source",
  "cards_choose",
  "media_and_album",
  "transfer_details_required",
  "payments_required",
  "block_params",
  "unknown_tag",
  "unknown_counter",
  "bad_formula",
  "bad_column",
  "link_reserved",
  "endless_loop",
  "ai_private",
  "ai_empty",
  "ai_human",
] as const;

/** Во что упёрлась правка и что с этим делать. */
export const limitText = (t: T, key: LimitKey): string =>
  t(`builder.limit.${key}` as AdminKey, { n: LIMITS[key] });

export function issueText(t: T, code: string): string {
  return (ISSUES as readonly string[]).includes(code)
    ? t(`builder.issue.${code}` as AdminKey)
    : t("builder.issue.other");
}
