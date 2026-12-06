import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Код v4, до которого не доходит ни один маршрут (разбор 06.12, 35.1–35.3).
 * Модуль, который не импортирует ни одна страница, API или крон, и экспорт,
 * который никто вне тестов не зовёт, — это либо функция, которую не подключили,
 * либо мёртвый код. Каждый такой — в списке ниже с этапом плана, где его
 * подключат или удалят (studio-exchange claude/v4/fix-plan-2026-12-06.md).
 * Новый неподключённый код тест не пускает; подключённый — требует убрать из списка.
 * «ИИ» — ждёт конца всех работ (решение Якова 06.12); «тест» — нужен только тестам.
 */
const UNWIRED: Record<string, string> = {
  // этап 2
  "src/v4/channels/comments.ts:noteExternalDm": "этап 2",
  "src/v4/channels/funnel.ts:funnelScreen": "этап 2",
  // этап 3
  "src/v4/core/money/money.ts:createOrder": "этап 3",
  "src/v4/core/money/money.ts:recordChargeback": "этап 3",
  "src/v4/core/platform.ts:recordPlatformPayment": "этап 3",
  "src/v4/seller/chat-invoice.ts": "этап 3",
  "src/v4/seller/chat-invoice.ts:payChatInvoice": "этап 3",
  "src/v4/seller/friday.ts": "этап 3",
  "src/v4/seller/friday.ts:grantReferralBonus": "этап 3",
  "src/v4/seller/friday.ts:moneyFace": "этап 3",
  "src/v4/seller/friday.ts:saveReferral": "этап 3",
  "src/v4/seller/milestone.ts:earnPoints": "этап 3",
  "src/v4/seller/milestone.ts:pointsLine": "этап 3",
  // этап 4
  "src/v4/core/access/access.ts:cabinetItems": "этап 4",
  "src/v4/core/access/access.ts:revokeAccess": "этап 4",
  "src/v4/core/platform.ts:cutoverDecision": "этап 4",
  "src/v4/core/platform.ts:vipActiveAccess": "этап 4",
  "src/v4/screens/school-stock.ts:accessClosedCard": "этап 4",
  "src/v4/screens/school-stock.ts:flowerCard": "этап 4",
  "src/v4/screens/school-stock.ts:fulfillmentDelivery": "этап 4",
  "src/v4/screens/school-stock.ts:partialOrderCard": "этап 4",
  "src/v4/screens/school-stock.ts:zoneButton": "этап 4",
  "src/v4/seller/day-summary.ts": "этап 4",
  "src/v4/seller/day-summary.ts:claimDaySummary": "этап 4",
  "src/v4/seller/streams.ts:STREAMS_MAX": "этап 4",
  "src/v4/seller/streams.ts:studentLessons": "этап 4",
  "src/v4/transfer/apply.ts": "этап 4",
  "src/v4/transfer/apply.ts:revertTransferBalance": "этап 4",
  "src/v4/transfer/cutover.ts": "этап 4",
  "src/v4/transfer/cutover.ts:canCutOver": "этап 4",
  "src/v4/transfer/cutover.ts:servedByAfter": "этап 4",
  "src/v4/transfer/plan.ts": "этап 4",
  "src/v4/transfer/plan.ts:planTransfer": "этап 4",
  "src/v4/transfer/read-v3.server.ts": "этап 4",
  "src/v4/transfer/read-v3.server.ts:readV3Promos": "этап 4",
  "src/v4/transfer/read-v3.server.ts:readV3Snapshot": "этап 4",
  "src/v4/transfer/shop-carry.ts": "этап 4",
  "src/v4/transfer/shop-carry.ts:applyShopCarry": "этап 4",
  // этап 5
  "src/app/admin/v4-milestone.functions.ts:v4DealsFn": "этап 5",
  "src/app/admin/v4-milestone.functions.ts:v4ProfitFn": "этап 5",
  "src/app/admin/v4-friday.functions.ts": "этап 5",
  "src/app/admin/v4-milestone.functions.ts": "этап 5",
  "src/app/admin/v4-wednesday.functions.ts": "этап 5",
  "src/v4/agent/conversation.ts:blockBuyer": "этап 5",
  "src/v4/agent/conversation.ts:forgetBuyer": "этап 5",
  "src/v4/agent/conversation.ts:unblockBuyer": "этап 5",
  "src/v4/core/platform.ts:addLesson": "этап 5",
  "src/v4/core/platform.ts:enqueueBroadcast": "этап 5",
  "src/v4/core/platform.ts:enterGiveaway": "этап 5",
  "src/v4/core/platform.ts:marketProducts": "этап 5",
  "src/v4/core/platform.ts:setMarketListing": "этап 5",
  "src/v4/screens/console.ts:admitV4Shop": "этап 5",
  "src/v4/screens/console.ts:claimOperatorDigest": "этап 5",
  "src/v4/screens/school-stock.ts:SCHOOL_OPEN": "этап 5",
  "src/v4/screens/school-stock.ts:revenueText": "этап 5",
  "src/v4/screens/school-stock.ts:staleText": "этап 5",
  "src/v4/screens/seller-day.ts:SETTINGS_LINKS": "этап 5",
  "src/v4/screens/talk-filters.ts:mineTalks": "этап 5",
  "src/v4/screens/talk-filters.ts:needsRemindConfirm": "этап 5",
  "src/v4/screens/talk-filters.ts:staffDesk": "этап 5",
  "src/v4/screens/talk-filters.ts:waitingTalks": "этап 5",
  "src/v4/seller/day-check.ts:shopToday": "этап 5",
  "src/v4/seller/friday.ts:channelQuietText": "этап 5",
  "src/v4/seller/friday.ts:documentText": "этап 5",
  "src/v4/seller/friday.ts:needsTemplateConfirm": "этап 5",
  "src/v4/seller/friday.ts:nicheExample": "этап 5",
  "src/v4/seller/friday.ts:packingCard": "этап 5",
  "src/v4/seller/friday.ts:sendPackingPhoto": "этап 5",
  "src/v4/seller/friday.ts:videoCard": "этап 5",
  "src/v4/seller/milestone.ts:bundleCard": "этап 5",
  "src/v4/seller/milestone.ts:dealStepText": "этап 5",
  "src/v4/seller/milestone.ts:raffleWinnerText": "этап 5",
  // ИИ
  "src/v4/agent/anthropic.server.ts": "ИИ",
  "src/v4/agent/anthropic.server.ts:FAST_AGENT_MODEL": "ИИ",
  "src/v4/agent/anthropic.server.ts:anthropicAgentModel": "ИИ",
  "src/v4/agent/conversation.ts:aiValueReport": "ИИ",
  "src/v4/agent/gates.ts": "ИИ",
  "src/v4/agent/gates.ts:buyerHearsModel": "ИИ",
  "src/v4/agent/speech.server.ts": "ИИ",
  "src/v4/agent/speech.server.ts:whisperTranscriber": "ИИ",
  "src/v4/agent/wallet.ts:newMarkupState": "ИИ",
  "src/v4/core/cases/cases.ts:botMayReply": "ИИ",
  "src/v4/core/depth.ts:acceptExamCandidate": "ИИ",
  "src/v4/core/depth.ts:catalogSearchMode": "ИИ",
  "src/v4/core/depth.ts:findProductsWide": "ИИ",
  "src/v4/core/depth.ts:listExamCandidates": "ИИ",
  "src/v4/core/depth.ts:readWalletDrift": "ИИ",
  "src/v4/seller/offers.ts:attachOffers": "ИИ",
  // тест
  // Истечение заказов делает v4.tick (крон «tick»); обёртка — для тестов.
  "src/v4/core/money/money.ts:expireOrders": "тест",
  "src/v4/core/db.ts:resetV4SchemaCheck": "тест",
  "src/v4/jobs/morning.ts:MORNING_TEXTS": "тест",
  "src/v4/jobs/notify.ts:NOTIFY_TEXTS": "тест",
  "src/v4/screens/desks.ts": "тест",
  "src/v4/screens/desks.ts:deskOf": "тест",
  "src/v4/test/kopilka.ts": "тест",
  "src/v4/test/pg.ts": "тест",
};

const ROOT = resolve(__dirname, "../..");
const SRC = join(ROOT, "src");

function files(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

const IMPORT =
  /(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

function resolveSpec(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  else return null;
  for (const c of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ])
    if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

const all = files(SRC).filter((f) => !f.endsWith("routeTree.gen.ts"));
const text = new Map(all.map((f) => [f, readFileSync(f, "utf8")]));
const rel = (f: string) => relative(ROOT, f).split("\\").join("/");
const ours = (f: string) => /^src\/(v4\/|app\/(admin|operator)\/v4-)/.test(rel(f));

function unreached(): string[] {
  const graph = new Map<string, string[]>();
  for (const [f, s] of text) {
    const deps: string[] = [];
    for (const m of s.matchAll(IMPORT)) {
      if (/^\s*import\s+type\b/.test(m[0])) continue;
      const r = resolveSpec(f, m[1] ?? m[2] ?? "");
      if (r) deps.push(r);
    }
    graph.set(f, deps);
  }
  const seen = new Set<string>();
  const stack = all.filter(
    (f) => rel(f).startsWith("src/routes/") || /src\/(router|start|server)\b/.test(rel(f)),
  );
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    stack.push(...(graph.get(f) ?? []));
  }
  return all.filter((f) => ours(f) && !seen.has(f)).map(rel);
}

function unusedExports(): string[] {
  const prod = all.filter((f) => !rel(f).startsWith("src/v4/test/"));
  const out: string[] = [];
  for (const f of prod.filter(ours)) {
    for (const m of text
      .get(f)!
      .matchAll(/^export\s+(?:async\s+)?(?:function|const|class|let)\s+(\w+)/gm)) {
      const name = m[1]!;
      const word = new RegExp(`\\b${name}\\b`, "g");
      const used = prod.some((g) =>
        g === f ? (text.get(g)!.match(word)?.length ?? 0) > 1 : word.test(text.get(g)!),
      );
      if (!used) out.push(`${rel(f)}:${name}`);
    }
  }
  return out;
}

describe("неподключённый код v4 (35.1–35.3)", () => {
  const found = [...unreached(), ...unusedExports()].sort();

  it("новый код, до которого не доходит прод, подключить или удалить", () => {
    expect(found.filter((k) => !(k in UNWIRED))).toEqual([]);
  });

  it("подключённое или удалённое убрать из списка", () => {
    expect(Object.keys(UNWIRED).filter((k) => !found.includes(k))).toEqual([]);
  });
});

/**
 * Копии v3 (разбор 06.12, 35.4–35.10): у v4 своя одна копия трек-номера, промокодов,
 * промпта продавца, повтора заказа, воронки, расшифровки голоса и помощника. Копии v3
 * уходят вместе с v3 после выхода v4; v4 их не импортирует, чтобы не завелась третья.
 */
const V3_TWINS = [
  "@/core/orders/tracking",
  "@/core/discounts/",
  "@/core/consultant/prompt",
  "@/core/consultant/pricelist/prompt",
  "@/core/orders/reorder",
  "@/core/storefront/reorder",
  "@/core/analytics/funnel",
  "@/core/courses/funnel",
  "@/core/funnel/",
  "@/core/speech/",
  "@/core/assistant/",
];

describe("v4 не тянет копии v3 (35.4–35.10)", () => {
  it("ни один файл v4 не импортирует двойника из v3", () => {
    const hits: string[] = [];
    for (const [f, s] of text) {
      // Перенос читает v3 по назначению.
      if (!ours(f) || rel(f) === "src/v4/transfer/read-v3.server.ts") continue;
      for (const m of s.matchAll(IMPORT)) {
        const spec = m[1] ?? m[2] ?? "";
        if (V3_TWINS.some((t) => spec === t || spec.startsWith(t.endsWith("/") ? t : `${t}.`)))
          hits.push(`${rel(f)} → ${spec}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

/**
 * Граница v4 и остального дерева (разбор 06.12, 2.10, 2.11). v4 берёт из общего кода
 * только то, что в списке, с причиной. Админку (`@/app/*`) код v4 не импортирует:
 * каналы и ядро v4 не зависят от страниц.
 */
const SHARED: Record<string, string> = {
  "@/config/env": "платформа: окружение",
  "@/lib/server-failure": "платформа: ошибки наружу",
  "@/lib/errors": "платформа: журнал ошибок",
  "@/lib/hash": "платформа: хеш",
  "@/lib/preview": "платформа: превью только на чтение",
  "@/lib/read-capped": "платформа: чтение с потолком",
  "@/core/tenant/resolve.server": "платформа: контекст магазина",
  "@/core/tenant/types": "платформа: типы магазина",
  "@/core/tenant/custom-domain": "платформа: адрес витрины",
  "@/core/tenant/directory": "платформа: какая платформа отвечает за магазин (laneOf)",
  "@/core/db/client.server": "платформа: клиент базы",
  "@/core/db/page": "платформа: постраничное чтение",
  "@/core/auth/roles": "платформа: роли",
  "@/core/settings/settings": "платформа: настройки магазина",
  "@/core/notify/recipients": "платформа: кому уведомлять",
  "@/core/catalog/image-url": "платформа: адрес картинки",
  "@/core/storefront/consent": "платформа: согласие покупателя",
  "@/channels/telegram/api": "клиент Telegram",
  "@/channels/telegram/update/payments": "клиент Telegram: скачать файл",
  "@/channels/telegram/vip/group": "клиент Telegram: число участников группы",
  "@/channels/zernio/api.server": "клиент Zernio",
  "@/channels/zernio/errors": "клиент Zernio: разбор ошибок",
  "@/channels/zernio/automations.server": "Zernio: мета правил комментариев (решение 06.12)",
  "@/core/instagram/comment-rules": "Zernio: вторая ступень и пауза резерва",
  "@/core/payments/payment": "шлюзы: ключи магазина",
  "@/core/payments/stripe": "шлюз Stripe",
  "@/core/payments/robokassa": "шлюз Robokassa",
  "@/core/payments/prodamus": "шлюз Продамус",
  "@/core/payments/nowpayments": "шлюз NOWPayments",
  "@/core/payments/kaspi-apipay": "шлюз Kaspi",
  "@/core/fulfillment/fulfillment": "доставка: зоны и настройки магазина",
  "@/core/fulfillment/pure": "доставка: даты в поясе магазина",
  "@/core/fulfillment/closed-days": "доставка: выходные дни",
  "@/core/consultant/profile": "перенос: анкета v3",
  "@/core/consultant/knowledge": "перенос: знания v3",
  "@/core/discounts/promo-once": "перенос: промокоды v3",
  "@/core/consultant/engine.server": "ИИ: цена вызова",
  "@/core/ai/pure": "ИИ: параметры модели",
};

describe("граница v4 (2.10, 2.11)", () => {
  const imports = new Map<string, string[]>();
  for (const [f, s] of text) {
    if (!rel(f).startsWith("src/v4/") || rel(f).startsWith("src/v4/test/")) continue;
    for (const m of s.matchAll(IMPORT)) {
      const spec = m[1] ?? m[2] ?? "";
      if (!spec.startsWith("@/") || spec.startsWith("@/v4/")) continue;
      imports.set(spec, [...(imports.get(spec) ?? []), rel(f)]);
    }
  }

  it("v4 не импортирует админку и страницы", () => {
    expect([...imports.keys()].filter((s) => s.startsWith("@/app/"))).toEqual([]);
  });

  it("всё общее, что берёт v4, в списке с причиной; лишнее из списка убрано", () => {
    expect([...imports.keys()].filter((s) => !(s in SHARED)).sort()).toEqual([]);
    expect(Object.keys(SHARED).filter((s) => !imports.has(s))).toEqual([]);
  });
});

/**
 * Один создатель заказа (разбор 06.12, 2.1, 2.7). Чат и Mini App идут через предложение
 * (`claim_offer`), сайт — через `place_order`; оба кончаются в `v4.create_order`.
 * Строку в `v4.orders` вставляет только она; набор (`buy_bundle`) с 087 тоже идёт
 * через неё и только ставит свою цену. Проверяется последнее тело каждой функции.
 */
describe("один создатель заказа (2.1, 2.7)", () => {
  it("строку заказа вставляет только create_order", () => {
    const dir = join(ROOT, "migrations/v4");
    const last = new Map<string, string>();
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".sql") && !n.endsWith(".down.sql"))
      .sort()) {
      const sql = readFileSync(join(dir, name), "utf8");
      for (const fn of sql.split(/create or replace function /i).slice(1))
        last.set(fn.slice(0, fn.indexOf("(")).trim(), fn);
    }
    const makers = [...last]
      .filter(([, fn]) => /insert into v4\.orders\s*\(/i.test(fn))
      .map(([name]) => name);
    expect(makers.sort()).toEqual(["v4.create_order"]);
  });
});

describe("флаг v4 читается одной функцией (1.12, 1.13)", () => {
  it('нигде, кроме directory.ts, нет сравнения served_by с "v4" руками', () => {
    const hits = [...text]
      .filter(
        ([f, s]) =>
          !rel(f).endsWith("core/tenant/directory.ts") && /served_by\s*[!=]==\s*"v4"/.test(s),
      )
      .map(([f]) => rel(f));
    expect(hits).toEqual([]);
  });
});

describe("v4 не пишет схему v3 (2.13)", () => {
  it("ни код v4, ни его миграции не меняют таблицы public", () => {
    const WRITE = /\b(update|insert\s+into|delete\s+from)\s+public\./i;
    const code = [...text]
      .filter(([f, s]) => rel(f).startsWith("src/v4/") && !/\.test\.ts$/.test(f) && WRITE.test(s))
      .map(([f]) => rel(f));
    const dir = join(ROOT, "migrations/v4");
    const sql = readdirSync(dir)
      .filter((n) => n.endsWith(".sql") && !n.endsWith(".down.sql"))
      .filter((n) => WRITE.test(readFileSync(join(dir, n), "utf8")));
    expect([...code, ...sql]).toEqual([]);
  });
});
