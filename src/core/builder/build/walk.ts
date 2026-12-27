import { INVOICES, type OutMessage } from "../engine";
import { SYSTEM } from "../engine/i18n";
import { simChat, type SimChat } from "../sim/chat";
import type { BotSpec, Step } from "../spec";
import { countLimits, sampleAnswer } from "../spec/answers";
import { act, MAX_SCENARIOS, type Scenario, type TestStep } from "./scenarios";

/**
 * Проверочные разговоры без ИИ: проходит схему как клиент, на каждой развилке из кнопок
 * пробует каждую. Нужны готовым ботам и правкам руками, чтобы проверки были и там, где ИИ
 * закрыт. Проверяют, что путь проходится до конца и бот нигде не молчит, а не смысл ответов.
 */
const MAX_ACTIONS = 30;

/** Чем ответить шагу, который ждёт клиента. null — ответить нечем, разговор закончен. */
function reply(
  spec: BotSpec,
  step: Step,
  chat: SimChat,
  pressed: Set<string>,
  now: string,
): Exclude<TestStep, { do: "wait" }> | null {
  const lang = spec.bot.defaultLanguage;
  if (step.type === "ask") {
    const shown = lastWithButtons(chat.outbox.sent)?.buttons ?? [];
    const done = shown.find((b) => /^c:\w+:ok$/.test(b.data ?? ""));
    switch (step.input) {
      case "phone":
        return { do: "contact", value: "+77010000000" };
      case "choice":
        return { do: "press", value: step.choices?.[0]?.text[lang] ?? "" };
      case "many": {
        const options = shown.filter((b) => /^c:\w+:\d+$/.test(b.data ?? ""));
        const ticked = options.filter((b) => b.text.startsWith("✅")).length;
        const next = options.find((b) => !b.text.startsWith("✅"));
        const button = ticked < countLimits(step).min ? next : done;
        return button ? { do: "press", value: button.text } : null;
      }
      case "location":
        return { do: "location" };
      case "photo":
        return { do: "photo" };
      case "photos":
        return done
          ? { do: "press", value: done.text }
          : { do: "photos", count: countLimits(step).min };
      case "voice":
      case "video":
        return { do: "file", value: step.input };
      case "file":
        return { do: "file", value: "document" };
      default:
        return { do: "send", value: sampleAnswer(step, new Date(now).toISOString().slice(0, 10)) };
    }
  }
  if (step.type === "review") {
    const ok = lastWithButtons(chat.outbox.sent)?.buttons?.[0];
    return ok ? { do: "press", value: ok.text } : null;
  }
  if (step.type === "form") return { do: "app" };
  if (step.type === "poll")
    return { do: "vote", value: step.options[step.correct ?? 0]?.text[lang] ?? "" };
  if (step.type === "pick") return { do: "press_first" };
  if (step.type === "cards") {
    const pick = lastWithButtons(chat.outbox.sent)?.buttons?.find((b) => b.data?.startsWith("y:"));
    return pick ? { do: "press", value: pick.text } : null;
  }
  if (step.type !== "block") return null;
  // Шаг ждёт выбора в приложении внутри чата: схема зала, календарь, витрина.
  const last = chat.outbox.sent.at(-1);
  if (
    chat.outbox.sent.some((m) => m.request?.kind === "web_app") &&
    last?.request?.kind === "web_app"
  )
    return { do: "app" };
  const buttons = (lastWithButtons(chat.outbox.sent)?.buttons ?? []).filter((b) => b.data);
  if (step.block === "ai.answer") {
    // Спросить и уйти дальше: ответ ИИ в проверке не настоящий.
    const done = buttons.find((b) => b.data!.endsWith(":done"));
    return done
      ? { do: "press", value: done.text }
      : { do: "send", value: SYSTEM.askAnything[lang] };
  }
  // Вперёд, а не назад: стрелкой блоки помечают возврат.
  const fresh = buttons.find((b) => !b.text.startsWith("←") && !pressed.has(b.text));
  const button = fresh ?? (step.block === "quiz.run" ? buttons[0] : undefined);
  return button ? { do: "press", value: button.text } : null;
}

const lastWithButtons = (sent: OutMessage[]) => sent.filter((m) => m.buttons?.length).at(-1);

/** Кнопки-развилки последнего ответа: ведут в шаги, а не принадлежат ждущему блоку. */
const choices = (out: OutMessage[]) =>
  (lastWithButtons(out)?.buttons ?? []).filter((b) => /^[gs]:/.test(b.data ?? ""));

export async function walkScenarios(spec: BotSpec, now: string): Promise<Scenario[]> {
  const lang = spec.bot.defaultLanguage;
  const seen = new Set<string>();
  // Каждый раздел постоянного меню открываем сразу после начала: туда может не быть другого пути.
  const todo: Array<{ open?: string; plan: string[] }> = [
    { plan: [] },
    ...(spec.menu?.buttons ?? [])
      .filter((b) => b.go !== spec.start)
      .map((b) => ({ open: b.text[lang] ?? "", plan: [] })),
  ];
  const found: Scenario[] = [];
  while (todo.length && found.length < MAX_SCENARIOS) {
    const { open, plan } = todo.shift()!;
    const chat = simChat(spec, {
      userName: "Тест",
      languageCode: lang,
      now: () => new Date(now),
      random: () => 0,
    });
    const steps: TestStep[] = [];
    const path: string[] = [];
    const pressed = new Set<string>();
    let paid = 0;
    let next: Exclude<TestStep, { do: "wait" }> | null = { do: "command", value: "start" };
    while (next && steps.length < MAX_ACTIONS) {
      steps.push(next);
      if (next.do === "press") pressed.add(next.value);
      let out: OutMessage[];
      try {
        out = await act(chat, next);
      } catch {
        // Ошибку покажет сама проверка: разговор обрывается на этом действии.
        break;
      }
      next = null;
      if (open && steps.length === 1) {
        next = { do: "send", value: open };
        continue;
      }
      const invoices = await chat.store.listRows(INVOICES);
      if (chat.outbox.invoices.length > paid) {
        paid = chat.outbox.invoices.length;
        next = { do: "pay" };
        continue;
      }
      if (invoices.some((r) => r.status === "reported")) {
        next = { do: "owner_confirms" };
        continue;
      }
      const conv = await chat.store.getConversation("1001");
      if (conv?.mode === "operator") break;
      const waiting = conv?.waiting ? spec.steps[conv.waiting] : undefined;
      // Сообщение с кнопками тоже «ждёт», но это развилка, а не вопрос.
      if (waiting && waiting.type !== "message") {
        next = reply(spec, waiting, chat, pressed, now);
        continue;
      }
      const options = choices(out);
      const planned = options.find((b) => b.text === plan[path.length]);
      const fresh = options.filter((b) => !seen.has(`${b.text}|${b.data}`));
      // Развилку, до которой дошли впервые, запоминаем: остальные её кнопки пройдут другие разговоры.
      const go = planned ?? (plan.length > path.length ? undefined : fresh[0]);
      if (!go) break;
      for (const b of planned ? [go] : fresh) {
        seen.add(`${b.text}|${b.data}`);
        if (b !== go) todo.push({ ...(open ? { open } : {}), plan: [...path, b.text] });
      }
      path.push(go.text);
      next = { do: "press", value: go.text };
    }
    const base = ([...(open ? [open] : []), ...path].join(", ") || "/start").slice(0, 100);
    const twins = found.filter((s) => s.name === base || s.name.startsWith(`${base} (`)).length;
    found.push({ name: twins ? `${base} (${twins + 1})` : base, lang, steps });
  }
  return found;
}
