/**
 * Спорные ходы — малой модели (этап 5 переделки консультанта, 19.12).
 *
 * Словари policy.ts решают ход в одну сторону, а иногда в сообщении сразу
 * два сигнала: «дорого, но беру», «сколько будет, если закажу два?»,
 * «менеджер может посчитать доставку?», жалоба вместе с новым заказом. Тогда
 * код не угадывает, а спрашивает Haiku одним словом, о чём сообщение. Запрос
 * короткий (около 300 токенов) и только на спорных ходах: на остальных
 * задержки и расхода нет. Модель не ответила или ответила не из списка — ход
 * идёт по словарям, как раньше.
 */
import { buyWord, customerSignedOff, priceAsked, wholesaleSignal } from "./customer-signals";
import { complaintSignal, expensiveSignal } from "./playbooks";
import type { PlanTurn } from "./policy";

/** Малая модель для разбора спорного хода. */
export const CLASSIFY_MODEL = "claude-haiku-5-5";
/** Сколько ждём малую модель: дольше — ход идёт по словарям, время остаётся основному ответу. */
export const CLASSIFY_TIMEOUT_MS = 3_000;

/** Что модель может ответить: намерение хода одним словом. */
export const TURN_LABELS = [
  "buy",
  "wholesale",
  "price",
  "signoff",
  "complaint",
  "objection",
  "human",
  "question",
] as const;
export type TurnLabel = (typeof TURN_LABELS)[number];

const HUMAN_MENTION =
  /консультант|менеджер|оператор|продав(?:ец|ца)|кеңесші|сатушы|manager|operator|consultant|menejer|maslahatchi|sotuvchi/iu;

/**
 * Какие сигналы спорят в сообщении. Спор — два сигнала из разных ветвей
 * (купить и жалоба, купить и «дорого», цена и купить, прощание и «дорого»)
 * или упоминание менеджера в вопросе с подробностями.
 */
export function disputedSignals(text: string, plan: Pick<PlanTurn, "intent">): TurnLabel[] {
  if (plan.intent === "human" || plan.intent === "reaction" || plan.intent === "info") return [];
  const t = text.trim();
  if (!t) return [];
  const found = new Set<TurnLabel>();
  if (buyWord(t)) found.add("buy");
  if (wholesaleSignal(t)) found.add("wholesale");
  if (priceAsked(t)) found.add("price");
  if (customerSignedOff(t)) found.add("signoff");
  if (complaintSignal(t)) found.add("complaint");
  if (expensiveSignal(t)) found.add("objection");
  if (HUMAN_MENTION.test(t)) found.add("human");
  // Цена вместе с оптом — это опт, спорить не о чем.
  if (found.has("wholesale")) found.delete("price");
  return found.size >= 2 ? [...found] : [];
}

const SYSTEM = `Вы разбираете одно сообщение покупателя интернет-магазина (Казахстан; пишут по-русски, по-казахски, по-английски, по-узбекски). Ответьте ОДНИМ словом из списка — о чём сообщение по сути:
buy — хочет купить или оформить заказ сейчас;
wholesale — опт, покупка для бизнеса, сотрудничество;
price — спрашивает цену, ещё не решил купить;
signoff — заканчивает разговор (спасибо, подумаю, не надо);
complaint — недоволен уже сделанным заказом (брак, не пришло, возврат);
objection — сомневается из-за цены или условий, но разговор продолжает;
human — просит живого человека;
question — другой вопрос о товаре, доставке, оплате.
Только одно слово, без пояснений.`;

/** Запрос малой модели: последняя реплика бота для смысла и сообщение покупателя. */
export function classifyRequest(text: string, lastBot: string | undefined) {
  const context = lastBot?.trim()
    ? `Бот перед этим написал: «${lastBot.trim().slice(0, 300)}»\n`
    : "";
  return {
    model: CLASSIFY_MODEL,
    system: [{ type: "text" as const, text: SYSTEM }],
    messages: [
      {
        role: "user" as const,
        content: `${context}Сообщение покупателя: «${text.trim().slice(0, 500)}»`,
      },
    ],
    max_tokens: 8,
  };
}

/** Первое слово ответа, если оно из списка. */
export function parseLabel(raw: string): TurnLabel | null {
  const word =
    raw
      .trim()
      .toLowerCase()
      .match(/[a-z]+/)?.[0] ?? "";
  return (TURN_LABELS as readonly string[]).includes(word) ? (word as TurnLabel) : null;
}

/**
 * Ход после разбора малой моделью. Купить, опт, цена и прощание меняют план
 * хода; жалоба и сомнение — только карточку сценария. Просьба человека из
 * спорного хода — не прямая передача (это вопрос с подробностями): модель
 * решает сама, план не меняется.
 */
export function applyLabel(
  plan: PlanTurn,
  label: TurnLabel | null,
): { plan: PlanTurn; playbook?: "complaint" | "expensive" } {
  switch (label) {
    case "buy":
    case "wholesale":
    case "price":
      return { plan: { ...plan, intent: label, short: false } };
    case "signoff":
      return { plan: { ...plan, intent: "signoff", noQuestion: true, short: true } };
    case "complaint":
      return { plan: { ...plan, intent: "other" }, playbook: "complaint" };
    case "objection":
      return { plan: { ...plan, intent: "other" }, playbook: "expensive" };
    default:
      return { plan };
  }
}
