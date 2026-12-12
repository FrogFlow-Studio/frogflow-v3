import { listPaymentMethods, savePaymentMethod } from "../../core/platform";
import { saveSellerSettings, sellerSettings } from "../../seller/settings";
import type { SellerProfile } from "../../seller/prompt";
import {
  type NotifyPrefs,
  notifyPrefs,
  saveNotifyPrefs,
  str,
  PAY_KINDS,
  PROFILE_FIELDS,
  type AssistantAction,
} from "./kit";

/** Настройки магазина: тихие часы, способы оплаты, профиль продавца, уведомления, прибыль. */
export const SETTINGS_ACTIONS: AssistantAction[] = [
  {
    name: "set_quiet_hours",
    description:
      "Тихие часы и отпуск продавца: в тихие часы (час «с» и «до» по поясу магазина, 0–23, через полночь можно) и до даты отпуска включительно уведомления продавцу ждут в очереди, утренняя сводка тоже. null — выключить.",
    input: {
      type: "object",
      properties: {
        quiet_from: { type: ["integer", "null"] },
        quiet_to: { type: ["integer", "null"] },
        away_until: { type: ["string", "null"], description: "ГГГГ-ММ-ДД" },
      },
    },
    minRole: "admin",
    write: true,
    module: "notify_in_bot",
    run: async (ctx, input) => {
      const { readSellerQuiet, saveSellerQuiet } = await import("../../seller/quiet");
      const before = await readSellerQuiet(ctx.db, ctx.botId);
      const int = (v: unknown) => (typeof v === "number" ? v : null);
      const r = await saveSellerQuiet(ctx.db, ctx.botId, {
        quietFrom: int(input.quiet_from),
        quietTo: int(input.quiet_to),
        awayUntil: typeof input.away_until === "string" ? input.away_until : null,
      });
      return r.ok
        ? {
            ok: true,
            data: { saved: true },
            before: before
              ? {
                  quiet_from: before.quietFrom,
                  quiet_to: before.quietTo,
                  away_until: before.awayUntil,
                }
              : null,
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as {
        quiet_from?: unknown;
        quiet_to?: unknown;
        away_until?: unknown;
      } | null;
      if (!b) return false;
      const { saveSellerQuiet } = await import("../../seller/quiet");
      const int = (v: unknown) => (typeof v === "number" ? v : null);
      const r = await saveSellerQuiet(ctx.db, ctx.botId, {
        quietFrom: int(b.quiet_from),
        quietTo: int(b.quiet_to),
        awayUntil: typeof b.away_until === "string" ? b.away_until : null,
      });
      return r.ok;
    },
  },
  {
    name: "list_payment_methods",
    description: "Способы оплаты магазина: номер, вид, страна, валюта, реквизиты.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => ({ ok: true, data: await listPaymentMethods(ctx.db, ctx.botId) }),
  },
  {
    name: "save_payment_method",
    description:
      "Добавить способ оплаты или сменить реквизиты существующего (method_id из list_payment_methods). Нужен ответ «Да» собеседника: сначала скажи, что именно поменяешь.",
    input: {
      type: "object",
      properties: {
        kind: { type: "string", enum: [...PAY_KINDS] },
        country: {
          type: "string",
          description: "Код страны из 2 букв (для transfer обязателен) или пусто — для всех",
        },
        currency: { type: "string", description: "Код валюты из 3 букв" },
        details: { type: "string" },
        method_id: { type: "string" },
      },
      required: ["kind", "currency", "details"],
    },
    // Реквизиты решают, куда идут деньги покупателей: как в v3
    // (settings.functions savePaymentMethodFn) — только владелец.
    minRole: "owner",
    write: true,
    confirm: true,
    run: async (ctx, input) => {
      const kind = str(input.kind);
      const currency = str(input.currency)?.toUpperCase() ?? null;
      const country = str(input.country)?.toUpperCase() ?? null;
      const details = typeof input.details === "string" ? input.details.trim() : null;
      const methodId = str(input.method_id);
      if (
        !kind ||
        !(PAY_KINDS as readonly string[]).includes(kind) ||
        !currency ||
        !/^[A-Z]{3}$/.test(currency) ||
        (country !== null && !/^[A-Z]{2}$/.test(country)) ||
        details === null ||
        details.length > 2000
      )
        return { ok: false, reason: "bad_input" };
      const prev = methodId
        ? (await listPaymentMethods(ctx.db, ctx.botId)).find((m) => m.id === methodId)
        : undefined;
      if (methodId && !prev) return { ok: false, reason: "not_found" };
      const r = await savePaymentMethod(ctx.db, {
        botId: ctx.botId,
        kind,
        country,
        currency,
        details,
        methodId,
      });
      return r.ok
        ? { ok: true, data: { method_id: r.value, kind, currency }, before: prev ?? null }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const before = e.before as {
        id?: string;
        kind?: string;
        country?: string | null;
        currency?: string;
        details?: string;
      } | null;
      if (!before?.id || !before.kind || !before.currency) return false;
      const r = await savePaymentMethod(ctx.db, {
        botId: ctx.botId,
        kind: before.kind,
        country: before.country ?? null,
        currency: before.currency,
        details: before.details ?? "",
        methodId: before.id,
      });
      return r.ok;
    },
  },
  {
    name: "get_seller_settings",
    description:
      "Анкета ИИ-продавца магазина (имя магазина, о магазине, условия оплаты и доставки, тон, преимущества, примеры ответов, часы ответа) и стоп-слова.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const s = await sellerSettings(ctx.db, ctx.botId);
      return s
        ? { ok: true, data: { profile: s.profile, spam_words: s.spamWords } }
        : { ok: false, reason: "no_shop" };
    },
  },
  {
    name: "profile_check",
    description:
      "Проверка анкеты ИИ-продавца правилами: нет условий возврата; срок доставки в анкете и в описании товара расходится. Возвращает список замечаний (kind и текст). Глубже проверь сам: прочитай анкету (get_seller_settings) и товары и найди противоречия.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { shopProfileIssues, issueText } = await import("../../seller/profile-check");
      const issues = await shopProfileIssues(ctx.db, ctx.botId);
      return issues
        ? { ok: true, data: issues.map((i) => ({ ...i, text: issueText(i, "ru") })) }
        : { ok: false, reason: "no_shop" };
    },
  },
  {
    name: "save_seller_settings",
    description:
      "Поменять анкету ИИ-продавца: передай только поля, которые меняешь (пустая строка — убрать поле); spam_words — новый полный список стоп-слов. Только администратор и владелец.",
    input: {
      type: "object",
      properties: {
        shop_name: { type: "string" },
        about: { type: "string" },
        payment_terms: { type: "string" },
        delivery_terms: { type: "string" },
        tone: { type: "string" },
        advantages: { type: "string" },
        voice_examples: { type: "string" },
        work_hours_note: { type: "string" },
        spam_words: { type: "array", items: { type: "string" } },
      },
    },
    minRole: "admin",
    write: true,
    run: async (ctx, input) => {
      const cur = await sellerSettings(ctx.db, ctx.botId);
      if (!cur) return { ok: false, reason: "no_shop" };
      const profile: Record<string, string> = { ...(cur.profile as Record<string, string>) };
      for (const f of PROFILE_FIELDS) {
        const v = input[f];
        if (v === undefined) continue;
        if (typeof v !== "string" || v.length > 2000) return { ok: false, reason: "bad_input" };
        if (v.trim()) profile[f] = v;
        else delete profile[f];
      }
      let spam = cur.spamWords;
      if (input.spam_words !== undefined) {
        if (
          !Array.isArray(input.spam_words) ||
          input.spam_words.length > 500 ||
          input.spam_words.some((w) => typeof w !== "string" || w.length > 200)
        )
          return { ok: false, reason: "bad_input" };
        spam = input.spam_words as string[];
      }
      const r = await saveSellerSettings(ctx.db, {
        botId: ctx.botId,
        profile: profile as SellerProfile,
        spamWords: spam,
        version: cur.version,
      });
      return r.ok
        ? {
            ok: true,
            data: { saved: true },
            before: { profile: cur.profile, spam_words: cur.spamWords },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const before = e.before as { profile?: SellerProfile; spam_words?: string[] } | null;
      const cur = await sellerSettings(ctx.db, ctx.botId);
      if (!before?.profile || !cur) return false;
      const r = await saveSellerSettings(ctx.db, {
        botId: ctx.botId,
        profile: before.profile,
        spamWords: before.spam_words ?? [],
        version: cur.version,
      });
      return r.ok;
    },
  },
  {
    name: "profit_by_currency",
    description:
      "Прибыль магазина отдельно от выручки, по каждой валюте. Тенге и доллары не складываются. Себестоимость покупателю не показывается.",
    input: { type: "object", properties: {} },
    module: "profit",
    minRole: "viewer",
    write: false,
    run: async (ctx) => ({
      ok: true,
      data: await ctx.db.call("profit_by_currency", { p_bot_id: ctx.botId }),
    }),
  },
  {
    name: "get_notify_prefs",
    description:
      "Какие уведомления продавцу включены сейчас: чеки (receipts), вопросы (questions), новые заказы (orders), остатки (stock).",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const p = await notifyPrefs(ctx);
      return p ? { ok: true, data: p } : { ok: false, reason: "not_found" };
    },
  },
  {
    name: "set_notify_prefs",
    description:
      "Галочки уведомлений продавцу: чеки (receipts), вопросы (questions), новые заказы (orders), остатки (stock). Не названные остаются как были.",
    input: {
      type: "object",
      properties: {
        receipts: { type: "boolean" },
        questions: { type: "boolean" },
        orders: { type: "boolean" },
        stock: { type: "boolean" },
      },
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const keys = ["receipts", "questions", "orders", "stock"] as const;
      if (!keys.some((k) => typeof input[k] === "boolean"))
        return { ok: false, reason: "bad_input" };
      const before = await notifyPrefs(ctx);
      if (!before) return { ok: false, reason: "not_found" };
      const next = { ...before };
      for (const k of keys) if (typeof input[k] === "boolean") next[k] = input[k];
      return (await saveNotifyPrefs(ctx, next))
        ? { ok: true, data: next, before }
        : { ok: false, reason: "not_found" };
    },
    undo: async (ctx, e) => {
      const b = e.before as Partial<Record<"receipts" | "questions" | "orders" | "stock", unknown>>;
      if (!b || ![b.receipts, b.questions, b.orders, b.stock].every((v) => typeof v === "boolean"))
        return false;
      return saveNotifyPrefs(ctx, b as NotifyPrefs);
    },
  },
];
