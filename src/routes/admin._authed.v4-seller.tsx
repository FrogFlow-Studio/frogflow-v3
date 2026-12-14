import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  saveV4QuietFn,
  saveV4SellerSettingsFn,
  v4SellerSettingsFn,
} from "@/app/admin/v4-seller.functions";
import { v4ContactLinkFn, v4SetContactLinkFn } from "@/app/admin/v4-contact.functions";
import { v4DeliveryNoteFn, v4SetDeliveryNoteFn } from "@/app/admin/v4-delivery-note.functions";
import { v4LessonsByBotFn, v4SetLessonsByBotFn } from "@/app/admin/v4-lessons-by-bot.functions";
import { v4PdfWatermarkFn, v4SetPdfWatermarkFn } from "@/app/admin/v4-pdf-watermark.functions";
import { v4ProofEtaFn, v4SetProofEtaFn } from "@/app/admin/v4-proof-eta.functions";
import { Card, Empty, ErrorBox, PageTitle, useAction } from "@/app/ui";
import { roleAllows } from "@/core/auth/roles";
import { panelT, type PanelKey } from "@/v4/screens/panel-texts";
import { channelDesk } from "@/v4/screens/seller-day";
import { issueText, type ProfileIssue } from "@/v4/seller/profile-check";
import { READINESS_HINTS, type Readiness } from "@/v4/seller/readiness";
import type { SellerQuiet } from "@/v4/seller/quiet";
import type { SellerSettings } from "@/v4/seller/settings";

/**
 * «ИИ-продавец (v4)»: анкета продавца, из которой консультант v4 берёт
 * условия, и стоп-слова для комментариев. Баланс ИИ — только показ.
 */
export const Route = createFileRoute("/admin/_authed/v4-seller")({
  loader: () => v4SellerSettingsFn(),
  component: V4SellerPage,
});

const FIELDS: Array<{
  key: keyof SellerSettings["profile"];
  label: PanelKey;
  hint?: PanelKey;
  rows: number;
}> = [
  { key: "shop_name", label: "fShopName", rows: 1 },
  { key: "about", label: "fAbout", hint: "pAbout", rows: 4 },
  { key: "payment_terms", label: "fPayment", hint: "pPayment", rows: 3 },
  { key: "delivery_terms", label: "fDelivery", hint: "pDelivery", rows: 3 },
  { key: "tone", label: "fTone", hint: "pTone", rows: 2 },
  { key: "advantages", label: "fAdvantages", hint: "pAdvantages", rows: 3 },
  { key: "voice_examples", label: "fVoice", hint: "pVoice", rows: 4 },
  { key: "work_hours_note", label: "fWorkHours", hint: "pWorkHours", rows: 1 },
];

function V4SellerPage() {
  const view = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  return (
    <>
      <PageTitle title={t("sellerTitle")} subtitle={t("sellerSubtitle")} />
      {view.state === "not_connected" ? (
        <Empty>{t("notConnected")}</Empty>
      ) : view.state === "no_shop" ? (
        <Empty>{t("noShop")}</Empty>
      ) : (
        <>
          {view.shopUrl ? (
            <Card title={t("sellerTitle")}>
              <p className="whitespace-pre-line text-sm">
                {channelDesk(view.shopUrl, shop.locale)}
              </p>
            </Card>
          ) : null}
          {view.readiness ? <ReadinessCard readiness={view.readiness} /> : null}
          <CheckCard issues={view.issues} />
          {view.quiet && shop.modules.notify_in_bot ? <QuietForm quiet={view.quiet} /> : null}
          <ContactForm />
          <DeliveryNoteForm />
          <WatermarkForm />
          <ProofEtaForm />
          {shop.modules.courses ? <LessonsByBotForm /> : null}
          <SellerForm settings={view.settings} />
        </>
      )}
    </>
  );
}

function ReadinessCard({ readiness }: { readiness: Readiness }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const lang = (["ru", "kk", "en", "uz"] as const).find((l) => l === shop.locale) ?? "ru";
  return (
    <Card>
      <div className="text-sm font-medium">
        {t("readiness")}: {readiness.score}/100
      </div>
      {readiness.missing.length ? (
        <ul className="mt-2 list-disc pl-5 text-sm text-muted">
          {readiness.missing.map((m) => (
            <li key={m}>{READINESS_HINTS[m][lang]}</li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

function CheckCard({ issues }: { issues: ProfileIssue[] }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const lang = (["ru", "kk", "en", "uz"] as const).find((l) => l === shop.locale) ?? "ru";
  return (
    <Card title={t("checkTitle")}>
      {issues.length ? (
        <ul className="list-disc pl-5 text-sm">
          {issues.map((i, n) => (
            <li key={`${i.kind}-${n}`}>{issueText(i, lang)}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{t("checkClean")}</p>
      )}
      <p className="mt-2 text-sm text-muted">{t("checkAiOff")}</p>
    </Card>
  );
}

function SellerForm({ settings }: { settings: SellerSettings }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const canWrite = roleAllows(shop.role, "admin");
  const [profile, setProfile] = useState<Record<string, string>>({ ...settings.profile });
  const [spam, setSpam] = useState(settings.spamWords.join("\n"));
  const [note, setNote] = useState<string | null>(null);
  const save = useAction(async () => {
    const r = await saveV4SellerSettingsFn({
      data: { profile, spamWords: spam.split("\n"), version: settings.version },
    });
    setNote(r.ok ? t("saved") : t("stale"));
    if (r.ok) await router.invalidate();
  });
  return (
    <Card>
      <div className="space-y-4">
        {FIELDS.map((f) => (
          <label key={f.key} className="block text-sm">
            <span className="mb-1 block font-medium">{t(f.label)}</span>
            <textarea
              className="input w-full"
              rows={f.rows}
              maxLength={2000}
              {...(f.hint ? { placeholder: t(f.hint) } : {})}
              disabled={!canWrite}
              value={profile[f.key] ?? ""}
              onChange={(e) => setProfile({ ...profile, [f.key]: e.target.value })}
            />
          </label>
        ))}
        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t("fSpam")}</span>
          <textarea
            className="input w-full"
            rows={4}
            disabled={!canWrite}
            value={spam}
            onChange={(e) => setSpam(e.target.value)}
          />
        </label>
        <div className="text-sm text-muted">
          {t("aiLimit")}: ${(settings.roomMicroUsd / 1_000_000).toFixed(2)}
        </div>
        {canWrite ? (
          <button
            type="button"
            className="btn-primary"
            disabled={save.busy}
            onClick={() => void save.run().catch(() => {})}
          >
            {t("save")}
          </button>
        ) : null}
        {note ? <div className="text-sm">{note}</div> : null}
        <ErrorBox error={save.error} />
      </div>
    </Card>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);

/** «Чек получен — кто проверит» (171), как v3 delivery.proof_eta. */
function ProofEtaForm() {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const canWrite = roleAllows(shop.role, "manager");
  const [on, setOn] = useState<boolean | null>(null);
  const [checker, setChecker] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4ProofEtaFn().then((r) => {
      if (!live) return;
      setOn(r.on);
      setChecker(r.checker ?? "");
    });
    return () => {
      live = false;
    };
  }, []);
  const save = useAction(async (next: boolean) => {
    const v = checker.trim();
    if (v.length > 40 || /[<>&]/.test(v)) {
      setSaid(t("etaBad"));
      return;
    }
    const r = await v4SetProofEtaFn({ data: { on: next, checker: v || null } });
    if (r.ok) setOn(next);
    setSaid(r.ok ? t("saved") : t("etaBad"));
  });
  return (
    <Card title={t("etaTitle")}>
      <div className="space-y-3">
        <p className="text-sm text-muted">{t("etaHint")}</p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={on === true}
            disabled={!canWrite || on === null || save.busy}
            onChange={(e) => void save.run(e.target.checked).catch(() => {})}
          />
          {t("etaOn")}
        </label>
        <input
          className="input w-full"
          aria-label={t("etaChecker")}
          placeholder={t("etaChecker")}
          disabled={!canWrite || on === null}
          value={checker}
          maxLength={40}
          onChange={(e) => setChecker(e.target.value)}
        />
        {canWrite ? (
          <button
            type="button"
            className="btn-secondary"
            disabled={save.busy || on === null}
            onClick={() => void save.run(on === true).catch(() => {})}
          >
            {t("save")}
          </button>
        ) : null}
        {said ? <div className="text-sm">{said}</div> : null}
        <ErrorBox error={save.error} />
      </div>
    </Card>
  );
}

/** Урок сообщением боту (172), как v3 delivery.lessons_by_bot. */
function LessonsByBotForm() {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const canWrite = roleAllows(shop.role, "manager");
  const [on, setOn] = useState<boolean | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4LessonsByBotFn().then((r) => {
      if (live) setOn(r.on);
    });
    return () => {
      live = false;
    };
  }, []);
  const save = useAction(async (next: boolean) => {
    const r = await v4SetLessonsByBotFn({ data: { on: next } });
    setOn(r.on);
    setSaid(t("saved"));
  });
  return (
    <Card title={t("lbbTitle")}>
      <div className="space-y-3">
        <p className="text-sm text-muted">{t("lbbHint")}</p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={on === true}
            disabled={!canWrite || on === null || save.busy}
            onChange={(e) => void save.run(e.target.checked).catch(() => {})}
          />
          {t("lbbOn")}
        </label>
        {said ? <div className="text-sm">{said}</div> : null}
        <ErrorBox error={save.error} />
      </div>
    </Card>
  );
}

/** Водяной знак на PDF в кабинете (169), как v3 delivery.pdf_watermark. */
function WatermarkForm() {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const canWrite = roleAllows(shop.role, "manager");
  const [on, setOn] = useState<boolean | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4PdfWatermarkFn().then((r) => {
      if (live) setOn(r.on);
    });
    return () => {
      live = false;
    };
  }, []);
  const save = useAction(async (next: boolean) => {
    const r = await v4SetPdfWatermarkFn({ data: { on: next } });
    setOn(r.on);
    setSaid(t("saved"));
  });
  return (
    <Card title={t("wmTitle")}>
      <div className="space-y-3">
        <p className="text-sm text-muted">{t("wmHint")}</p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={on === true}
            disabled={!canWrite || on === null || save.busy}
            onChange={(e) => void save.run(e.target.checked).catch(() => {})}
          />
          {t("wmOn")}
        </label>
        {said ? <div className="text-sm">{said}</div> : null}
        <ErrorBox error={save.error} />
      </div>
    </Card>
  );
}

/** Приписка к сообщению о выдаче (168), как v3 delivery_email_note. */
function DeliveryNoteForm() {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const canWrite = roleAllows(shop.role, "manager");
  const [note, setNoteText] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4DeliveryNoteFn().then((r) => {
      if (live) setNoteText(r.note ?? "");
    });
    return () => {
      live = false;
    };
  }, []);
  const save = useAction(async () => {
    const v = note.trim();
    if (v.length > 1000) {
      setSaid(t("noteBad"));
      return;
    }
    const r = await v4SetDeliveryNoteFn({ data: { note: v || null } });
    setSaid(r.ok ? t("saved") : t("noteBad"));
  });
  return (
    <Card title={t("noteTitle")}>
      <div className="space-y-3">
        <p className="text-sm text-muted">{t("noteHint")}</p>
        <textarea
          className="input w-full"
          rows={3}
          aria-label={t("noteTitle")}
          disabled={!canWrite}
          value={note}
          maxLength={1000}
          onChange={(e) => setNoteText(e.target.value)}
        />
        {canWrite ? (
          <button
            type="button"
            className="btn-primary"
            disabled={save.busy}
            onClick={() => void save.run().catch(() => {})}
          >
            {t("save")}
          </button>
        ) : null}
        {said ? <div className="text-sm">{said}</div> : null}
        <ErrorBox error={save.error} />
      </div>
    </Card>
  );
}

/** Ссылка «связаться с продавцом» (167), как v3 admin_contact_link. */
function ContactForm() {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const canWrite = roleAllows(shop.role, "manager");
  const [link, setLink] = useState("");
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4ContactLinkFn().then((r) => {
      if (live) setLink(r.link ?? "");
    });
    return () => {
      live = false;
    };
  }, []);
  const save = useAction(async () => {
    const v = link.trim();
    if (v.length > 200 || /[\r\n]/.test(v)) {
      setNote(t("contactBad"));
      return;
    }
    const r = await v4SetContactLinkFn({ data: { link: v || null } });
    setNote(r.ok ? t("saved") : t("contactBad"));
  });
  return (
    <Card title={t("contactTitle")}>
      <div className="space-y-3">
        <p className="text-sm text-muted">{t("contactHint")}</p>
        <input
          className="input w-full"
          aria-label={t("contactTitle")}
          disabled={!canWrite}
          value={link}
          maxLength={200}
          onChange={(e) => setLink(e.target.value)}
        />
        {canWrite ? (
          <button
            type="button"
            className="btn-primary"
            disabled={save.busy}
            onClick={() => void save.run().catch(() => {})}
          >
            {t("save")}
          </button>
        ) : null}
        {note ? <div className="text-sm">{note}</div> : null}
        <ErrorBox error={save.error} />
      </div>
    </Card>
  );
}

function QuietForm({ quiet }: { quiet: SellerQuiet }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const canWrite = roleAllows(shop.role, "admin");
  const [from, setFrom] = useState(quiet.quietFrom === null ? "" : String(quiet.quietFrom));
  const [to, setTo] = useState(quiet.quietTo === null ? "" : String(quiet.quietTo));
  const [away, setAway] = useState(quiet.awayUntil ?? "");
  const [note, setNote] = useState<string | null>(null);
  const save = useAction(async () => {
    const r = await saveV4QuietFn({
      data: {
        quietFrom: from === "" ? null : Number(from),
        quietTo: to === "" ? null : Number(to),
        awayUntil: away || null,
      },
    });
    setNote(r.ok ? t("saved") : t("quietBad"));
    if (r.ok) await router.invalidate();
  });
  const hourSelect = (id: string, label: string, value: string, set: (v: string) => void) => (
    <div className="text-sm">
      {/* Подпись отдельно от списка: иначе в имя поля попадают все 24 часа. */}
      <label htmlFor={id} className="mb-1 block font-medium">
        {label}
      </label>
      <select
        id={id}
        className="input"
        disabled={!canWrite}
        value={value}
        onChange={(e) => set(e.target.value)}
      >
        <option value="">{t("quietOff")}</option>
        {HOURS.map((h) => (
          <option key={h} value={String(h)}>
            {String(h).padStart(2, "0")}:00
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <Card title={t("quietTitle")}>
      <div className="space-y-3">
        <p className="text-sm text-muted">
          {t("quietHint")} ({quiet.timezone})
        </p>
        <div className="flex flex-wrap gap-3">
          {hourSelect("v4-quiet-from", t("quietFrom"), from, setFrom)}
          {hourSelect("v4-quiet-to", t("quietTo"), to, setTo)}
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t("awayUntil")}</span>
            <input
              type="date"
              className="input"
              disabled={!canWrite}
              value={away}
              onChange={(e) => setAway(e.target.value)}
            />
          </label>
        </div>
        {canWrite ? (
          <button
            type="button"
            className="btn-primary"
            disabled={save.busy}
            onClick={() => void save.run().catch(() => {})}
          >
            {t("save")}
          </button>
        ) : null}
        {note ? <div className="text-sm">{note}</div> : null}
        <ErrorBox error={save.error} />
      </div>
    </Card>
  );
}
