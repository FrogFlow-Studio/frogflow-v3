import { laneOf } from "@/core/tenant/directory";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";
import { cutoverDecision, shopPreflight, type Preflight } from "../core/platform";
import { applyTransfer } from "./apply";
import { canCutOver, servedByAfter } from "./cutover";
import { planTransfer } from "./plan";
import { readV3Shop, readV3Snapshot } from "./read-v3.server";
import { applyShopCarry, type ClubBotAdmin } from "./shop-carry";
import { reviewAskDays as reviewAskDaysOf } from "@/core/reviews/ask";
import { fxRates } from "@/core/pricing/pricing";

/**
 * Переезд магазина v3 → v4 одной операцией (разбор 06.12: 1.9, 1.10, 1.2, 36.19).
 *
 * Раньше переезд был тремя ручными шагами в трёх местах: SQL-скрипт в редакторе
 * Supabase, код переноса ИИ-продавца, до которого не дотянуться из прода, и правка флага
 * в базе. Теперь `prepareMove` делает всё, кроме флага, по порядку и с одним отчётом:
 *   1. копия каталога, покупателей, баллов, клубов и доступов (`v4.copy_from_public`, 107);
 *      товары и тарифы не в основной валюте — по курсу витрины v3 (`copy_other_currency`, 160);
 *   2. ИИ-продавец: анкета, знания, флажки, история, блоки, описания и фото (`transfer_from_v3`);
 *   3. вторая опись: склад, VIP, живые промокоды; открытые заказы и рассылки — в «проверить»;
 *   4. предполёт v4 и решение «можно ли переключать».
 * Повтор безопасен: каждый шаг ничего не задваивает. public только читается.
 *
 * Переключение и откат флага (`switchMove`) написаны, но выключены `MOVE_SWITCH_ON`:
 * флаг обслуживания ставится только отдельным «да» Якова (решение 06.12: никаких живых
 * запусков до конца всех работ). Откат отказывает, пока у магазина есть открытые заказы
 * v4; иначе переносит в v3 то, что v4 приняла после переключения (`v4.copy_to_public`,
 * 159: покупатели, исполненные заказы с оплатами в истории, баллы, клуб), возвращает
 * флаг и переносит ещё раз — то, что успело исполниться между копией и флагом. Чего
 * перенести нельзя, отчёт отдаёт в «проверить».
 */

/** Переключение флага из панели оператора. Включает только отдельное «да» Якова. */
export const MOVE_SWITCH_ON = false;

export type MoveLine = { area: string; item: string; reason: string };

export type MoveReport = {
  /** Почему переключать нельзя; пусто — можно (при включённом переключении). */
  blockers: string[];
  ready: boolean;
  copied: Record<string, number>;
  notCopied: Record<string, number>;
  currency: string | null;
  seller: { knowledge: number; products: number; histories: number; blocked: number };
  carried: number;
  /** Что проверить руками: каждая строка с причиной, молча не теряется ничего. */
  check: MoveLine[];
  preflight: Preflight;
};

export type MoveRefusal = { ok: false; reason: "not_v2" | "already_v4" | "not_found" };

type Deps = {
  ctx: Pick<TenantContext, "db" | "tenant">;
  /** v4 под сервисной ролью: перенос и опись только у неё. */
  v4: V4Db;
  by: string;
  now?: Date;
  /** Курсы валют (единиц за 1 USD) для товаров не в основной валюте; по умолчанию — витрины v3. */
  fx?: () => Promise<Record<string, number> | null>;
  /** Кто из ботов админ группы клуба (VIP-группа v3); нет — не проверяем. */
  clubAdmins?: (chatId: string) => Promise<{ main: ClubBotAdmin; vip: ClubBotAdmin | "none" }>;
};

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function counts(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = num(x);
  return out;
}

async function copyOtherCurrency(
  d: Deps,
  botId: string,
): Promise<{ copied: number; noRate: number; currencies: string[] }> {
  const run = async (rates: Record<string, number>) => {
    const r = (await d.v4.call("copy_other_currency", { p_bot_id: botId, p_usd_rates: rates }))[0]
      ?.copy_other_currency;
    if (!r || typeof r !== "object") throw serverFailure("v4.copy_other_currency: пустой ответ");
    return r as Record<string, unknown>;
  };
  // Без курсов функция ничего не переносит и только считает: за курсом идём, лишь если есть что.
  let o = await run({});
  const pending = counts(o.no_rate);
  if ((pending.products ?? 0) + (pending.clubs ?? 0) > 0) {
    let rates: Record<string, number> | null = null;
    try {
      rates = await (d.fx ?? fxRates)();
    } catch {
      rates = null;
    }
    if (rates) o = await run(rates);
  }
  const copied = counts(o.copied);
  const noRate = counts(o.no_rate);
  return {
    copied: (copied.products ?? 0) + (copied.clubs ?? 0),
    noRate: (noRate.products ?? 0) + (noRate.clubs ?? 0),
    currencies: Array.isArray(o.currencies) ? o.currencies.map(String) : [],
  };
}

const PREFLIGHT_WORDS: Record<string, string> = {
  no_products: "в v4 нет ни одного активного товара",
  no_payment_method: "в v4 нет ни одного способа оплаты",
  empty_descriptions: "у части товаров пустое описание",
  open_cases: "есть открытые дела продавца",
};

/** Подготовить переезд: всё, кроме флага. Магазин продолжает работать на v3. */
export async function prepareMove(
  d: Deps,
): Promise<{ ok: true; report: MoveReport } | MoveRefusal> {
  const botId = d.ctx.tenant.id;
  const lane = laneOf(d.ctx.tenant.settings.served_by);
  if (lane === "v4") return { ok: false, reason: "already_v4" };
  if (lane !== "v2") return { ok: false, reason: "not_v2" };
  const now = d.now ?? new Date();

  const copyRaw = (await d.v4.call("copy_from_public", { p_bot_id: botId }))[0]?.copy_from_public;
  if (!copyRaw || typeof copyRaw !== "object")
    throw serverFailure("v4.copy_from_public: пустой ответ");
  const copy = copyRaw as Record<string, unknown>;
  const notCopied = counts(copy.not_copied);
  // Товары и тарифы не в основной валюте (160): цена по курсу витрины v3 на сегодня и
  // своя цена в валюте товара. Повтор copy_from_public дописывает им фото, склад, файлы.
  const other = await copyOtherCurrency(d, botId);
  if (other.copied > 0) {
    const again = (await d.v4.call("copy_from_public", { p_bot_id: botId }))[0]?.copy_from_public;
    if (!again || typeof again !== "object")
      throw serverFailure("v4.copy_from_public: пустой ответ");
    const copied = counts(copy.copied);
    for (const [k, n] of Object.entries(counts((again as Record<string, unknown>).copied)))
      copied[k] = (copied[k] ?? 0) + n;
    copy.copied = copied;
  }
  if ("products_other_currency" in notCopied) notCopied.products_other_currency = other.noRate;
  // Категории (153): id те же, связи с товарами — после копии товаров. Повтор безопасен.
  const cats = (await d.v4.call("copy_categories_from_public", { p_bot_id: botId }))[0]
    ?.copy_categories_from_public;
  if (!cats || typeof cats !== "object")
    throw serverFailure("v4.copy_categories_from_public: пустой ответ");
  delete notCopied.categories;
  // Баллы, набранные в v3 между подготовками или после отката, — запись «adjust» (159).
  const pointsSynced = num(
    (await d.v4.call("points_sync_from_public", { p_bot_id: botId }))[0]?.points_sync_from_public,
  );
  // Файлы вариантов v3 (app_settings variant_materials, 166): у варианта свой файл,
  // как в v3; запись без варианта — в «не перенесено». Повтор безопасен.
  const variantRaw = (await d.v4.call("carry_variant_files_from_public", { p_bot_id: botId }))[0]
    ?.carry_variant_files_from_public;
  if (!variantRaw || typeof variantRaw !== "object")
    throw serverFailure("v4.carry_variant_files_from_public: пустой ответ");
  const variantFiles = counts(variantRaw);
  const variantLost = (variantFiles.unmatched ?? 0) + (variantFiles.bad ?? 0);
  if (variantLost > 0) notCopied.variant_files = variantLost;
  // Заказы v3 «Все языки» (165): их доступы в v4 открывают файлы на всех языках. Повтор безопасен.
  const allLangs = num(
    (await d.v4.call("carry_all_langs_from_public", { p_bot_id: botId }))[0]
      ?.carry_all_langs_from_public,
  );

  const snapshot = await readV3Snapshot(d.ctx, d.v4);
  const plan = planTransfer(snapshot);
  const seller = await applyTransfer(d.v4, botId, plan, { withBalance: false, by: d.by, now });

  const shop = await readV3Shop(d.ctx);
  // Группа клуба (VIP v3): ссылки и исключение делает бот-админ группы (#390, 170).
  const group = shop.vip.length === 1 ? shop.vip[0] : undefined;
  if (group && d.clubAdmins)
    group.admins = await d.clubAdmins(group.chatId).catch(() => ({
      main: "unknown" as const,
      vip: "unknown" as const,
    }));
  // Знак на PDF v3 живёт в bots.settings.delivery, а не в app_settings (169).
  if (d.ctx.tenant.settings?.delivery?.pdf_watermark === true) shop.pdfWatermark = true;
  // «Чек получен — кто проверит» v3 — там же (171).
  if (d.ctx.tenant.settings?.delivery?.proof_eta === true) {
    const c = d.ctx.tenant.settings.delivery.proof_checker;
    shop.proofEta = { checker: typeof c === "string" && c.trim() ? c.trim() : null };
  }
  // Урок сообщением боту v3 — там же (172), только у магазина с курсами.
  if (
    d.ctx.tenant.modules?.courses === true &&
    d.ctx.tenant.settings?.delivery?.lessons_by_bot === true
  )
    shop.lessonsByBot = true;
  // Проценты баллов переносятся только магазину с модулем лояльности (121).
  if (d.ctx.tenant.modules?.loyalty !== true) delete shop.points;
  // Возвратные продажи (125) — только магазину с модулем.
  if (d.ctx.tenant.modules?.winback !== true) delete shop.winback;
  if (d.ctx.tenant.modules?.winback !== true) delete shop.similar;
  if (d.ctx.tenant.modules?.funnel !== true) delete shop.birthdayGreeting;
  if (d.ctx.tenant.modules?.quiz !== true) delete shop.quiz;
  if (d.ctx.tenant.modules?.multi_language !== true) delete shop.allLangsOffer;
  if (d.ctx.tenant.modules?.helpdesk !== true) delete shop.tickets;
  if (d.ctx.tenant.modules?.crm_integration !== true) delete shop.crm;
  if (d.ctx.tenant.modules?.crm_pipeline !== true) delete shop.leads;
  if (d.ctx.tenant.modules?.limited_offers !== true) delete shop.offers;
  // Срок просьбы оценить (124) — как в v3 (1–30, по умолчанию 3), если модуль включён.
  if (d.ctx.tenant.modules?.review_request === true)
    shop.reviewAskDays = reviewAskDaysOf(d.ctx.tenant.settings.review_ask_days);
  const carry = await applyShopCarry(d.v4, botId, shop, now);

  const preflight = await shopPreflight(d.v4, botId);

  const check: MoveLine[] = [
    ...seller.report,
    ...carry.checks.map((c) => ({ area: c.area, item: c.item, reason: c.reason })),
    {
      area: "уроки",
      item: "курсы v3",
      reason: "уроки и прогресс курсов v3 этим шагом не переносятся",
    },
  ];
  for (const [k, n] of Object.entries(notCopied))
    if (n > 0)
      check.push({
        area: "копия",
        item: `${k}: ${n}`,
        reason:
          k === "products_other_currency" ? "не перенесено: нет курса валюты" : "не перенесено",
      });
  if (other.copied > 0)
    check.push({
      area: "валюта",
      item: `товаров не в основной валюте: ${other.copied} (${other.currencies.join(", ")})`,
      reason:
        "цена в основной валюте пересчитана по курсу на день переезда вверх до целой единицы, своя цена в валюте товара сохранена: проверить цены",
    });
  for (const w of preflight.warnings)
    check.push({ area: "предполёт", item: w, reason: PREFLIGHT_WORDS[w] ?? w });

  const blockers = preflight.blockers.map((b) => PREFLIGHT_WORDS[b] ?? b);
  if (shop.openOrders.length > 0)
    blockers.push(
      `в v3 ${shop.openOrders.length} открытых заказов (ждут оплаты или ещё не выданы): довести их в v3 до переключения`,
    );
  const ready = canCutOver({
    buttonsGreen: cutoverDecision(preflight).ready,
    bookGreen: shop.openOrders.length === 0,
    aiOn: false,
    shadowGreen: false,
  });

  return {
    ok: true,
    report: {
      blockers,
      ready,
      copied: {
        ...counts(copy.copied),
        points_synced: pointsSynced,
        all_langs_access: allLangs,
        variant_files: variantFiles.copied ?? 0,
      },
      notCopied,
      currency: typeof copy.currency === "string" ? copy.currency : null,
      seller: {
        knowledge: seller.knowledge,
        products: seller.products,
        histories: seller.histories,
        blocked: seller.blocked,
      },
      carried: carry.carried,
      check,
      preflight,
    },
  };
}

export type LeftInV4 = {
  openOrders: number;
  openOrderNos: number[];
  ordersSince: number;
  moneySince: Record<string, number>;
  accessSince: number;
  pointsSince: number;
};

/** Что v4 держит по магазину с момента переключения: опись для отката. */
export async function leftInV4(v4: V4Db, botId: string, since: string): Promise<LeftInV4> {
  const r = (await v4.call("move_report", { p_bot_id: botId, p_since: since }))[0]?.move_report;
  if (!r || typeof r !== "object") throw serverFailure("v4.move_report: пустой ответ");
  const o = r as Record<string, unknown>;
  return {
    openOrders: num(o.open_orders),
    openOrderNos: Array.isArray(o.open_order_nos) ? o.open_order_nos.map(num) : [],
    ordersSince: num(o.orders_since),
    moneySince: counts(o.money_since),
    accessSince: num(o.access_since),
    pointsSince: num(o.points_since),
  };
}

/** Что откат перенёс в v3 (`v4.copy_to_public`, 159) и что осталось проверить руками. */
export type CarriedBack = {
  carried: Record<string, number>;
  check: Record<string, number>;
};

/** Перенести в v3 то, что v4 приняла с момента переключения. Повтор ничего не задваивает. */
export async function carryBackToV3(v4: V4Db, botId: string, since: string): Promise<CarriedBack> {
  const r = (await v4.call("copy_to_public", { p_bot_id: botId, p_since: since }))[0]
    ?.copy_to_public;
  if (!r || typeof r !== "object") throw serverFailure("v4.copy_to_public: пустой ответ");
  const o = r as Record<string, unknown>;
  // Заказы «Все языки» (165) — отметка 'all' в v3, чтобы выдача v3 отдала все языки (173).
  const all = num(
    (await v4.call("copy_all_langs_to_public", { p_bot_id: botId }))[0]?.copy_all_langs_to_public,
  );
  const carried = counts(o.carried);
  if (all > 0) carried.all_langs_orders = all;
  return { carried, check: counts(o.check) };
}

function addCarried(a: CarriedBack, b: CarriedBack): CarriedBack {
  const carried = { ...a.carried };
  for (const [k, n] of Object.entries(b.carried)) carried[k] = (carried[k] ?? 0) + n;
  // «Проверить» — по последнему переносу: он видит всё, что осталось.
  return { carried, check: b.check };
}

export type SwitchResult =
  | { ok: true; servedBy: "v4" | "v2"; left?: LeftInV4; back?: CarriedBack }
  | {
      ok: false;
      reason: "switch_off" | "not_ready" | "not_v2" | "not_v4" | "open_orders_v4";
      blockers?: string[];
      left?: LeftInV4;
    };

/**
 * Переключить магазин на v4 или вернуть на v3. Запись флага — `write` (в проде —
 * patchTenantSettings с условием на версию настроек). Пока `on` ложно, ничего не пишет.
 */
export async function switchMove(
  d: Deps & {
    action: "switch" | "rollback";
    on: boolean;
    write: (patch: { served_by: "v4" | "v2"; served_by_since: string }) => Promise<void>;
  },
): Promise<SwitchResult> {
  if (!d.on) return { ok: false, reason: "switch_off" };
  const now = d.now ?? new Date();
  const lane = laneOf(d.ctx.tenant.settings.served_by);
  if (d.action === "switch") {
    if (lane !== "v2") return { ok: false, reason: "not_v2" };
    const prepared = await prepareMove(d);
    if (!prepared.ok) return { ok: false, reason: "not_v2" };
    if (!prepared.report.ready)
      return { ok: false, reason: "not_ready", blockers: prepared.report.blockers };
    const to = servedByAfter("switch", true)!;
    await d.write({ served_by: to as "v4", served_by_since: now.toISOString() });
    return { ok: true, servedBy: "v4" };
  }
  if (lane !== "v4") return { ok: false, reason: "not_v4" };
  const since = d.ctx.tenant.settings.served_by_since ?? new Date(0).toISOString();
  const left = await leftInV4(d.v4, d.ctx.tenant.id, since);
  if (left.openOrders > 0) return { ok: false, reason: "open_orders_v4", left };
  const first = await carryBackToV3(d.v4, d.ctx.tenant.id, since);
  const to = servedByAfter("rollback", true)!;
  await d.write({ served_by: to as "v2", served_by_since: now.toISOString() });
  // Между копией и флагом v4 могла исполнить ещё заказ: второй проход его догонит.
  // Заказ, открытый в этот миг, функция не переносит — он в описи «открытые».
  const after = await leftInV4(d.v4, d.ctx.tenant.id, since);
  const back =
    after.openOrders > 0
      ? first
      : addCarried(first, await carryBackToV3(d.v4, d.ctx.tenant.id, since));
  return { ok: true, servedBy: "v2", left: after, back };
}
