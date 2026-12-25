import type { BotSpec, Condition, Lang, LocalText, Step } from "@/core/builder/spec";
import { SYSTEM } from "./i18n";
import { parseDate, parseNumber, parsePhone } from "./input";
import { render } from "./template";
import { builtinBlocks } from "./blocks/index";
import type {
  Block,
  BotStore,
  Conversation,
  Effects,
  Inbound,
  OutButton,
  OutMessage,
  Outbox,
  Row,
  Value,
} from "./types";

/** Таблица счетов бота: пишет блок pay.invoice, читает сверка оплаты. */
export const INVOICES = "invoices";

/** Сколько шагов подряд можно пройти за одно событие: защита от зацикливания. */
export const MAX_STEPS_PER_EVENT = 50;

export interface EngineOptions {
  spec: BotSpec;
  store: BotStore;
  outbox: Outbox;
  blocks?: Record<string, Block>;
  now?: () => Date;
}

export type HandleResult =
  | { status: "ok"; sent: number; failed: number }
  /** Разговор успел измениться параллельно (повтор события, двойное нажатие): ничего не отправлено. */
  | { status: "conflict" };

export class EngineError extends Error {}

type Parsed = { ok: true; value: Value } | { ok: false; error: LocalText };

function parseAnswer(input: "text" | "number" | "phone" | "date" | "choice", text: string): Parsed {
  const fail = (error: LocalText): Parsed => ({ ok: false, error });
  if (input === "text")
    return text.trim() ? { ok: true, value: text.trim() } : fail(SYSTEM.pressButton);
  if (input === "choice") return fail(SYSTEM.pressButton);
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
      jobs: [],
      invites: [],
      invoices: [],
      kicks: [],
    };
    const t = (text: LocalText) => render(translate(text, conv.lang), conv.vars);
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
          }));
          fx.messages.push({
            chatId: conv.chatId,
            text: t(step.text),
            ...(buttons.length ? { buttons } : {}),
            ...(step.media ? { media: step.media } : {}),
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
          say(t(step.text), buttons);
          conv.waiting = id;
          return undefined;
        }
        case "pick": {
          const rows = await store.listRows(step.from);
          if (!rows.length) {
            if (step.empty) return step.empty;
            say(translate(SYSTEM.emptyList, conv.lang));
            return undefined;
          }
          say(
            t(step.text),
            rows.map((r, i) => ({ text: String(r[step.label] ?? ""), data: `p:${id}:${i}` })),
          );
          conv.waiting = id;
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
        case "notify_owner":
          fx.ownerNotes.push(t(step.text));
          return step.next;
        case "handoff":
          say(t(step.text));
          conv.mode = "operator";
          fx.ownerNotes.push(`Клиент ${conv.chatId} просит администратора`);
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
          params: step.params ?? {},
          t: (x) => t(x),
          now: now(),
          callback: (payload) => `b:${id}:${payload}`,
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

    async function onText(text: string): Promise<void> {
      const waiting = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (!waiting) return advance(spec.start);
      if (waiting.type === "ask") {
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
      say(translate(SYSTEM.pressButton, conv.lang));
    }

    async function onCallback(data: string): Promise<void> {
      const [kind, stepId, index] = data.split(":");
      if (kind === "g" && stepId && buttonTargets.has(stepId)) return advance(stepId);
      // Выбор строки или варианта принимается только у шага, который сейчас ждёт ответа.
      if (!stepId || stepId !== conv.waiting) return;
      const step = spec.steps[stepId];
      if (kind === "b" && step?.type === "block") {
        const next = await runBlock(stepId, step, { kind: "callback", chatId: conv.chatId, data });
        return next ? advance(next) : undefined;
      }
      const i = Number(index);
      if (!Number.isInteger(i) || i < 0) return;
      if (kind === "p" && step?.type === "pick") {
        const row = (await store.listRows(step.from))[i];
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
     * а по списку последних оплат в разговоре повтор вебхука не запустит шаг второй раз.
     */
    async function recordPayment(ev: Extract<Inbound, { kind: "payment" }>): Promise<boolean> {
      if (!spec.payments) throw new EngineError("В спецификации нет раздела payments");
      if (!(ev.amount > 0) || !ev.paymentId) throw new EngineError("Неверное событие оплаты");
      const claim = await store.claim(`payment:${ev.provider}:${ev.paymentId}`, conv.chatId);
      if (claim === "taken") return false;
      const seen = typeof conv.vars._payments === "string" ? conv.vars._payments.split(",") : [];
      const tag = `${ev.provider}:${ev.paymentId}`;
      if (seen.includes(tag)) return false;
      conv.vars._payments = [...seen, tag].slice(-20).join(",");
      // Сверка со счётом: сумма, валюта, и что этот счёт ещё не оплачен другим платежом.
      let status: "paid" | "mismatch" | "duplicate" = "paid";
      let product = ev.product ?? null;
      if (ev.invoiceId) {
        const inv = (await store.listRows(INVOICES)).find((r) => r.id === ev.invoiceId);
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
        row: { ...payment, chat_id: conv.chatId, at: now().toISOString() },
      });
      if (status !== "paid") {
        // Деньги пришли, но засчитать нельзя: журнал и записка владельцу, доступ не выдаём.
        fx.ownerNotes.push(
          `Оплата ${ev.amount} ${ev.currency} от ${conv.chatId} (${ev.provider}, №${ev.paymentId}) не засчитана: ${
            status === "duplicate" ? "счёт уже оплачен, нужен возврат" : "не совпала со счётом"
          }`,
        );
        return true;
      }
      fx.ownerNotes.push(
        `Оплата ${ev.amount} ${ev.currency} от ${conv.chatId} (${ev.provider}, №${ev.paymentId})`,
      );
      // Как и напоминание, оплата не должна ломать текущий разговор.
      const before = conv.waiting;
      if (conv.mode === "bot") {
        await advance(spec.payments.onPaid);
        if (conv.waiting === null) conv.waiting = before;
      }
      return true;
    }

    if (event.kind === "payment") {
      if (!(await recordPayment(event))) return { status: "ok", sent: 0, failed: 0 };
    } else if (event.kind === "timer") {
      if (!spec.steps[event.step]) return { status: "ok", sent: 0, failed: 0 };
      // Напоминание не должно ломать текущий разговор: если цепочка ничего не ждёт, ожидание прежнее.
      const before = conv.waiting;
      if (conv.mode === "bot") {
        await advance(event.step);
        if (conv.waiting === null) conv.waiting = before;
      }
    } else if (event.kind === "command") {
      const target =
        spec.commands?.[event.command] ?? (event.command === "start" ? spec.start : undefined);
      if (target) {
        conv.mode = "bot";
        if (event.command === "start") conv.vars = conv.vars.user ? { user: conv.vars.user } : {};
        await advance(target);
      } else if (!loaded) await advance(spec.start);
    } else if (conv.mode === "operator") {
      if (event.kind === "text")
        fx.ownerNotes.push(`Сообщение от клиента ${conv.chatId}: ${event.text}`);
    } else if (event.kind === "text") await onText(event.text);
    else await onCallback(event.data);

    // Сначала условно сохраняем разговор, и только выигравший делает внешние действия.
    const saved = await store.saveConversation(
      { ...conv, rev: (loaded?.rev ?? 0) + 1 },
      loaded ? loaded.rev : null,
    );
    if (!saved) return { status: "conflict" };
    for (const { table, row } of fx.rows) await store.insertRow(table, row);
    for (const j of fx.jobs) await (j.op === "put" ? store.putJob(j.job) : store.cancelJob(j.key));
    // Разговор уже сохранён: упавшая отправка не отменяет остальные и не повторяется вслепую
    // (сообщение могло дойти). Сколько не ушло, видно в результате.
    let sent = 0;
    let failed = 0;
    const deliver = async (m: OutMessage) => {
      try {
        await outbox.send(m);
        sent++;
      } catch {
        failed++;
      }
    };
    for (const m of fx.messages) await deliver(m);
    for (const inv of fx.invoices) {
      try {
        await outbox.sendInvoice(inv);
        sent++;
      } catch {
        failed++;
        fx.ownerNotes.push(`Не удалось отправить счёт №${inv.id} клиенту ${inv.chatId}`);
      }
    }
    for (const inv of fx.invites) {
      let link: string;
      try {
        link = await outbox.createInvite(inv.channel, {
          name: inv.name,
          ...(inv.expireAt ? { expireAt: inv.expireAt } : {}),
        });
      } catch {
        fx.ownerNotes.push(inv.failNote);
        continue;
      }
      await deliver({ chatId: inv.chatId, text: inv.text.replaceAll("{link}", link) });
    }
    for (const k of fx.kicks) {
      try {
        await outbox.removeMember(k.channel, k.userId);
      } catch {
        fx.ownerNotes.push(k.failNote);
      }
    }
    for (const note of fx.ownerNotes) {
      try {
        await outbox.notifyOwner(note);
      } catch {
        failed++;
      }
    }
    return { status: "ok", sent, failed };
  }

  /**
   * Запускает созревшие задачи. Каждую сначала атомарно забирает (takeJob), и только потом
   * отправляет: два параллельных запуска не пошлют напоминание дважды.
   */
  async function runDueJobs(limit = 100): Promise<number> {
    const due = await store.dueJobs(now().toISOString(), limit);
    let done = 0;
    for (const job of due) {
      if (!(await store.takeJob(job.key, job.at))) continue;
      const r = await handle({
        kind: "timer",
        chatId: job.chatId,
        step: job.step,
        jobKey: job.key,
      });
      // Разговор менялся в тот же момент: вернуть задачу, она ещё ничего не отправила.
      if (r.status === "conflict") await store.putJob(job);
      else done++;
    }
    return done;
  }

  /**
   * Предварительная проверка перед списанием (pre_checkout_query у Telegram Stars): счёт
   * существует, принадлежит этому чату, сумма и валюта совпадают и он ещё не оплачен.
   */
  async function checkInvoice(chatId: string, invoiceId: string, amount: number, currency: string) {
    const inv = (await store.listRows(INVOICES)).find((r) => r.id === invoiceId);
    if (!inv || inv.chat_id !== chatId || inv.amount !== amount || inv.currency !== currency)
      return false;
    return !(await store.claimedKeys(`invoice:${invoiceId}`)).has(`invoice:${invoiceId}`);
  }

  return { handle, runDueJobs, checkInvoice };
}

export type Engine = ReturnType<typeof createEngine>;
