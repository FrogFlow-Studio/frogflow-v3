import type { AdminKey } from "@/app/i18n/admin";
import type { Locale } from "@/core/i18n/locale";
import type { BotSpec, Lang, LocalText, Step } from "@/core/builder/spec";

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

/** Вид шага для подписи: вопрос с телефоном показываем отдельно. */
export function stepKind(t: T, step: Step): string {
  if (step.type === "ask" && step.input === "phone") return t("builder.kind.phone");
  return t(`builder.kind.${step.type}` as AdminKey);
}

/** Короткая подпись шага в списке: начало его текста или вид шага. */
export function stepTitle(t: T, spec: BotSpec, id: string, locale: Locale): string {
  const step = spec.steps[id];
  if (!step) return id;
  const text = "text" in step ? pickText(step.text, locale, spec.bot.defaultLanguage) : "";
  const line = text.replace(/\s+/g, " ").trim();
  return line ? (line.length > 60 ? `${line.slice(0, 57)}…` : line) : stepKind(t, step);
}

const ISSUES = [
  "unknown_step",
  "unknown_table",
  "unknown_field",
  "unreachable_step",
  "dead_end",
  "missing_translation",
  "empty_text",
  "button_without_target",
  "choices_required",
  "unknown_variable",
  "text_too_long",
] as const;

export function issueText(t: T, code: string): string {
  return (ISSUES as readonly string[]).includes(code)
    ? t(`builder.issue.${code}` as AdminKey)
    : t("builder.issue.other");
}
