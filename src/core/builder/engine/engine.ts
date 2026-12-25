import type { BotSpec, Condition, Lang, LocalText, Step } from "@/core/builder/spec";
import { SYSTEM } from "./i18n";
import { money } from "./money";
import { OWNER } from "./owner-texts";
import { parseDate, parseNumber, parsePhone } from "./input";
import { render } from "./template";
import { builtinBlocks } from "./blocks/index";
import { INVITED_BY } from "./blocks/invite";
import { INVOICES, transferButton } from "./blocks/pay";
import type {
  Block,
  BotStore,
  Conversation,
  Effects,
  Job,
  Inbound,
  InFile,
  OutButton,
  OutMessage,
  OwnerNote,
  Outbox,
  Row,
  Value,
} from "./types";

export { INVOICES };

/** Сколько строк показывает выбор из таблицы за раз: у клавиатуры Telegram есть предел. */
const PICK_PAGE = 20;

/**
 * Что переживает /start: сроки доступа, выданные ссылки и перевод, который ждёт продавца.
 * Без этого клиент, начавший заново, терял бы оплаченное.
 */
const KEEP_ON_START = ["user", "_acc", "_granted", "_transfer", "_kb", INVITED_BY];

/** Сколько шагов подряд можно пройти за одно событие: защита от зацикливания. */
export const MAX_STEPS_PER_EVENT = 50;

export interface EngineOptions {
  spec: BotSpec;
  store: BotStore;
  outbox: Outbox;
  blocks?: Record<string, Block>;
  now?: () => Date;
  /** Язык записок продавцу, по умолчанию русский. */
  ownerLang?: Lang;
  /** Пауза перед повтором, если разговор менялся параллельно (подменяется в тестах). */
  sleep?: (ms: number) => Promise<void>;
  /** Отправка не удалась. Разговор уже сохранён, остальное отправляется дальше. */
  onSendError?: (e: unknown) => unknown;
  /** Адрес приложений бота внутри чата: места в зале и другие страницы. */
  appBase?: string;
  /** @username бота без «@»: ссылка «позвать друга». */
  botUsername?: string;
}

export type HandleResult =
  | {
      status: "ok";
      sent: number;
      failed: number;
      transfer?: "paid" | "already" | "asked" | "unknown";
    }
  /** Разговор успел измениться параллельно (повтор события, двойное нажатие): ничего не отправлено. */
  | { status: "conflict" };

export class EngineError extends Error {}

type Parsed = { ok: true; value: Value } | { ok: false; error: LocalText };

function parseAnswer(input: Extract<Step, { type: "ask" }>["input"], text: string): Parsed {
  const fail = (error: LocalText): Parsed => ({ ok: false, error });
  if (input === "text")
    return text.trim() ? { ok: true, value: text.trim() } : fail(SYSTEM.pressButton);
  if (input === "choice") return fail(SYSTEM.pressButton);
  if (input === "location") return fail(SYSTEM.needLocation);
  if (input === "photo") return fail(SYSTEM.needPhoto);
  const value =
    input === "number" ? parseNumber(text) : input === "phone" ? parsePhone(text) : parseDate(text);
  if (value === null)
    return fail(
      input === "number" ? SYSTEM.badNumber : input === "phone" ? SYSTEM.badPhone : SYSTEM.badDate,
    );
  return { ok: true, value };
}

export function createEngine(opts: EngineOptions) {
  const { spec, store, outbox } = opts;
  const blocks = { ...builtinBlocks, ...opts.blocks };
  const now = opts.now ?? (() => new Date());
  const owner = OWNER[opts.ownerLang ?? "ru"];
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));

  // Шаги, в которые можно попасть кнопкой: только они принимаются из callback "g:".
  const buttonTargets = new Set<string>();
  for (const step of Object.values(spec.steps))
    if (step.type === "message") step.buttons?.forEach((b) => b.go && buttonTargets.add(b.go));

  function pickLang(code?: string): Lang {
    const short = code?.slice(0, 2) as Lang | undefined;
    return short && spec.bot.languages.includes(short) ? short : spec.bot.defaultLanguage;
  }

  function translate(text: LocalText, lang: Lang): string {
    return text[lang] ?? text[spec.bot.defaultLanguage] ?? Object.values(text)[0] ?? "";
  }

  function evalCondition(c: Condition, conv: Conversation): boolean {
    const v = conv.vars[c.var];
    const scalar = v !== null && typeof v === "object" ? null : (v ?? null);
    switch (c.op) {
      case "set":
        return v !== undefined && v !== null && v !== "";
      case "unset":
        return v === undefined || v === null || v === "";
      case "eq":
        return scalar === c.value;
      case "ne":
        return scalar !== c.value;
      default: {
        if (typeof scalar !== "number" || typeof c.value !== "number") return false;
        if (c.op === "gt") return scalar > c.value;
        if (c.op === "gte") return scalar >= c.value;
        if (c.op === "lt") return scalar < c.value;
        return scalar <= c.value;
      }
    }
  }

  async function handle(event: Inbound): Promise<HandleResult> {
    const loaded = await store.getConversation(event.chatId);
    const conv: Conversation = loaded
      ? structuredClone(loaded)
      : {
          chatId: event.chatId,
          lang: pickLang(event.languageCode),
          waiting: null,
          mode: "bot",
          vars: {},
          rev: 0,
        };
    if (event.userName) conv.vars.user = { name: event.userName };

    const fx: Effects = {
      messages: [],
      ownerNotes: [],
      rows: [],
      updates: [],
      jobs: [],
      invites: [],
      invoices: [],
      kicks: [],
    };
    const t = (text: LocalText) => render(translate(text, conv.lang), conv.vars);
    const tell = (text: string, about: OwnerNote["about"]) => fx.ownerNotes.push({ text, about });
    const user = conv.vars.user;
    const name = user && typeof user === "object" ? user.name : null;
    const who = name ? `${name} (${conv.chatId})` : conv.chatId;
    let transfer: "paid" | "already" | "asked" | "unknown" | undefined;
    const say = (text: string, buttons?: OutButton[]) =>
      fx.messages.push({ chatId: conv.chatId, text, ...(buttons?.length ? { buttons } : {}) });

    async function advance(from: string): Promise<void> {
      let id: string | undefined = from;
      for (let n = 0; id !== undefined; n++) {
        if (n >= MAX_STEPS_PER_EVENT)
          throw new EngineError(`Слишком много шагов подряд, последний «${id}»`);
        const step: Step | undefined = spec.steps[id];
        if (!step) throw new EngineError(`Нет шага «${id}»`);
        conv.waiting = null;
        id = await runStep(id, step);
      }
    }

    /** Выполняет шаг. Возвращает следующий шаг или undefined, если надо остановиться. */
    async function runStep(id: string, step: Step): Promise<string | undefined> {
      switch (step.type) {
        case "message": {
          const buttons = (step.buttons ?? []).map((b) => ({
            text: t(b.text),
            ...(b.go ? { data: `g:${b.go}` } : {}),
            ...(b.url ? { url: b.url } : {}),
            ...(b.style ? { style: b.style } : {}),
          }));
          fx.messages.push({
            chatId: conv.chatId,
            text: t(step.text),
            ...(buttons.length ? { buttons } : {}),
            ...(step.columns ? { columns: step.columns } : {}),
            ...(step.media ? { media: step.media } : {}),
            ...(step.album ? { album: step.album } : {}),
          });
          if (step.next) return step.next;
          if (buttons.length) conv.waiting = id;
          return undefined;
        }
        case "ask": {
          const buttons =
            step.input === "choice"
              ? (step.choices ?? []).map((c, i) => ({ text: t(c.text), data: `c:${id}:${i}` }))
              : undefined;
          const request =
            step.input === "phone"
              ? { kind: "contact" as const, text: t(SYSTEM.sharePhone) }
              : step.input === "location"
                ? { kind: "location" as const, text: t(SYSTEM.shareLocation) }
                : undefined;
          fx.messages.push({
            chatId: conv.chatId,
            text: t(step.text),
            ...(buttons?.length ? { buttons } : {}),
            ...(request ? { request } : {}),
          });
          conv.waiting = id;
          return undefined;
        }
        case "poll":
          fx.messages.push({
            chatId: conv.chatId,
            text: t(step.text),
            poll: {
              step: id,
              options: step.options.map((o) => t(o.text)),
              ...(step.correct !== undefined ? { correct: step.correct } : {}),
              ...(step.explanation ? { explanation: t(step.explanation) } : {}),
            },
          });
          conv.waiting = id;
          return undefined;
        case "pick": {
          if (await showPick(id, step, 0)) return undefined;
          if (step.empty) return step.empty;
          say(translate(SYSTEM.emptyList, conv.lang));
          return undefined;
        }
        case "branch":
          return evalCondition(step.if, conv) ? step.then : step.else;
        case "save": {
          const row: Row = {};
          for (const [field, tpl] of Object.entries(step.values))
            row[field] = render(tpl, conv.vars);
          fx.rows.push({ table: step.table, row });
          return step.next;
        }
        case "notify_owner": {
          const photo = step.photo ? conv.vars[step.photo] : undefined;
          const file = photo && typeof photo === "object" ? photo.file_id : null;
          fx.ownerNotes.push({
            text: t(step.text),
            ...(typeof file === "string" ? { media: { kind: "photo" as const, url: file } } : {}),
          });
          return step.next;
        }
        case "handoff":
          say(t(step.text));
          conv.mode = "operator";
          tell(owner.handoff(who), "chat");
          return undefined;
        case "block":
          return runBlock(id, step);
        case "schedule": {
          const base = step.at === "now" ? now().getTime() : Date.parse(render(step.at, conv.vars));
          if (Number.isNaN(base))
            throw new EngineError(`Шаг «${id}»: не удалось понять время «${step.at}»`);
          const key = `${conv.chatId}:${render(step.key ?? id, conv.vars)}`;
          const at = new Date(base + step.offsetMinutes * 60_000).toISOString();
          // Время уже прошло: напоминание за сутки до записи на сегодня не шлём.
          if (Date.parse(at) > now().getTime())
            fx.jobs.push({ op: "put", job: { key, chatId: conv.chatId, step: step.run, at } });
          return step.next;
        }
        case "unschedule":
          fx.jobs.push({ op: "cancel", key: `${conv.chatId}:${render(step.key, conv.vars)}` });
          return step.next;
        case "end":
          if (step.text) say(t(step.text));
          return undefined;
      }
    }

    /** Страница строк кнопками. false — показывать нечего. */
    async function showPick(
      id: string,
      step: Extract<Step, { type: "pick" }>,
      offset: number,
    ): Promise<boolean> {
      const found = await store.listRecords(step.from, { offset, limit: PICK_PAGE + 1 });
      if (!found.length) return false;
      const buttons: OutButton[] = found.slice(0, PICK_PAGE).map((r) => ({
        text: String(r.row[step.label] ?? ""),
        data: `p:${id}:${r.id}`,
      }));
      if (found.length > PICK_PAGE)
        buttons.push({ text: t(SYSTEM.more), data: `m:${id}:${offset + PICK_PAGE}` });
      say(t(step.text), buttons);
      conv.waiting = id;
      return true;
    }

    async function runBlock(
      id: string,
      step: Extract<Step, { type: "block" }>,
      input?: Inbound,
    ): Promise<string | undefined> {
      const block = blocks[step.block];
      if (!block) throw new EngineError(`Неизвестный блок «${step.block}»`);
      const outcome = await block.run(
        {
          conv,
          store,
          effects: fx,
          owner,
          params: step.params ?? {},
          t: (x) => t(x),
          now: now(),
          callback: (payload) => `b:${id}:${payload}`,
          appBase: opts.appBase ?? null,
          botLink: opts.botUsername ? `https://t.me/${opts.botUsername}` : null,
        },
        input,
      );
      if (outcome === "wait") {
        conv.waiting = id;
        return undefined;
      }
      if (outcome === "fail") return step.onFail;
      return step.next;
    }

    /** Ответ приложения внутри чата достаётся только блоку, который его ждёт. */
    async function onWebApp(data: string): Promise<void> {
      const waiting = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (waiting?.type !== "block") return void say(translate(SYSTEM.pressButton, conv.lang));
      const next = await runBlock(conv.waiting!, waiting, {
        kind: "web_app",
        chatId: conv.chatId,
        data: data.slice(0, 4096),
      });
      if (next) await advance(next);
    }

    async function onText(text: string): Promise<void> {
      const waiting = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (!waiting) return advance(spec.start);
      if (waiting.type === "ask") {
        if (waiting.input === "phone" && waiting.own) return void askAgain(waiting);
        const parsed = parseAnswer(waiting.input, text);
        if (!parsed.ok) return void say(translate(parsed.error, conv.lang));
        const value: Value = parsed.value;
        conv.vars[waiting.saveAs] = value;
        return advance(waiting.next);
      }
      if (waiting.type === "block") {
        const next = await runBlock(conv.waiting!, waiting, {
          kind: "text",
          chatId: conv.chatId,
          text,
        });
        return next ? advance(next) : undefined;
      }
      say(translate(waiting.type === "poll" ? SYSTEM.needPoll : SYSTEM.pressButton, conv.lang));
    }

    /** Повторить, чего бот ждёт: ответ пришёл не того вида. */
    function askAgain(step: Extract<Step, { type: "ask" }>): void {
      const parsed = parseAnswer(step.input, "");
      const hint =
        step.input === "phone" && step.own
          ? SYSTEM.ownPhoneOnly
          : parsed.ok
            ? SYSTEM.pressButton
            : parsed.error;
      fx.messages.push({
        chatId: conv.chatId,
        text: t(hint),
        ...(step.input === "phone"
          ? { request: { kind: "contact" as const, text: t(SYSTEM.sharePhone) } }
          : step.input === "location"
            ? { request: { kind: "location" as const, text: t(SYSTEM.shareLocation) } }
            : {}),
      });
    }

    async function onContact(phone: string, own: boolean): Promise<void> {
      const step = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (step?.type !== "ask" || step.input !== "phone") return onText(phone);
      const value = parsePhone(phone);
      if (value === null || (step.own && !own)) return askAgain(step);
      conv.vars[step.saveAs] = value;
      return advance(step.next);
    }

    async function onLocation(lat: number, lng: number): Promise<void> {
      const step = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (step?.type !== "ask" || step.input !== "location") return onText("");
      conv.vars[step.saveAs] = { lat, lng, map: `https://maps.google.com/?q=${lat},${lng}` };
      return advance(step.next);
    }

    async function onFile(file: InFile): Promise<void> {
      const step = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (step?.type === "ask" && step.input === "photo") {
        if (file.kind !== "photo") return askAgain(step);
        conv.vars[step.saveAs] = { file_id: file.id };
        return advance(step.next);
      }
      // Чек к переводу: клиент мог сначала нажать «Перевод сделан», а чек прислать потом.
      const pending = conv.vars._transfer;
      if (typeof pending === "string") return reportTransfer(pending, file);
      // Остальные фото альбома приходят отдельными событиями: на каждое не отвечаем.
      if (file.grouped) return;
      if (step) return onText("");
      return advance(spec.start);
    }

    async function onPoll(pollId: string, options: number[]): Promise<void> {
      const ref = options.length ? await store.ownerOf(`poll:${pollId}`) : null;
      // Ответ засчитывается только на тот опрос, который бот сейчас ждёт, и только своему клиенту.
      if (!ref || ref !== `${conv.chatId}|${conv.waiting}`) return;
      const step = spec.steps[conv.waiting!];
      const option = step?.type === "poll" ? step.options[options[0]!] : undefined;
      if (step?.type !== "poll" || !option) return;
      conv.vars[step.saveAs] = option.value;
      return advance(step.next);
    }

    async function transferInvoice(id: string): Promise<Row | null> {
      const inv = (await store.findRows(INVOICES, id))[0];
      return inv && inv.chat_id === conv.chatId && inv.method === "transfer" ? inv : null;
    }

    /** Клиент говорит, что перевёл деньги. «Оплачено» ставит только продавец. */
    async function reportTransfer(id: string, file?: InFile): Promise<void> {
      const inv = await transferInvoice(id);
      if (!inv) return;
      if (inv.status === "paid") return void say(t(SYSTEM.transferDone));
      const again = inv.status === "reported";
      if (again && !file) return void say(t(SYSTEM.transferWaiting));
      fx.ownerNotes.push({
        text: owner.transferReported(
          money(Number(inv.amount), String(inv.currency)),
          who,
          String(inv.title ?? inv.product),
          id,
        ),
        about: "money",
        buttons: [
          { text: owner.moneyCame, data: `own:paid:${id}`, style: "success" },
          { text: owner.moneyMissing, data: `own:no:${id}`, style: "danger" },
        ],
        ...(file ? { media: { kind: file.kind, url: file.id } } : {}),
      });
      if (again) return;
      fx.updates.push({ table: INVOICES, id, set: { status: "reported" } });
      say(t(SYSTEM.transferReported));
      const step = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (step?.type === "block" && step.block === "pay.transfer" && conv.vars._transfer === id) {
        conv.waiting = null;
        if (step.next) await advance(step.next);
      }
    }

    /** Продавец не видит перевод: попросить клиента проверить. Дважды не пишем. */
    async function transferMissing(id: string): Promise<void> {
      const inv = await transferInvoice(id);
      transfer = !inv ? "unknown" : inv.status === "paid" ? "already" : "asked";
      if (inv?.status !== "reported") return;
      fx.updates.push({ table: INVOICES, id, set: { status: "missing" } });
      conv.vars._transfer = id;
      say(t(SYSTEM.transferMissing), [transferButton(t, id)]);
    }

    async function onCallback(data: string): Promise<void> {
      const [kind, stepId, index] = data.split(":");
      if (kind === "g" && stepId && buttonTargets.has(stepId)) return advance(stepId);
      if (kind === "k" && stepId) return reportTransfer(stepId);
      // Выбор строки или варианта принимается только у шага, который сейчас ждёт ответа.
      if (!stepId || stepId !== conv.waiting) return;
      const step = spec.steps[stepId];
      if (kind === "b" && step?.type === "block") {
        const next = await runBlock(stepId, step, { kind: "callback", chatId: conv.chatId, data });
        return next ? advance(next) : undefined;
      }
      const i = Number(index);
      if (!Number.isInteger(i) || i < 0) return;
      if (kind === "m" && step?.type === "pick") return void (await showPick(stepId, step, i));
      if (kind === "p" && step?.type === "pick") {
        const row = await store.getRecord(step.from, String(i));
        if (!row) return;
        conv.vars[step.saveAs] = row;
        return advance(step.next);
      }
      if (kind === "c" && step?.type === "ask" && step.input === "choice") {
        const choice = step.choices?.[i];
        if (!choice) return;
        conv.vars[step.saveAs] = choice.value;
        return advance(step.next);
      }
    }

    /**
     * Записывает оплату. false — это повтор уже учтённой оплаты или чужой платёж: ничего не делать.
     * Ключ payment:<id> занимается атомарно, так что один платёж не зачтётся двум разговорам,
     * а строка в журнале (пишется вместе с разговором) не даёт повтору запустить шаг второй раз.
     */
    async function recordPayment(ev: Extract<Inbound, { kind: "payment" }>): Promise<boolean> {
      if (!spec.payments) throw new EngineError("В спецификации нет раздела payments");
      if (!(ev.amount > 0) || !ev.paymentId) throw new EngineError("Неверное событие оплаты");
      const claim = await store.claim(`payment:${ev.provider}:${ev.paymentId}`, conv.chatId);
      if (claim === "taken") return false;
      const tag = `${ev.provider}:${ev.paymentId}`;
      const logged = await store.findRows(spec.payments.table, ev.paymentId);
      if (logged.some((r) => r.provider === ev.provider)) return false;
      // Сверка со счётом: сумма, валюта, и что этот счёт ещё не оплачен другим платежом.
      let status: "paid" | "mismatch" | "duplicate" = "paid";
      let product = ev.product ?? null;
      if (ev.invoiceId) {
        const inv = (await store.findRows(INVOICES, ev.invoiceId))[0];
        if (
          !inv ||
          inv.chat_id !== conv.chatId ||
          inv.amount !== ev.amount ||
          inv.currency !== ev.currency
        )
          status = "mismatch";
        else {
          product = typeof inv.product === "string" ? inv.product : product;
          const owner = `${conv.chatId}:${tag}`;
          if ((await store.claim(`invoice:${ev.invoiceId}`, owner)) === "taken")
            status = "duplicate";
          else fx.updates.push({ table: INVOICES, id: ev.invoiceId, set: { status: "paid" } });
          if (conv.vars._transfer === ev.invoiceId) delete conv.vars._transfer;
        }
      }
      const payment: Row = {
        id: ev.paymentId,
        amount: ev.amount,
        currency: ev.currency,
        provider: ev.provider,
        product,
        invoice_id: ev.invoiceId ?? null,
        status,
      };
      conv.vars.payment = payment;
      fx.rows.push({
        table: spec.payments.table,
        row: {
          ...payment,
          chat_id: conv.chatId,
          at: now().toISOString(),
          ...(ev.confirmedBy ? { confirmed_by: ev.confirmedBy } : {}),
        },
      });
      const sum = money(ev.amount, ev.currency);
      if (status !== "paid") {
        // Деньги пришли, но засчитать нельзя: журнал и записка владельцу, доступ не выдаём.
        const say = status === "duplicate" ? owner.paidTwice : owner.paidMismatch;
        tell(say(sum, who, ev.provider, ev.paymentId), "money");
        return true;
      }
      tell(owner.paid(sum, who, ev.provider, ev.paymentId), "money");
      // Как и напоминание, оплата не должна ломать текущий разговор.
      // Оплаченное выдаём и тогда, когда клиент переписывается с человеком.
      const before = conv.waiting;
      await advance(spec.payments.onPaid);
      if (conv.waiting === null) conv.waiting = before;
      return true;
    }

    if (event.kind === "payment") {
      const recorded = await recordPayment(event);
      if (event.invoiceId) transfer = recorded ? "paid" : "already";
      if (!recorded) return { status: "ok", sent: 0, failed: 0, ...(transfer ? { transfer } : {}) };
    } else if (event.kind === "transfer_missing") await transferMissing(event.invoiceId);
    else if (event.kind === "callback" && event.data.startsWith("k:")) {
      // «Перевод сделан» работает и во время разговора с человеком.
      await onCallback(event.data);
    } else if (event.kind === "timer") {
      if (!spec.steps[event.step]) return { status: "ok", sent: 0, failed: 0 };
      // Напоминание не должно ломать текущий разговор: если цепочка ничего не ждёт, ожидание прежнее.
      const before = conv.waiting;
      await advance(event.step);
      if (conv.waiting === null) conv.waiting = before;
    } else if (event.kind === "command") {
      const target =
        spec.commands?.[event.command] ?? (event.command === "start" ? spec.start : undefined);
      if (target) {
        conv.mode = "bot";
        if (event.command === "start") {
          conv.vars = Object.fromEntries(
            Object.entries(conv.vars).filter(([k]) => KEEP_ON_START.includes(k)),
          );
          // Пришёл по ссылке друга: запоминаем, кто позвал. Только новый гость и не сам себя.
          const ref = /^r_(\d{1,20})$/.exec(event.arg ?? "")?.[1];
          if (!loaded && ref && ref !== conv.chatId) conv.vars[INVITED_BY] = ref;
        }
        await advance(target);
      } else if (!loaded) await advance(spec.start);
    } else if (conv.mode === "operator") {
      if (event.kind === "text")
        tell(event.text ? owner.clientWrote(who, event.text) : owner.clientSentFile(who), "chat");
      else if (event.kind === "contact") tell(owner.clientWrote(who, event.phone), "chat");
      else if (event.kind === "location")
        tell(
          owner.clientWrote(who, `https://maps.google.com/?q=${event.lat},${event.lng}`),
          "chat",
        );
      else if (event.kind === "file")
        if (typeof conv.vars._transfer === "string") await onFile(event.file);
        else
          fx.ownerNotes.push({
            text: owner.clientSentFile(who),
            about: "chat",
            media: { kind: event.file.kind, url: event.file.id },
          });
    } else if (event.kind === "text") await onText(event.text);
    else if (event.kind === "contact") await onContact(event.phone, event.own);
    else if (event.kind === "location") await onLocation(event.lat, event.lng);
    else if (event.kind === "file") await onFile(event.file);
    else if (event.kind === "poll") await onPoll(event.pollId, event.options);
    else if (event.kind === "web_app") await onWebApp(event.data);
    else await onCallback(event.data);

    // Кнопку под полем ввода убирает следующее сообщение без кнопок: вместе их Telegram не принимает.
    for (const m of fx.messages) {
      if (m.request) conv.vars._kb = true;
      else if (conv.vars._kb && !m.buttons?.length && !m.poll) {
        m.removeKeyboard = true;
        delete conv.vars._kb;
      }
    }

    // Сначала условно сохраняем разговор, и только выигравший делает внешние действия.
    const saved = await store.commit({
      conv: { ...conv, rev: (loaded?.rev ?? 0) + 1 },
      expectedRev: loaded ? loaded.rev : null,
      rows: fx.rows,
      updates: fx.updates,
      jobs: fx.jobs,
    });
    if (!saved) return { status: "conflict" };
    // Разговор уже сохранён: упавшая отправка не отменяет остальные и не повторяется вслепую
    // (сообщение могло дойти). Сколько не ушло, видно в результате.
    let sent = 0;
    let failed = 0;
    const deliver = async (m: OutMessage) => {
      try {
        const r = await outbox.send(m);
        sent++;
        // По номеру опроса ответ найдёт клиента и шаг.
        if (m.poll && r?.pollId)
          await store.claim(`poll:${r.pollId}`, `${m.chatId}|${m.poll.step}`);
      } catch (e) {
        failed++;
        await opts.onSendError?.(e);
      }
    };
    for (const m of fx.messages) await deliver(m);
    for (const inv of fx.invoices) {
      try {
        await outbox.sendInvoice(inv);
        sent++;
      } catch (e) {
        failed++;
        await opts.onSendError?.(e);
        tell(owner.invoiceFailed(inv.id, who), "trouble");
      }
    }
    for (const inv of fx.invites) {
      let link: string;
      try {
        link = await outbox.createInvite(inv.channel, {
          name: inv.name,
          ...(inv.expireAt ? { expireAt: inv.expireAt } : {}),
        });
      } catch (e) {
        await opts.onSendError?.(e);
        tell(inv.failNote, "trouble");
        continue;
      }
      await deliver({ chatId: inv.chatId, text: inv.text.replaceAll("{link}", link) });
    }
    for (const k of fx.kicks) {
      try {
        await outbox.removeMember(k.channel, k.userId);
      } catch (e) {
        await opts.onSendError?.(e);
        tell(k.failNote, "trouble");
      }
    }
    for (const note of fx.ownerNotes) {
      try {
        await outbox.notifyOwner(note);
      } catch (e) {
        failed++;
        await opts.onSendError?.(e);
      }
    }
    return { status: "ok", sent, failed, ...(transfer ? { transfer } : {}) };
  }

  /**
   * Обрабатывает событие, повторяя его на свежем состоянии, если разговор менялся параллельно:
   * при конфликте ничего не отправлено. Оплату пробуем дольше: терять её нельзя.
   */
  async function process(event: Inbound): Promise<HandleResult> {
    const tries = event.kind === "payment" ? 12 : 5;
    for (let i = 1; ; i++) {
      const r = await handle(event);
      if (r.status === "ok" || i >= tries) return r;
      await sleep(20 * i + Math.random() * 30);
    }
  }

  /**
   * Кнопка продавца под сообщением о переводе («own:paid:<счёт>», «own:no:<счёт>»). Что нажал
   * именно продавец, проверяет адаптер. Возвращает ответ продавцу или null, если кнопка не наша.
   */
  async function ownerAction(data: string, by: string): Promise<string | null> {
    const m = /^own:(paid|no):(\w{1,40})$/.exec(data);
    if (!m) return null;
    const id = m[2]!;
    const inv = (await store.findRows(INVOICES, id))[0];
    if (!inv || inv.method !== "transfer" || typeof inv.chat_id !== "string")
      return owner.transferUnknown;
    const r = await process(
      m[1] === "no"
        ? { kind: "transfer_missing", chatId: inv.chat_id, invoiceId: id }
        : {
            kind: "payment",
            chatId: inv.chat_id,
            paymentId: `transfer-${id}`,
            amount: Number(inv.amount),
            currency: String(inv.currency),
            provider: String(inv.provider),
            invoiceId: id,
            confirmedBy: by,
          },
    );
    if (r.status === "conflict") return owner.tryAgain;
    if (r.transfer === "paid") return owner.transferConfirmed(id);
    if (r.transfer === "asked") return owner.transferAsked(id);
    return r.transfer === "already" ? owner.transferAlready(id) : owner.transferUnknown;
  }

  /**
   * Запускает созревшие задачи. Каждую сначала атомарно забирает (takeJob), и только потом
   * отправляет: два параллельных запуска не пошлют напоминание дважды. Сбой одной задачи не
   * останавливает остальные: она возвращается в очередь, а ошибка описания бота её снимает,
   * иначе она падала бы каждую минуту.
   */
  async function runDueJobs(
    limit = 100,
    opts: { until?: number; onError?: (e: unknown, job: Job) => unknown } = {},
  ): Promise<number> {
    const due = await store.dueJobs(now().toISOString(), limit);
    let done = 0;
    for (const job of due) {
      if (opts.until !== undefined && Date.now() >= opts.until) break;
      if (!(await store.takeJob(job.key, job.at))) continue;
      try {
        const r = await process({
          kind: "timer",
          chatId: job.chatId,
          step: job.step,
          jobKey: job.key,
        });
        // Разговор менялся в тот же момент: вернуть задачу, она ещё ничего не отправила.
        if (r.status === "conflict") await store.restoreJob(job);
        else done++;
      } catch (e) {
        if (!(e instanceof EngineError)) await store.restoreJob(job);
        await opts.onError?.(e, job);
      }
    }
    return done;
  }

  /**
   * Предварительная проверка перед списанием (pre_checkout_query у Telegram Stars): счёт
   * существует, принадлежит этому чату, сумма и валюта совпадают и он ещё не оплачен.
   */
  async function checkInvoice(chatId: string, invoiceId: string, amount: number, currency: string) {
    const inv = (await store.findRows(INVOICES, invoiceId))[0];
    if (!inv || inv.chat_id !== chatId || inv.amount !== amount || inv.currency !== currency)
      return false;
    return (await store.ownerOf(`invoice:${invoiceId}`)) === null;
  }

  return { handle, process, ownerAction, runDueJobs, checkInvoice };
}

export type Engine = ReturnType<typeof createEngine>;
