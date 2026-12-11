import type { AutomationApi } from "./automations.server";

/**
 * Темп фоновых запросов к Zernio. Лимит Zernio — 60 запросов в минуту на весь
 * ключ, ключ один на всех клиентов, и в него же ходят живые ответы покупателям.
 * Резервный крон Comment-to-DM (раз в 2 минуты) раньше читал комментарии и
 * логи правил без остановки до 429: 07.12 прогон за 21 с прошёл 3 правила из
 * 20 и выбрал лимит, а 283 из 288 отказов 429 за 4 дня пришлись на чётные
 * минуты, 30–60 с от начала, — ровно на этот крон. Ответы AATeach и BOVI в эти
 * секунды терялись.
 *
 * Счётчик ставит паузу между запросами (`gapMs`) и ограничивает чтения за
 * запуск (`maxReads`): крон забирает не больше ~24 запросов за 2 минуты, а
 * остальная минута ключа остаётся живым ответам. Обрываются только чтения
 * обхода (правила, логи, комментарии). Отправки (ответ в Direct, публичный
 * ответ) и чтение хвоста переписки внутри отправки счётчик только учитывает и
 * ставит в темп: бронь уже поставлена, оборвать отправку на полпути хуже, чем
 * превысить счёт на несколько запросов.
 */
export const FALLBACK_READS_PER_RUN = 24;
export const FALLBACK_REQUEST_GAP_MS = 1_500;

/** Чтения на этот запуск кончились: правило ждёт следующего запуска. */
export class ReadBudgetSpent extends Error {
  constructor() {
    super("лимит чтений Zernio на этот запуск исчерпан");
    this.name = "ReadBudgetSpent";
  }
}

export type ZernioReadMeter = {
  /** Сколько запросов уже сделано за запуск (чтения и отправки). */
  readonly used: number;
  /** Сколько чтений осталось. */
  readsLeft(): number;
  /** Перед чтением: пауза и учёт; нет запаса — ReadBudgetSpent. */
  beforeRead(): Promise<void>;
  /** Перед отправкой: только пауза и учёт. */
  beforeWrite(): Promise<void>;
};

export function zernioReadMeter(
  opts: {
    maxReads?: number;
    gapMs?: number;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): ZernioReadMeter {
  const maxReads = opts.maxReads ?? FALLBACK_READS_PER_RUN;
  const gapMs = opts.gapMs ?? FALLBACK_REQUEST_GAP_MS;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let reads = 0;
  let used = 0;
  let lastAt: number | null = null;
  // Очередь: параллельные вызовы (комментарии и логи правила разом) идут по одному, через gap.
  let chain: Promise<void> = Promise.resolve();
  const pace = () => {
    const turn = chain.then(async () => {
      if (lastAt !== null) {
        const wait = lastAt + gapMs - now();
        if (wait > 0) await sleep(wait);
      }
      lastAt = now();
      used++;
    });
    chain = turn.catch(() => undefined);
    return turn;
  };
  return {
    get used() {
      return used;
    },
    readsLeft: () => Math.max(0, maxReads - reads),
    beforeRead: async () => {
      if (reads >= maxReads) throw new ReadBudgetSpent();
      reads++;
      await pace();
    },
    beforeWrite: pace,
  };
}

/**
 * Тот же AutomationApi, но каждый запрос — через счётчик. Страницы
 * комментариев считаются по одной: перед второй и дальше api.comments
 * зовёт beforePage.
 */
export function meteredAutomationApi(api: AutomationApi, meter: ZernioReadMeter): AutomationApi {
  const read =
    <A extends unknown[], R>(fn: (...a: A) => Promise<R>) =>
    async (...a: A): Promise<R> => {
      await meter.beforeRead();
      return fn(...a);
    };
  const write =
    <A extends unknown[], R>(fn: (...a: A) => Promise<R>) =>
    async (...a: A): Promise<R> => {
      await meter.beforeWrite();
      return fn(...a);
    };
  return {
    ...api,
    list: read(api.list),
    logs: read(api.logs),
    // Хвост переписки читается уже внутри отправки второго сообщения: не обрываем, только темп.
    tail: write(api.tail),
    create: write(api.create),
    update: write(api.update),
    remove: write(api.remove),
    privateReply: write(api.privateReply),
    publicReply: write(api.publicReply),
    inbox: write(api.inbox) as AutomationApi["inbox"],
    comments: async (postId, accountId, shouldStop) => {
      await meter.beforeRead();
      return api.comments(postId, accountId, shouldStop, meter.beforeRead);
    },
  };
}
