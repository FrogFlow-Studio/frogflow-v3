/**
 * Расчёты тарифов без базы: какие модули включает план, лимиты, цена счёта,
 * подбор плана действующему клиенту. Запись в базу — в панели оператора
 * (app/operator/plans.server.ts), здесь только правила.
 */
import { MODULE_KEYS, moduleDef, type ModuleKey } from "@/core/modules/registry";
import type { BillingPeriod, BillingSettings, ProChannel } from "@/core/tenant/types";
import {
  ADDONS,
  CONNECTION_FREE_FROM_MONTHS,
  PERIOD_BILLED_MONTHS,
  PERIOD_MONTHS,
  connectionFree,
  periodTitle,
  BASE_MODULES,
  CONNECTION_PRICE,
  COURSES_FROM_TIER,
  COURSES_NICHES,
  COURSES_SALE,
  MONTHLY_PRICE,
  MULTI_BOT_FROM_TIER,
  PLAN_MODULES,
  PLAN_TIERS,
  proChannelOf,
  SHOP_CHANNEL_MODULES,
  TIER_TITLES,
  TRIAL_DAYS,
  addonForNiche,
  tierLimits,
  type AddonKey,
  type CoursesSale,
  type ParsedPlan,
  type PlanLimits,
  type PlanNiche,
  type PlanTier,
} from "./registry";

/**
 * Модули уровня ниши с учётом нижних уровней и базы. `sale` — как продаются
 * «Курсы» (COURSES_SALE в registry), параметром только для тестов.
 */
export function planModules(
  niche: PlanNiche,
  tier: PlanTier,
  sale: CoursesSale = COURSES_SALE,
  /** Ниша клиента: у «Онлайн-школы» курсы — сам продукт, в любом тарифе. */
  vertical?: string | null,
  /** Канал, выбранный в Pro (billing.pro_channel); нет — Instagram. */
  proChannel?: ProChannel,
): Set<ModuleKey> {
  const out = new Set<ModuleKey>(BASE_MODULES);
  for (const t of PLAN_TIERS) {
    for (const m of PLAN_MODULES[niche][t]) out.add(m);
    if (t === tier) break;
  }
  if (proChannelOf(niche, tier, { pro_channel: proChannel }) === "whatsapp") {
    for (const m of ADDONS.instagram.modules) out.delete(m);
    for (const m of ADDONS.whatsapp.modules) out.add(m);
  }
  if (
    sale === "plan" &&
    COURSES_NICHES.includes(niche) &&
    PLAN_TIERS.indexOf(tier) >= PLAN_TIERS.indexOf(COURSES_FROM_TIER)
  )
    out.add("courses");
  if (sale !== "off" && (vertical === "courses" || niche === "courses")) out.add("courses");
  if (MULTI_BOT_FROM_TIER && PLAN_TIERS.indexOf(tier) >= PLAN_TIERS.indexOf(MULTI_BOT_FROM_TIER))
    out.add("multi_bot");
  return out;
}

/**
 * Купленное не пропадает (правило Якова: старые клиенты сохраняют купленные
 * модули бесплатно). При любом назначении плана включённые сейчас модули,
 * которые не пришли из прежнего плана и его надбавок, переходят в
 * сохранённые (billing.grandfathered) вместе с уже сохранёнными. Так
 * понижение плана выключает модули прежнего плана, но не купленное сверх
 * него. Базовые модули есть в каждом плане, «в разработке» — не хранятся.
 * Бесплатный модуль без своей зависимости («Склад» без «Остатков» у нового
 * магазина) не куплен и не работал: с ним план не записать, поэтому не храним.
 */
export function keptModules(
  prev: ParsedPlan,
  prevBilling: BillingSettings | undefined,
  modulesOn: Partial<Record<string, boolean>>,
): ModuleKey[] {
  const fromPlan = new Set<ModuleKey>(BASE_MODULES);
  if (prev?.kind === "tier") {
    const own = planModules(prev.niche, prev.tier, undefined, undefined, prevBilling?.pro_channel);
    for (const m of own) fromPlan.add(m);
    for (const m of addonModules(prev.niche, prevBilling)) fromPlan.add(m);
  }
  const out = new Set<ModuleKey>(prevBilling?.grandfathered ?? []);
  for (const k of MODULE_KEYS)
    if (modulesOn[k] && !fromPlan.has(k) && moduleDef(k).status === "available") out.add(k);
  const broken = (k: ModuleKey) =>
    moduleDef(k).price === null &&
    Boolean(modulesOn[k]) &&
    (moduleDef(k).requires ?? []).some((r) => !modulesOn[r]);
  return MODULE_KEYS.filter((k) => out.has(k) && !broken(k));
}

/** Модули надбавок; у консультанта без кассы — без магазина в канале. */
export function addonModules(niche: PlanNiche, billing: BillingSettings | undefined): ModuleKey[] {
  const out: ModuleKey[] = [];
  for (const a of billing?.addons ?? [])
    if (addonForNiche(a, niche))
      for (const m of ADDONS[a].modules as readonly ModuleKey[])
        if (niche !== "consultant_universal" || !SHOP_CHANNEL_MODULES.includes(m)) out.push(m);
  return out;
}

/**
 * Надбавки, которые можно купить к плану: продаются в нише и ещё не входят в
 * план (Instagram в Pro и VIP в Pro уже есть — их не предлагаем).
 */
export function availableAddons(
  niche: PlanNiche,
  tier: PlanTier,
  proChannel?: ProChannel,
): AddonKey[] {
  const inPlan = planModules(niche, tier, undefined, undefined, proChannel);
  return (Object.keys(ADDONS) as AddonKey[]).filter((a) => {
    if (!addonForNiche(a, niche)) return false;
    const mods = ADDONS[a].modules as readonly ModuleKey[];
    return mods.length === 0 || !mods.every((m) => inPlan.has(m));
  });
}

/** Надбавки клиента, за которые выставляется счёт: те, что план не покрывает сам. */
export function billableAddons(
  niche: PlanNiche,
  tier: PlanTier,
  addons: readonly AddonKey[] | undefined,
  proChannel?: ProChannel,
): AddonKey[] {
  const can = new Set(availableAddons(niche, tier, proChannel));
  return (addons ?? []).filter((a) => can.has(a));
}

/**
 * Полный набор флагов `bots.modules` для клиента на плане: план ∪ надбавки ∪
 * сохранённые модули. Всё прочее выключено — понижение плана выключает то,
 * что в новый план не входит. Для `custom` и клиента без плана — null:
 * модули остаются такими, как их выставил оператор.
 */
export function effectiveModules(
  plan: ParsedPlan,
  billing: BillingSettings | undefined,
  sale: CoursesSale = COURSES_SALE,
  vertical?: string | null,
): Record<ModuleKey, boolean> | null {
  if (!plan || plan.kind !== "tier") return null;
  const on = planModules(plan.niche, plan.tier, sale, vertical, billing?.pro_channel);
  for (const m of addonModules(plan.niche, billing)) on.add(m);
  for (const m of billing?.grandfathered ?? []) on.add(m);
  if (sale === "off") on.delete("courses");
  const out = {} as Record<ModuleKey, boolean>;
  for (const k of MODULE_KEYS) out[k] = on.has(k) && moduleDef(k).status === "available";
  return out;
}

/** Включённые модули, чьи зависимости выключены, — для проверки перед записью. */
export function missingRequirements(modules: Record<ModuleKey, boolean>): string[] {
  const out: string[] = [];
  for (const k of MODULE_KEYS)
    if (modules[k])
      for (const r of moduleDef(k).requires ?? [])
        if (!modules[r as ModuleKey]) out.push(`${k} → ${r}`);
  return out;
}

/** Лимиты месяца: индивидуальные поверх плана; без плана (или custom) — null, не ограничиваем. */
export function planLimits(
  plan: ParsedPlan,
  billing: BillingSettings | undefined,
): PlanLimits | null {
  if (!plan || plan.kind !== "tier") return null;
  const q = billing?.ai_quota;
  return {
    receiptChecks:
      q?.receipt_checks !== undefined ? q.receipt_checks : tierLimits(plan.tier).receiptChecks,
  };
}

/** Лимит исчерпан? null — без лимита. */
export function overLimit(used: number, limit: number | null | undefined): boolean {
  return typeof limit === "number" && used >= limit;
}

export type InvoiceLine = { title: string; amount: number };

/**
 * Счёт по плану: подписка за месяц, 3 месяца или год (10 месяцев вместо 12)
 * плюс подключение, если оно ещё не оплачено. При оплате от 3 месяцев
 * подключение бесплатно — строкой с нулём, чтобы это было видно в счёте.
 * Надбавки — отдельными строками по цене, которую назвал оператор.
 */
export function planInvoice(
  tier: PlanTier,
  opts: {
    period: BillingPeriod;
    withConnection: boolean;
    /** Цена плана в месяц по договору (planMonthlyPrice); нет — цена тарифа. */
    monthlyPrice?: number;
    addons?: Array<{ title: string; monthly: number }>;
    /** Скидка на подключение (приглашённому автору); только вместе с подключением, не больше его цены. */
    connectionDiscount?: { title: string; amount: number };
    /** Комиссия платформы за прошедшие месяцы (core/commission/invoice): строки с суммой в целых тенге. */
    commission?: InvoiceLine[];
  },
): { amount: number; lines: InvoiceLine[]; note: string } {
  const months = PERIOD_BILLED_MONTHS[opts.period];
  const freeConnection = opts.withConnection && connectionFree(opts.period);
  const contract =
    opts.monthlyPrice !== undefined && opts.monthlyPrice !== MONTHLY_PRICE[tier]
      ? opts.monthlyPrice
      : null;
  const lines: InvoiceLine[] = [
    {
      title:
        `План ${TIER_TITLES[tier]} ${periodTitle(opts.period)}` +
        (contract !== null ? ", цена по договору" : ""),
      amount: (contract ?? MONTHLY_PRICE[tier]) * months,
    },
  ];
  for (const a of opts.addons ?? [])
    if (a.monthly > 0) lines.push({ title: `${a.title} сверх плана`, amount: a.monthly * months });
  if (freeConnection)
    lines.push({
      title: `Подключение ${TIER_TITLES[tier]}: бесплатно при оплате от ${CONNECTION_FREE_FROM_MONTHS} месяцев`,
      amount: 0,
    });
  else if (opts.withConnection)
    lines.push({ title: `Подключение ${TIER_TITLES[tier]}`, amount: CONNECTION_PRICE[tier] });
  const off = opts.withConnection && !freeConnection ? opts.connectionDiscount : undefined;
  if (off && off.amount > 0)
    lines.push({ title: off.title, amount: -Math.min(off.amount, CONNECTION_PRICE[tier]) });
  for (const c of opts.commission ?? []) if (c.amount > 0) lines.push(c);
  const amount = lines.reduce((s, l) => s + l.amount, 0);
  return { amount, lines, note: lines.map((l) => `${l.title}: ${l.amount} ₸`).join("; ") };
}

const addMonths = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
};
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Оплаченный период: продолжает текущую подписку без разрыва, а если она
 * уже истекла — начинается сегодня. Конец — через 1, 3 или 12 месяцев.
 */
export function nextPeriod(
  expiresAt: string | null,
  period: BillingPeriod,
  today: string,
): { start: string; end: string } {
  const exp = expiresAt ? expiresAt.slice(0, 10) : null;
  const start = exp && exp >= today ? addDays(exp, 1) : today;
  return { start, end: addDays(addMonths(start, PERIOD_MONTHS[period]), -1) };
}

/**
 * Пробный период: уровень TRIAL_TIER (Pro) ниши на TRIAL_DAYS дней, считая сегодняшний, один
 * раз на клиента. Конец включительно — как у оплаченного периода.
 */
export function trialWindow(today: string): { until: string } {
  return { until: addDays(today, TRIAL_DAYS - 1) };
}

/**
 * Продление пробного периода оператором: без разрыва с текущим, а если он
 * уже кончился — с сегодняшнего дня. Конец включительно.
 */
export function trialExtension(
  trialUntil: string,
  days: number,
  today: string,
): { start: string; end: string } {
  const start = trialUntil >= today ? addDays(trialUntil, 1) : today;
  return { start, end: addDays(start, days - 1) };
}

/**
 * Подбор плана действующему клиенту. Всё, что клиент купил по старой схеме,
 * остаётся у него бесплатно (grandfathered), поэтому уровень выше имеет
 * смысл, только если он забирает хотя бы два его модуля: ради одного
 * модуля клиента не переводят на дорогой план — модуль просто сохраняется.
 * Оператор видит подсказку и решает сам.
 */
export const UPGRADE_MIN_MODULES = 2;

export function suggestPlan(
  niche: PlanNiche,
  modulesOn: Record<string, boolean>,
): { tier: PlanTier; grandfathered: ModuleKey[]; coveredBy: Record<PlanTier, number> } {
  const on = MODULE_KEYS.filter((k) => modulesOn[k] && !BASE_MODULES.includes(k));
  const coveredBy = {} as Record<PlanTier, number>;
  for (const t of PLAN_TIERS) {
    const set = planModules(niche, t);
    coveredBy[t] = on.filter((k) => set.has(k)).length;
  }
  let tier: PlanTier = "basic";
  for (const t of PLAN_TIERS.slice(1)) {
    if (coveredBy[t] - coveredBy[tier] >= UPGRADE_MIN_MODULES) tier = t;
  }
  const set = planModules(niche, tier);
  return { tier, grandfathered: on.filter((k) => !set.has(k)), coveredBy };
}
