import type { AssistantEvent } from "@/core/assistant/agent/run";

/**
 * Ответ помощника потоком (серверная функция отдаёт ReadableStream): шаги
 * «смотрю… меняю…», текст по мере печати и в конце — итог хода, тот же, что
 * раньше возвращался целиком. Окно закрыли — поток молчит, ход доводится до
 * конца (деньги, откат и журнал не обрываются на середине).
 */
export type StreamItem<R> = AssistantEvent | { type: "done"; result: R };

export function assistantStream<R>(
  run: (onEvent: (e: AssistantEvent) => void) => Promise<R>,
  failed: R,
): ReadableStream<StreamItem<R>> {
  let open = true;
  return new ReadableStream<StreamItem<R>>({
    async start(c) {
      const push = (x: StreamItem<R>) => {
        if (!open) return;
        try {
          c.enqueue(x);
        } catch {
          open = false;
        }
      };
      let result = failed;
      try {
        result = await run(push);
      } catch (e) {
        console.error("[assistant] поток", e instanceof Error ? e.message : e);
      }
      push({ type: "done", result });
      if (open) {
        open = false;
        try {
          c.close();
        } catch {
          // уже закрыт получателем
        }
      }
    },
    cancel() {
      open = false;
    },
  });
}

/** Чтение потока в окне: события по одному, в конце — итог (нет итога — null). */
export async function readAssistantStream<R>(
  stream: ReadableStream<StreamItem<R>>,
  onEvent: (e: AssistantEvent) => void,
): Promise<R | null> {
  const reader = stream.getReader();
  let result: R | null = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.type === "done") result = value.result;
    else onEvent(value);
  }
  return result;
}
