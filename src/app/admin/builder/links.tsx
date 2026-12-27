import { useEffect, useState } from "react";
import {
  builderLinksFn,
  renewBuilderKeyFn,
  setBuilderChannelFn,
} from "@/app/admin/builder-links.functions";
import { Card, ErrorBox, useAction } from "@/app/ui";
import type { Screen } from "./shared";

type Links = Awaited<ReturnType<typeof builderLinksFn>>;

type Channel = Links["channels"][number]["channel"];
const CHANNEL_NAMES: Record<Channel, string> = { instagram: "Instagram", whatsapp: "WhatsApp" };
const LIMITS = [
  "builder.links.metaLimitButtons",
  "builder.links.metaLimitDay",
  "builder.links.metaLimitMail",
  "builder.links.metaLimitOnly",
] as const;

/** Связь бота с остальным делом владельца: кнопка на сайт, события, календарь. */
export function LinksCard({ s, canLaunch }: { s: Screen; canLaunch: boolean }) {
  const [links, setLinks] = useState<Links | null>(null);
  /** Новый ключ живёт только на экране: второй раз сервер его не покажет. */
  const [key, setKey] = useState<string | null>(null);
  const load = useAction(async () => setLinks(await builderLinksFn()));
  const renew = useAction(async () => {
    if (links?.hasKey && !window.confirm(s.t("builder.links.renewConfirm"))) return;
    setKey((await renewBuilderKeyFn()).key);
    await load.run();
  });
  const meta = useAction(async (channel: Channel, on: boolean) => {
    const name = CHANNEL_NAMES[channel];
    if (on && !window.confirm(s.t("builder.links.metaConfirm", { name }))) return;
    await setBuilderChannelFn({ data: { channel, on } });
    await load.run();
  });
  useEffect(() => {
    void load.run().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Card title={s.t("builder.links.title")}>
      <ErrorBox error={load.error ?? renew.error ?? meta.error} />
      {links ? (
        <div className="space-y-4 text-sm">
          <section className="space-y-2">
            <h3 className="font-medium">{s.t("builder.links.site")}</h3>
            {links.bot ? (
              <>
                <p className="text-xs text-muted">{s.t("builder.links.siteHint")}</p>
                <Code s={s} name={s.t("builder.links.site")} text={siteButton(links.bot, s)} />
              </>
            ) : (
              <p className="text-xs text-muted">{s.t("builder.launch.noTelegram")}</p>
            )}
          </section>
          <section className="space-y-2 border-t border-line pt-3">
            <h3 className="font-medium">{s.t("builder.links.meta")}</h3>
            <p className="text-xs text-muted">{s.t("builder.links.metaHint")}</p>
            {links.channels.map((c) => {
              const why = !c.inPlan
                ? "builder.links.metaPlan"
                : c.account === null
                  ? "builder.links.metaConnect"
                  : links.live
                    ? null
                    : "builder.links.metaLive";
              return (
                <div key={c.channel} className="space-y-1">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={c.on}
                      disabled={!canLaunch || meta.busy || (!c.on && why !== null)}
                      onChange={(e) => void meta.run(c.channel, e.target.checked).catch(() => {})}
                    />
                    <span>{CHANNEL_NAMES[c.channel]}</span>
                    {c.account ? <span className="text-xs text-muted">{c.account}</span> : null}
                  </label>
                  {why ? <p className="pl-6 text-xs text-muted">{s.t(why)}</p> : null}
                </div>
              );
            })}
            <details className="text-xs">
              <summary className="cursor-pointer">{s.t("builder.links.metaLimits")}</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
                {LIMITS.map((k) => (
                  <li key={k}>{s.t(k)}</li>
                ))}
              </ul>
            </details>
          </section>
          <section className="space-y-2 border-t border-line pt-3">
            <h3 className="font-medium">{s.t("builder.links.key")}</h3>
            <p className="text-xs text-muted">{s.t("builder.links.keyHint")}</p>
            {key ? (
              <>
                <Code s={s} name={s.t("builder.links.key")} text={key} />
                <p className="text-xs text-warn">{s.t("builder.links.once")}</p>
              </>
            ) : links.hasKey ? (
              <p className="text-xs">{s.t("builder.links.hasKey")}</p>
            ) : null}
            {canLaunch ? (
              <button
                type="button"
                className="btn-secondary text-xs"
                disabled={renew.busy}
                onClick={() => void renew.run().catch(() => {})}
              >
                {s.t(links.hasKey ? "builder.links.renew" : "builder.links.create")}
              </button>
            ) : null}
          </section>
          {links.hasKey ? (
            <>
              <section className="space-y-2 border-t border-line pt-3">
                <h3 className="font-medium">{s.t("builder.links.in")}</h3>
                <p className="text-xs text-muted">{s.t("builder.links.inHint")}</p>
                {links.event ? (
                  <Code
                    s={s}
                    name={s.t("builder.links.in")}
                    text={request(links.inbound, links.event, key)}
                  />
                ) : (
                  <p className="text-xs">{s.t("builder.links.noEvents")}</p>
                )}
              </section>
              {links.calendar ? (
                <section className="space-y-2 border-t border-line pt-3">
                  <h3 className="font-medium">{s.t("builder.links.calendar")}</h3>
                  <p className="text-xs text-muted">{s.t("builder.links.calendarHint")}</p>
                  <Code s={s} name={s.t("builder.links.calendar")} text={links.calendar} />
                </section>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

/** Обычная ссылка без скриптов: сайт не замедлит и не сломает. */
const siteButton = (bot: string, s: Screen) =>
  `<a href="https://t.me/${bot}?start=site" target="_blank" rel="noopener" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#0a6ebd;color:#ffffff;font:600 16px sans-serif;text-decoration:none">${s.t("builder.links.siteButton")}</a>`;

const request = (url: string, event: { code: string; fields: string[] }, key: string | null) =>
  [
    `curl -X POST ${url} \\`,
    `  -H "Authorization: Bearer ${key ?? "ffb_…"}" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '${JSON.stringify({
      event: event.code,
      chat_id: "123456789",
      id: "1001",
      data: Object.fromEntries(event.fields.map((f) => [f, "…"])),
    })}'`,
  ].join("\n");

function Code({ s, name, text }: { s: Screen; name: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <pre
        aria-label={name}
        className="max-h-40 overflow-auto rounded-md border border-line p-2 text-xs break-all whitespace-pre-wrap"
      >
        {text}
      </pre>
      <button
        type="button"
        className="btn-ghost mt-1 text-xs"
        aria-label={`${s.t("builder.links.copy")}: ${name}`}
        onClick={() => {
          navigator.clipboard?.writeText(text).then(
            () => setCopied(true),
            () => setCopied(false),
          );
        }}
      >
        {s.t(copied ? "builder.links.copied" : "builder.links.copy")}
      </button>
    </div>
  );
}
