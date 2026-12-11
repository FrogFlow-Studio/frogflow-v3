import type { SendOutcome } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import type { SellerLang } from "../screens/screens";
import type { NotifyTarget } from "./notify";

/**
 * Утренняя сводка продавцу (056): раз в день после 9:00 по поясу магазина — вчера
 * (заказы, оплачено по валютам) и сейчас (чеки на проверке, дела, отправить,
 * ждут оплаты) и ссылка на «Сегодня». «Один раз» — claim_morning до отправки:
 * второй крон того же дня ничего не получит. Пусто и вчера, и сейчас — не шлём
 * («quiet»). «Могло дойти» не повторяем: день уже занят.
 */
export type MorningBrief = {
  day: string;
  ordersYesterday: number;
  paidYesterday: Record<string, number>;
  receiptsWaiting: number;
  casesOpen: number;
  toShip: number;
  unpaidOpen: number;
};

type L = Record<SellerLang, string>;
const T = {
  hello: {
    ru: "Доброе утро! Сводка магазина",
    kk: "Қайырлы таң! Дүкен қорытындысы",
    en: "Good morning! Shop summary",
    uz: "Xayrli tong! Do'kon xulosasi",
  },
  yesterday: {
    ru: "Вчера: заказов {n}, оплачено {paid}",
    kk: "Кеше: тапсырыстар {n}, төленді {paid}",
    en: "Yesterday: {n} orders, paid {paid}",
    uz: "Kecha: buyurtmalar {n}, to'landi {paid}",
  },
  receipts: {
    ru: "Чеков на проверке: {n}",
    kk: "Тексерудегі чектер: {n}",
    en: "Receipts to check: {n}",
    uz: "Tekshiruvdagi cheklar: {n}",
  },
  cases: {
    ru: "Дел ждут вас: {n}",
    kk: "Сізді күтіп тұрған істер: {n}",
    en: "Cases waiting for you: {n}",
    uz: "Sizni kutayotgan ishlar: {n}",
  },
  ship: {
    ru: "Заказов отправить: {n}",
    kk: "Жіберілетін тапсырыстар: {n}",
    en: "Orders to ship: {n}",
    uz: "Jo'natiladigan buyurtmalar: {n}",
  },
  unpaid: {
    ru: "Заказов ждут оплаты: {n}",
    kk: "Төлемді күтетін тапсырыстар: {n}",
    en: "Orders awaiting payment: {n}",
    uz: "To'lovni kutayotgan buyurtmalar: {n}",
  },
  open: {
    ru: "Открыть «Сегодня»",
    kk: "«Бүгін» ашу",
    en: "Open “Today”",
    uz: "«Bugun»ni ochish",
  },
} satisfies Record<string, L>;
export const MORNING_TEXTS = T;

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0)) || 0;

export function morningBriefOf(raw: Record<string, unknown>): MorningBrief {
  const paid = (raw.paid_yesterday ?? {}) as Record<string, unknown>;
  return {
    day: String(raw.day ?? ""),
    ordersYesterday: num(raw.orders_yesterday),
    paidYesterday: Object.fromEntries(Object.entries(paid).map(([c, v]) => [c, num(v)])),
    receiptsWaiting: num(raw.receipts_waiting),
    casesOpen: num(raw.cases_open),
    toShip: num(raw.to_ship),
    unpaidOpen: num(raw.unpaid_open),
  };
}

/** Вчера ничего и сейчас ничего не ждёт — сводку не шлём. */
export function morningQuiet(b: MorningBrief): boolean {
  return (
    b.ordersYesterday === 0 &&
    Object.values(b.paidYesterday).every((v) => v === 0) &&
    b.receiptsWaiting + b.casesOpen + b.toShip + b.unpaidOpen === 0
  );
}

export function morningText(b: MorningBrief, lang: SellerLang, url: string): string {
  const paid =
    Object.entries(b.paidYesterday)
      .filter(([, v]) => v !== 0)
      .map(([c, v]) => `${(v / 100).toFixed(2)} ${c}`)
      .join(", ") || "0";
  const lines = [
    `${T.hello[lang]} · ${b.day}`,
    T.yesterday[lang].replace("{n}", String(b.ordersYesterday)).replace("{paid}", paid),
  ];
  const now: [keyof typeof T, number][] = [
    ["receipts", b.receiptsWaiting],
    ["cases", b.casesOpen],
    ["ship", b.toShip],
    ["unpaid", b.unpaidOpen],
  ];
  for (const [k, n] of now) if (n > 0) lines.push(`• ${T[k][lang].replace("{n}", String(n))}`);
  lines.push(`${T.open[lang]}: ${url}`);
  return lines.join("\n");
}

export type MorningReport = {
  sent: number;
  quiet: number;
  failed: number;
  unknown: number;
  notDue: number;
  /** Тихие часы или отпуск продавца (057): день не занят, сводка придёт позже или после отпуска. */
  held: number;
  skippedBudget: number;
};

export async function runMorning(deps: {
  db: V4Db;
  botIds: readonly string[];
  target: (botId: string) => NotifyTarget | null;
  panelUrl: string;
  now?: () => number;
  budgetMs?: number;
  perSendMs?: number;
}): Promise<MorningReport> {
  const now = deps.now ?? Date.now;
  const started = now();
  const budget = deps.budgetMs ?? 100_000;
  const perSend = deps.perSendMs ?? 10_000;
  const r: MorningReport = {
    sent: 0,
    quiet: 0,
    failed: 0,
    unknown: 0,
    notDue: 0,
    held: 0,
    skippedBudget: 0,
  };
  for (const botId of deps.botIds) {
    // Не успеваем — день не занимаем: следующий крон этого утра пришлёт.
    if (now() - started > budget - perSend) {
      r.skippedBudget++;
      continue;
    }
    const when = new Date(now()).toISOString();
    if (
      (await deps.db.call("seller_quiet", { p_bot_id: botId, p_now: when }))[0]?.seller_quiet ===
      true
    ) {
      r.held++;
      continue;
    }
    const raw = (
      await deps.db.call("claim_morning", {
        p_bot_id: botId,
        p_now: when,
      })
    )[0]?.claim_morning as Record<string, unknown> | null | undefined;
    if (!raw) {
      r.notDue++;
      continue;
    }
    const brief = morningBriefOf(raw);
    const finish = (outcome: SendOutcome | "quiet") =>
      deps.db.call("finish_morning", { p_bot_id: botId, p_day: brief.day, p_outcome: outcome });
    if (morningQuiet(brief)) {
      await finish("quiet");
      r.quiet++;
      continue;
    }
    const target = deps.target(botId);
    if (!target) {
      await finish("failed");
      r.failed++;
      continue;
    }
    let outcome: SendOutcome;
    try {
      outcome = await target.send(
        morningText(brief, target.lang, deps.panelUrl),
        AbortSignal.timeout(perSend),
      );
    } catch {
      outcome = "unknown";
    }
    await finish(outcome);
    r[outcome === "sent" ? "sent" : outcome === "failed" ? "failed" : "unknown"]++;
  }
  return r;
}
