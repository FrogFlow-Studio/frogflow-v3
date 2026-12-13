import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { cabinetCompleteFn, cabinetFn } from "@/app/cabinet/cabinet.functions";
import { CABINET_TEXTS, type CabinetLang, type CabinetLesson } from "@/v4/cabinet/cabinet";
import { LESSON_QUIZ_TEXTS } from "@/v4/channels/buyer-texts";

/** Кабинет покупателя v4 по ссылке из сообщения (решение 12). */
export const Route = createFileRoute("/c/$botId/$token")({
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  loader: ({ params }) => cabinetFn({ data: { botId: params.botId, token: params.token } }),
  component: CabinetPage,
});

const LOCALE: Record<CabinetLang, string> = { ru: "ru-RU", kk: "kk-KZ", en: "en-GB", uz: "uz-UZ" };

function CabinetPage() {
  const cab = Route.useLoaderData();
  const { botId, token } = Route.useParams();
  const lang: CabinetLang = cab?.lang ?? "ru";
  const t = (k: keyof typeof CABINET_TEXTS) => CABINET_TEXTS[k][lang];
  return (
    <main className="mx-auto max-w-xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-semibold">{t("title")}</h1>
      {!cab ? (
        <p className="text-muted">{t("invalid")}</p>
      ) : (
        <ul className="space-y-4">
          {cab.entries.map((e) => (
            <li key={e.accessId} className="rounded-lg border border-line p-4">
              <div className="font-medium">{e.title}</div>
              {e.endsAt ? (
                <div className="text-sm text-muted">
                  {t("until")} {new Date(e.endsAt).toLocaleDateString(LOCALE[lang])}
                </div>
              ) : null}
              {e.files.length ? (
                <ul className="mt-2 space-y-1">
                  {e.files.map((f) => (
                    <li key={f.id}>
                      <a
                        className="text-accent underline"
                        href={`/api/c/${botId}/${token}/${f.id}`}
                        rel="nofollow"
                      >
                        {f.name}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : e.kind === "file" ? (
                <div className="mt-2 text-sm text-muted">{t("noFiles")}</div>
              ) : null}
              {e.lessons.length ? (
                <div className="mt-3">
                  <div className="mb-1 text-sm font-medium">{t("lessons")}</div>
                  <ol className="space-y-3">
                    {e.lessons.map((l) => (
                      <LessonItem key={l.id} lesson={l} lang={lang} botId={botId} token={token} />
                    ))}
                  </ol>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function LessonItem({
  lesson,
  lang,
  botId,
  token,
}: {
  lesson: CabinetLesson;
  lang: CabinetLang;
  botId: string;
  token: string;
}) {
  const router = useRouter();
  const t = (k: keyof typeof CABINET_TEXTS) => CABINET_TEXTS[k][lang];
  const [busy, setBusy] = useState(false);
  if (!lesson.open)
    return (
      <li className="text-sm text-muted">
        {lesson.position}. {lesson.title} · {t("opensOn")}{" "}
        {new Date(lesson.opensAt).toLocaleDateString(LOCALE[lang])}
      </li>
    );
  return (
    <li className="text-sm">
      <div className="font-medium">
        {lesson.position}. {lesson.title}
        {lesson.done ? <span className="ml-2 text-muted">✓ {t("done")}</span> : null}
      </div>
      {lesson.body ? <p className="mt-1 whitespace-pre-line">{lesson.body}</p> : null}
      {lesson.link ? (
        <a
          className="text-accent underline"
          href={lesson.link}
          target="_blank"
          rel="noopener noreferrer nofollow"
        >
          {t("openLink")}
        </a>
      ) : null}
      {!lesson.done && lesson.quiz ? (
        <div className="mt-1 text-sm text-muted">{LESSON_QUIZ_TEXTS.IN_CHAT[lang]}</div>
      ) : !lesson.done ? (
        <div className="mt-1">
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void cabinetCompleteFn({ data: { botId, token, lessonId: lesson.id } })
                .then(() => router.invalidate())
                .finally(() => setBusy(false));
            }}
          >
            {t("markDone")}
          </button>
        </div>
      ) : null}
    </li>
  );
}
