import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { v4AssistantFn } from "@/app/admin/v4-assistant.functions";
import { adminT } from "@/app/i18n/admin";
import type { Locale } from "@/core/i18n/locale";

/**
 * Комната помощника: первый экран магазина на v4. Модель на стоянке говорит
 * одной фразой и ничего не делает. Когда модель ответит, та же фраза
 * сменяется её текстом.
 */
export function ShopAssistant({ name, locale }: { name: string; locale: Locale }) {
  const t = adminT(locale);
  const parked = t("room.voice", { shop: name });
  const [text, setText] = useState("");
  const [voice, setVoice] = useState(parked);
  const [busy, setBusy] = useState(false);

  const say = async (body: string) => {
    const said = body.trim();
    if (!said || busy) return;
    setText("");
    setBusy(true);
    try {
      const r = await v4AssistantFn({ data: { text: said, lang: locale } });
      if (r.state === "reply" && r.text.trim()) setVoice(r.text);
      else if (r.state === "not_v4") setVoice(t("palette.assistantNotV4"));
      else if (r.state === "no_access") setVoice(t("palette.assistantNoAccess"));
      else setVoice(parked);
    } catch {
      setVoice(t("palette.assistantFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[68vh] max-w-xl flex-col justify-center py-16">
      <p className="text-3xl font-medium tracking-tight">{name}</p>
      <p className="mt-6 text-lg leading-relaxed text-muted" aria-live="polite">
        {voice}
      </p>
      <form
        className="mt-10 flex items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void say(text);
        }}
      >
        <input
          className="min-w-0 flex-1 border-0 border-b border-line bg-transparent py-2 text-lg outline-none focus:border-fg"
          aria-label={t("nav.room")}
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn-ghost px-2 text-lg" aria-label={t("room.send")}>
          →
        </button>
      </form>
      <nav className="mt-16 flex flex-wrap gap-x-6 gap-y-3 text-sm" aria-label={name}>
        <Link to="/admin/v4-orders" className="text-muted hover:text-fg">
          {t("nav.v4Orders")}
        </Link>
        <Link to="/admin/v4-catalog" className="text-muted hover:text-fg">
          {t("nav.v4Catalog")}
        </Link>
        <Link to="/admin/v4-talks" className="text-muted hover:text-fg">
          {t("nav.v4Talks")}
        </Link>
        <Link to="/admin/v4-buyers" className="text-muted hover:text-fg">
          {t("nav.v4Buyers")}
        </Link>
      </nav>
    </div>
  );
}
