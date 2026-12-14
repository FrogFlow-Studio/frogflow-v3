import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { v4AssistantFn } from "@/app/admin/v4-assistant.functions";
import { adminT } from "@/app/i18n/admin";
import type { Locale } from "@/core/i18n/locale";

type Turn = { who: "me" | "ai"; text: string; confirm?: boolean; failed?: boolean };

/**
 * Помощник магазина на v4 — на виду, не в поиске. Модель на стоянке
 * (askV4Assistant → parkedAgentModel): строка под заголовком говорит это
 * прямо, ответ на сообщение — та же честная фраза.
 */
export function ShopAssistant({ locale }: { locale: Locale }) {
  const t = adminT(locale);
  const router = useRouter();
  const [text, setText] = useState("");
  const [chat, setChat] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);

  const ask = async (said: string) => {
    const body = said.trim();
    if (!body || busy) return;
    setChat((c) => [...c, { who: "me", text: body }]);
    setText("");
    setBusy(true);
    try {
      const r = await v4AssistantFn({ data: { text: body, lang: locale } });
      const turn: Turn =
        r.state === "reply"
          ? { who: "ai", text: r.text, confirm: r.confirm }
          : {
              who: "ai",
              text: t(
                r.state === "off"
                  ? "palette.assistantOff"
                  : r.state === "not_v4"
                    ? "palette.assistantNotV4"
                    : "palette.assistantNoAccess",
              ),
            };
      setChat((c) => [...c, turn]);
      if (r.state === "reply" && r.actions.some((a) => a.ok)) await router.invalidate();
    } catch {
      setChat((c) => [...c, { who: "ai", text: t("palette.assistantFailed"), failed: true }]);
    } finally {
      setBusy(false);
    }
  };

  const lastAi = chat.filter((x) => x.who === "ai").at(-1);

  return (
    <section aria-label={t("palette.assistant")} className="mb-4 border border-line bg-surface p-4">
      <h2 className="text-base font-semibold">{t("palette.assistant")}</h2>
      <p className="mt-1 text-sm text-muted">{t("palette.assistantOff")}</p>
      {chat.length > 0 && (
        <div className="mt-3 space-y-2 text-sm" aria-live="polite">
          {chat.map((m, i) => (
            <p
              key={i}
              className={
                m.who === "me"
                  ? "whitespace-pre-wrap rounded-md bg-surface-2 px-3 py-2"
                  : `whitespace-pre-wrap ${m.failed ? "text-danger" : ""}`
              }
            >
              {m.text}
            </p>
          ))}
          {busy && <p className="text-muted">{t("palette.assistantThinking")}</p>}
          {!busy && lastAi?.confirm && chat.at(-1) === lastAi && (
            <div className="flex gap-2">
              <button
                type="button"
                className="btn-primary"
                onClick={() => void ask(t("palette.yes"))}
              >
                {t("palette.yes")}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void ask(t("palette.no"))}
              >
                {t("palette.no")}
              </button>
            </div>
          )}
        </div>
      )}
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        <input
          className="input flex-1"
          aria-label={t("palette.assistant")}
          placeholder={t("desk.assistant.placeholder")}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn-primary" disabled={busy || !text.trim()}>
          {t("desk.assistant.send")}
        </button>
      </form>
    </section>
  );
}
