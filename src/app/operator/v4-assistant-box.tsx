import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { v4OperatorAssistantFn } from "@/app/operator/v4-assistant.functions";
import { Card } from "@/app/ui";
import { BURNING_EXAMPLE } from "@/v4/screens/console";

type Turn = { who: "me" | "ai"; text: string; failed?: boolean };

/**
 * Помощник оператора на «Внимание (v4)»: вопрос словами — ответ здесь же.
 * После его действий стол перечитывается. Пока модели нет — пишет, что выключен.
 */
export function V4OperatorAssistantBox() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [chat, setChat] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    const said = text.trim();
    if (!said || busy) return;
    setChat((c) => [...c, { who: "me", text: said }]);
    setText("");
    setBusy(true);
    try {
      const r = await v4OperatorAssistantFn({ data: { text: said } });
      setChat((c) => [
        ...c,
        {
          who: "ai",
          text:
            r.state === "off"
              ? "Помощник пока выключен: ИИ-модель для него ещё не подключена."
              : r.text,
        },
      ]);
      if (r.state === "reply" && r.actions.some((a) => a.ok)) await router.invalidate();
    } catch {
      setChat((c) => [
        ...c,
        { who: "ai", text: "Помощник не ответил. Попробуйте ещё раз.", failed: true },
      ]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Помощник">
      <p className="mb-2 text-xs text-muted">
        Модель на стоянке. Пример «что горит у магазинов?» отвечает без неё, тем же путём, что «что
        горит».
      </p>
      <div className="space-y-2 text-sm" aria-live="polite" aria-label="Ответы помощника">
        {chat.map((m, i) => (
          <p
            key={i}
            className={
              m.who === "me"
                ? "ml-8 whitespace-pre-wrap rounded-md bg-surface-2 px-3 py-2"
                : `mr-8 whitespace-pre-wrap ${m.failed ? "text-danger" : ""}`
            }
          >
            {m.text}
          </p>
        ))}
        {busy && <p className="text-muted">Думаю…</p>}
      </div>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <input
          className="input flex-1"
          aria-label="Вопрос помощнику"
          placeholder={`Например: ${BURNING_EXAMPLE}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn-primary" disabled={busy || !text.trim()}>
          Спросить
        </button>
      </form>
    </Card>
  );
}
