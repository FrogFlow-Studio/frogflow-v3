import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { scanTicketFn } from "@/app/builder-scan/scan.functions";
import { scanT, type ScanKey } from "@/app/builder-scan/i18n";

/**
 * Сканер билетов «Своего бота»: приложение внутри чата для контролёра на входе. Открывается
 * кнопкой на /scan в боте. Камеру даёт Telegram (showScanQrPopup), проверку и отметку — сервер.
 */
export const Route = createFileRoute("/scan/$bot")({
  head: () => ({
    meta: [{ title: "Scanner" }, { name: "robots", content: "noindex" }],
    scripts: [{ src: "https://telegram.org/js/telegram-web-app.js" }],
  }),
  component: ScanPage,
});

type WebApp = {
  initData: string;
  initDataUnsafe?: { user?: { language_code?: string } };
  ready(): void;
  expand(): void;
  showScanQrPopup(params: { text?: string }, cb: (text: string) => boolean | void): void;
  closeScanQrPopup(): void;
  HapticFeedback?: { notificationOccurred(type: "success" | "error" | "warning"): void };
};

const webApp = () => (globalThis as { Telegram?: { WebApp?: WebApp } }).Telegram?.WebApp ?? null;

type Shown = { tone: "ok" | "bad" | "info"; title: string; lines: string[] };

function ScanPage() {
  const { bot } = Route.useParams();
  const [lang, setLang] = useState<string | null>(null);
  const [state, setState] = useState<Shown | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const t = scanT(lang);

  const access = (a: string): Shown | null =>
    a === "ok" ? null : { tone: "bad", title: t(a as ScanKey), lines: [] };

  useEffect(() => {
    const app = webApp();
    if (!app?.initData) {
      setState({ tone: "info", title: scanT(navigator.language)("outside"), lines: [] });
      return;
    }
    app.ready();
    app.expand();
    setLang(app.initDataUnsafe?.user?.language_code ?? null);
    void scanTicketFn({ data: { bot, initData: app.initData } })
      .then((r) => {
        setState(access(r.access));
        setReady(r.access === "ok");
      })
      .catch(() => setState({ tone: "bad", title: t("failed"), lines: [] }));
    // Один раз при открытии: подпись Telegram не меняется, пока приложение открыто.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot]);

  const check = async (qr: string) => {
    const app = webApp();
    if (!app) return;
    setBusy(true);
    try {
      const r = await scanTicketFn({ data: { bot, initData: app.initData, qr } });
      const denied = access(r.access);
      if (denied || !("scan" in r) || !r.scan) {
        setState(denied ?? { tone: "bad", title: t("failed"), lines: [] });
        app.HapticFeedback?.notificationOccurred("error");
        return;
      }
      const s = r.scan;
      if (s.result === "ok") {
        setState({
          tone: "ok",
          title: t("ok"),
          lines: [s.number, s.holder, s.event].filter(Boolean),
        });
        app.HapticFeedback?.notificationOccurred("success");
      } else if (s.result === "used") {
        const time = s.usedAt
          ? new Date(s.usedAt).toLocaleTimeString(lang ?? undefined, {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "";
        setState({
          tone: "bad",
          title: t("used"),
          lines: [s.number, s.holder, time ? t("usedAt", { time }) : ""].filter(Boolean),
        });
        app.HapticFeedback?.notificationOccurred("error");
      } else {
        setState({ tone: "bad", title: t("unknown"), lines: [] });
        app.HapticFeedback?.notificationOccurred("error");
      }
    } catch {
      setState({ tone: "bad", title: t("failed"), lines: [] });
    } finally {
      setBusy(false);
    }
  };

  const open = () =>
    webApp()?.showScanQrPopup({ text: t("hint") }, (text) => {
      void check(text);
      // true закрывает окно камеры: результат виден на странице, следующий гость — новой кнопкой.
      return true;
    });

  const tone =
    state?.tone === "ok"
      ? "bg-ok text-white"
      : state?.tone === "bad"
        ? "bg-danger text-white"
        : "bg-surface-2";
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-4 p-4">
      <h1 className="text-lg font-semibold">{t("title")}</h1>
      {state && (
        <div className={`rounded-2xl p-6 text-center ${tone}`} role="status">
          <div className="text-2xl font-bold">{state.title}</div>
          {state.lines.map((l, i) => (
            <div key={i} className="mt-1 text-base">
              {l}
            </div>
          ))}
        </div>
      )}
      {ready && (
        <>
          <button type="button" className="btn-primary h-14 text-lg" disabled={busy} onClick={open}>
            {t("scan")}
          </button>
          <p className="text-center text-sm text-muted">{t("hint")}</p>
        </>
      )}
    </main>
  );
}
