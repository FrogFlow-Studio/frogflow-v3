import { z } from "zod/v4";
import type { OutMessage } from "../engine";
import { INVOICES } from "../engine";
import { simChat, type SimChat } from "../sim/chat";
import type { BotSpec } from "../spec";

/**
 * Проверочные разговоры: их пишет ИИ по просьбе владельца, а проигрывает настоящий движок в
 * памяти, без сети, базы и модели. Бот не публикуется, пока все они не пройдут.
 */
const expects = {
  /** Часть текста, которая обязана быть в ответе клиенту. */
  expect: z.string().min(1).max(300).optional(),
  /** Часть текста, которая обязана прийти владельцу. */
  expect_owner: z.string().min(1).max(300).optional(),
};

export const TestStep = z.discriminatedUnion("do", [
  z.object({ do: z.literal("command"), value: z.string().min(1).max(40), ...expects }),
  z.object({ do: z.literal("send"), value: z.string().min(1).max(1000), ...expects }),
  z.object({ do: z.literal("press"), value: z.string().min(1).max(300), ...expects }),
  /** Первая кнопка последнего сообщения: день, время, товар, название которых заранее неизвестно. */
  z.object({ do: z.literal("press_first"), ...expects }),
  z.object({ do: z.literal("contact"), value: z.string().min(5).max(30), ...expects }),
  z.object({ do: z.literal("location"), ...expects }),
  z.object({ do: z.literal("photo"), ...expects }),
  /** Несколько фото подряд. */
  z.object({ do: z.literal("photos"), count: z.number().int().min(1).max(10), ...expects }),
  /** Голосовое, видео или документ. */
  z.object({ do: z.literal("file"), value: z.enum(["voice", "video", "document"]), ...expects }),
  /** Гость выбрал в приложении внутри чата первый доступный вариант: место, время, товар. */
  z.object({ do: z.literal("app"), ...expects }),
  /** Ответ в опросе: текст варианта. */
  z.object({ do: z.literal("vote"), value: z.string().min(1).max(100), ...expects }),
  /** Telegram подтвердил оплату последнего счёта в Звёздах. */
  z.object({ do: z.literal("pay"), ...expects }),
  /** Владелец нажал «Деньги пришли» под последним переводом. */
  z.object({ do: z.literal("owner_confirms"), ...expects }),
  /** Прошло время: срабатывают напоминания и окончания доступа. */
  z.object({
    do: z.literal("wait"),
    hours: z
      .number()
      .positive()
      .max(24 * 400),
    ...expects,
  }),
]);

export type TestStep = z.infer<typeof TestStep>;

export const Scenario = z.object({
  name: z.string().min(1).max(120),
  lang: z.string().max(5).optional(),
  steps: z.array(TestStep).min(1).max(40),
});
export type Scenario = z.infer<typeof Scenario>;
export const MAX_SCENARIOS = 10;

export interface ScenarioResult {
  name: string;
  ok: boolean;
  /** Номер шага с 1 и что пошло не так. */
  failure?: { step: number; reason: string };
  /** «> » — клиент, «< » — бот, «! » — сообщение владельцу. */
  transcript: string[];
}

const label = (st: z.infer<typeof TestStep>) =>
  "value" in st ? `${st.do}: ${st.value}` : st.do === "wait" ? `wait: ${st.hours} ч` : st.do;

const has = (texts: string[], part: string) =>
  texts.some((t) => t.toLowerCase().includes(part.toLowerCase()));

/** Проигрывает разговор. now — неизменное «сейчас», чтобы повтор дал тот же итог. */
export async function runScenario(
  spec: BotSpec,
  sc: Scenario,
  now: string,
): Promise<ScenarioResult> {
  let clock = Date.parse(now);
  const chat = simChat(spec, {
    // Случайная ветка в проверке всегда первая: разговор повторяется одинаково.
    random: () => 0,
    userName: "Тест",
    now: () => new Date(clock),
    ...(sc.lang ? { languageCode: sc.lang } : {}),
  });
  const transcript: string[] = [];
  const fail = (step: number, reason: string): ScenarioResult => ({
    name: sc.name,
    ok: false,
    failure: { step, reason },
    transcript,
  });
  for (const [i, st] of sc.steps.entries()) {
    transcript.push(`> ${label(st)}`);
    const ownerBefore = chat.outbox.ownerNotes.length;
    const invoicesBefore = chat.outbox.invoices.length;
    let out: OutMessage[];
    try {
      if (st.do === "wait") {
        clock += st.hours * 3_600_000;
        out = await chat.runJobs();
      } else out = await act(chat, st);
    } catch (e) {
      return fail(i + 1, e instanceof Error ? e.message : "ошибка движка");
    }
    const owner = chat.outbox.ownerNotes.slice(ownerBefore);
    for (const m of out) transcript.push(`< ${line(m)}`);
    for (const inv of chat.outbox.invoices.slice(invoicesBefore))
      transcript.push(`< счёт: ${inv.title}, ${inv.amount} ${inv.currency}`);
    for (const t of owner) transcript.push(`! ${t}`);
    if (
      st.expect &&
      !has(
        out.map((m) => m.text),
        st.expect,
      )
    )
      return fail(i + 1, `в ответе нет «${st.expect}»`);
    if (st.expect_owner && !has(owner, st.expect_owner))
      return fail(i + 1, `владельцу не пришло «${st.expect_owner}»`);
    // После ожидания и подтверждения владельца бот вправе молчать, клиенту он отвечает всегда.
    const mayBeSilent = st.do === "wait" || st.do === "pay" || st.do === "owner_confirms";
    if (!out.length && !mayBeSilent && chat.outbox.invoices.length === invoicesBefore) {
      const conv = await chat.store.getConversation("1001");
      if (conv?.mode !== "operator") return fail(i + 1, "бот промолчал");
    }
  }
  return { name: sc.name, ok: true, transcript };
}

const line = (m: OutMessage) =>
  m.text +
  (m.buttons?.length ? ` [${m.buttons.map((b) => b.text).join(" | ")}]` : "") +
  (m.poll ? ` (${m.poll.options.join(" | ")})` : "");

/** Одно действие клиента или владельца. Его же зовёт обход схемы (walk). */
export async function act(
  chat: SimChat,
  st: Exclude<z.infer<typeof TestStep>, { do: "wait" }>,
): Promise<OutMessage[]> {
  switch (st.do) {
    case "command":
      return chat.command(st.value.replace(/^\//, ""));
    case "send":
      return chat.send(st.value);
    case "press":
      return chat.press(st.value);
    case "press_first":
      return chat.pressFirst();
    case "contact":
      return chat.event({ kind: "contact", phone: st.value, own: true });
    case "location":
      return chat.event({ kind: "location", lat: 43.238, lng: 76.945 });
    case "photo":
      return chat.event({ kind: "file", file: { id: "test-photo", kind: "photo" } });
    case "photos": {
      const out: OutMessage[] = [];
      for (let i = 1; i <= st.count; i++)
        out.push(
          ...(await chat.event({ kind: "file", file: { id: `test-photo-${i}`, kind: "photo" } })),
        );
      return out;
    }
    case "file":
      return chat.event({
        kind: "file",
        file: { id: `test-${st.value}`, kind: st.value },
        messageId: 1,
      });
    case "app": {
      const data = await chat.appPick();
      if (!data) throw new Error("Бот не открыл приложение или выбрать в нём нечего");
      return chat.event({ kind: "web_app", data });
    }
    case "vote": {
      const n = chat.outbox.polls;
      const poll = chat.outbox.sent.filter((m) => m.poll).at(-1)?.poll;
      const option = poll?.options.indexOf(st.value) ?? -1;
      if (option < 0) throw new Error(`Нет варианта «${st.value}» в опросе`);
      return chat.event({ kind: "poll", pollId: `poll${n}`, options: [option] });
    }
    case "pay": {
      const inv = chat.outbox.invoices.at(-1);
      if (!inv) throw new Error("Бот не выставил счёт");
      return chat.pay({
        paymentId: `test-${inv.id}`,
        amount: inv.amount,
        currency: inv.currency,
        provider: inv.provider,
        invoiceId: inv.id,
      });
    }
    case "owner_confirms": {
      const open = (await chat.store.listRows(INVOICES)).filter((r) => r.status === "reported");
      const id = open.at(-1)?.id;
      if (id === undefined) throw new Error("Клиент ещё не сообщил о переводе");
      return chat.owner(`own:paid:${String(id)}`);
    }
  }
}

/** Обязательные разговоры, которые ИИ не пишет и не может ослабить: /start отвечает на каждом языке. */
export function smokeScenarios(spec: BotSpec): Scenario[] {
  return spec.bot.languages.map((lang) => ({
    name: `/start (${lang})`,
    lang,
    steps: [{ do: "command" as const, value: "start" }],
  }));
}

/** Все проверки бота: обязательные и написанные ИИ. Без написанных бот проверенным не считается. */
export async function runChecks(
  spec: BotSpec,
  scenarios: Scenario[],
  now: string,
): Promise<{ ok: boolean; results: ScenarioResult[] }> {
  const results: ScenarioResult[] = [];
  for (const sc of [...smokeScenarios(spec), ...scenarios])
    results.push(await runScenario(spec, sc, now));
  return { ok: scenarios.length > 0 && results.every((r) => r.ok), results };
}
