import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { v4TrackFn } from "@/app/admin/v4-today.functions";
import { useAction } from "@/app/ui";
import { panelT } from "@/v4/screens/panel-texts";
import type { SellerLang } from "@/v4/screens/screens";

/** Трек-номер посылки: покупатель получает его сообщением в своём канале («Сегодня» и «Заказы» v4). */
export function V4TrackForm({ orderId, lang }: { orderId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const router = useRouter();
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4TrackFn({ data: { orderId, text } });
    if (r.ok) {
      setNote(t(r.value === "already" ? "trackAlready" : "trackSent"));
      setText("");
    } else setNote(r.code === "bad_status" ? t("trackBad") : r.code);
    await router.invalidate();
  });
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <input
        className="input max-w-xs"
        aria-label={t("trackLabel")}
        placeholder={t("trackLabel")}
        value={text}
        maxLength={300}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="btn-secondary" disabled={act.busy || !text.trim()}>
        {t("trackSend")}
      </button>
      {note ? (
        <span className="text-muted" role="status">
          {note}
        </span>
      ) : null}
    </form>
  );
}
