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
 * Сделки и наборы в панели — действия помощника (`assistant/actions.ts`), отдельной страницы нет.
 */
const UNWIRED: Record<string, string> = {
  // Решения Якова 12.12: воронки — после переезда; наборы — модуль, которого в v4 нет,
  // заводится по спросу первых переехавших клиентов (studio-exchange, modules-parity).
  "src/v4/channels/funnel.ts:funnelScreen": "после переезда",
  "src/v4/seller/milestone.ts:bundleCard": "после переезда",
  // розыгрыш (092): пересчёт выбора по зерну — сверка с v3 в тестах; страница итогов показывает зерно и хеш
  "src/v4/channels/buyer-texts.ts:PHRASES": "тест",
  "src/v4/screens/panel-texts.ts:PANEL_PAGES": "тест",
  "src/v4/core/giveaways.ts:listHashOf": "тест",
  "src/v4/core/giveaways.ts:rankBuyers": "тест",
  // сверка кронов v3 и v4 (этап 8): реестр, который держит тест, в прод не идёт
  "src/v4/jobs/cron-parity.ts": "тест",
  "src/v4/jobs/cron-parity.ts:CRON_PARITY": "тест",
  // площадка: общий каталог магазинов — решение после выхода v4
  "src/v4/core/platform.ts:marketProducts": "площадка",
  "src/v4/core/platform.ts:setMarketListing": "площадка",
  // ИИ
  // Остаток ИИ-баланса переносится вместе с ИИ (prepareMove — withBalance: false);
  // его откат нужен, когда перенос начнёт переносить баланс.
  "src/v4/transfer/apply.ts:revertTransferBalance": "ИИ",
  // ИИ-продавец покупателю: обходной adaptDirect убран (5.5), до живого пути он не
  // доходил; войдёт в shopTurn вместе с ИИ-пунктами (4.7, 9.12).
  "src/v4/channels/reply.ts:outboundOf": "ИИ",
  "src/v4/seller/milestone.ts:dealStepText": "ИИ",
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
  "src/v4/core/platform.ts:addLesson": "тест",
  // Заказ в проде создаёт предложение и place_order (ход), createOrder — короткий путь
  // тестов. Возврат платежа банком и оплату счёта платформы v4 в проде пока не пишет
  // никто (биллинг платформы — v3); обёртки готовят такие строки книги для тестов пульта.
  "src/v4/core/money/money.ts:createOrder": "тест",
  "src/v4/core/money/money.ts:recordChargeback": "тест",
  "src/v4/core/platform.ts:recordPlatformPayment": "тест",
  // Истечение заказов делает v4.tick (крон «tick»); обёртка — для тестов.
  "src/v4/core/money/money.ts:expireOrders": "тест",
  "src/v4/core/db.ts:resetV4SchemaCheck": "тест",
  "src/v4/jobs/morning.ts:MORNING_TEXTS": "тест",
  "src/v4/jobs/notify.ts:NOTIFY_TEXTS": "тест",
  "src/v4/channels/pay-page.ts:PAY_PAGE_TEXTS": "тест",
  "src/v4/test/kopilka.ts": "тест",
  "src/v4/test/public-v3.ts": "тест",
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
  "@/core/modules/registry": "платформа: модули тарифа (что включено магазину)",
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
  "@/channels/zernio/inbox-poll":
    "Zernio: добор пропущенных сообщений (5.9) — какое входящее без ответа",
  "@/channels/zernio/inbox-poll.server":
    "Zernio: добор пропущенных сообщений (5.9) — аккаунты и событие опроса",
  "@/channels/zernio/inbox-types": "Zernio: тип сообщения ящика для добора (5.9)",
  "@/channels/zernio/message":
    "Zernio: где лежит нажатие кнопки (корень события, как в v3) — один разбор на обе версии (34.4)",
  "@/channels/zernio/platform": "Zernio: тип площадки для добора (5.9)",
  "@/core/instagram/comment-rules": "Zernio: вторая ступень и пауза резерва",
  "@/core/payments/payment": "шлюзы: ключи магазина",
  "@/core/payments/stripe": "шлюз Stripe",
  "@/core/payments/robokassa": "шлюз Robokassa",
  "@/core/payments/prodamus": "шлюз Продамус",
  "@/core/payments/nowpayments": "шлюз NOWPayments",
  "@/core/payments/kaspi-apipay": "шлюз Kaspi",
  "@/core/payments/stars": "звёзды Telegram: курс и пересчёт долга",
  "@/core/fulfillment/fulfillment": "доставка: зоны и настройки магазина",
  "@/core/fulfillment/pure": "доставка: даты в поясе магазина",
  "@/core/fulfillment/closed-days": "доставка: выходные дни",
  "@/core/fulfillment/free-delivery": "доставка: пороги бесплатной доставки из настроек (141)",
  "@/core/similar/similar": "перенос: ключ и разбор «Похожих материалов» v3 (145)",
  "@/core/customers/opt-out": "слова «стоп», «отписаться», «подписаться» — как в v3 (149)",
  "@/core/funnel/birthday": "перенос: ключ и разбор поздравления и дат рождения v3 (143)",
  "@/core/pricing/pricing": "доставка: домашняя валюта продавца для цены зоны (119)",
  "@/core/consultant/profile": "перенос: анкета v3",
  "@/core/consultant/knowledge": "перенос: знания v3",
  "@/core/discounts/promo-once": "перенос: промокоды v3",
  "@/core/discounts/discounts": "перенос: потолок списания баллов v3 (121)",
  "@/core/bundles/bundle": "перенос: составы наборов v3 (122)",
  "@/core/catalog/subscription": "перенос: сроки товаров-подписок v3 (123)",
  "@/core/reviews/ask": "перенос: срок просьбы оценить v3 (124)",
  "@/core/winback/winback": "перенос: возвратные продажи v3 (125)",
  "@/core/helpdesk/tickets": "перенос: ключи и статусы обращений v3 (127)",
  "@/core/helpdesk/overdue": "перенос: срок напоминания об обращениях v3 (127)",
  "@/core/crm/webhook":
    "вебхук CRM (128): та же проверка адреса https без внутренней сети и перенос настройки v3",
  "@/core/pipeline/stages": "перенос: заявки воронки v3 (131)",
  "@/core/offers/offers": "перенос: ограниченные предложения v3 (132)",
  "@/core/quiz/pure": "квиз-подбор: разбор и подбор по тегам — одна логика с v3 (126)",
  "@/core/orders/order-model": "перенос: какие заказы v3 ещё открыты",
  "@/core/courses/course": "перенос: курсы v3 (17.10)",
  "@/core/courses/cohort": "перенос: потоки курсов v3 (17.10)",
  "@/core/courses/run.server": "перенос: прохождения курсов v3 (17.10)",
  "@/core/courses/db.server": "перенос: чтение курсов v3 кусками (17.10)",
  "@/core/courses/lesson-by-bot":
    "урок сообщением боту (172): разбор ссылки и номера урока из подписи — как v3, чистые функции",
  "@/core/courses/lesson-quiz":
    "тест к уроку: разбор, вопросы без ответов и оценка — одна логика с v3 (156)",
  "@/core/ai/client.server": "ИИ: общий клиент (шлюз Vercel, обход на Gemini), разбор 20.8",
  "@/core/ai/price": "ИИ: ставки моделей, одна таблица с v3, разбор 20.9",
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
  // Одно исключение — откат магазина на v3 (дыра 19, миграция 159): в этот миг магазин
  // возвращается к v3, и то, что приняла v4, переносится туда одной операцией оператора.
  // Пока магазин обслуживает v4, ни код, ни функции v4 public не пишут.
  const ROLLBACK = new Set(["159-rollback-carry.sql", "173-rollback-all-langs.sql"]);
  it("ни код v4, ни его миграции не меняют таблицы public (кроме отката на v3)", () => {
    const WRITE = /\b(update|insert\s+into|delete\s+from)\s+public\./i;
    const code = [...text]
      .filter(
        ([f, s]) =>
          rel(f).startsWith("src/v4/") &&
          !rel(f).startsWith("src/v4/test/") &&
          !/\.test\.ts$/.test(f) &&
          WRITE.test(s),
      )
      .map(([f]) => rel(f));
    const dir = join(ROOT, "migrations/v4");
    const sql = readdirSync(dir)
      .filter((n) => n.endsWith(".sql") && !n.endsWith(".down.sql") && !ROLLBACK.has(n))
      .filter((n) => WRITE.test(readFileSync(join(dir, n), "utf8")));
    expect([...code, ...sql]).toEqual([]);
  });
});
