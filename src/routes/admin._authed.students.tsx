import { HelpTip } from "@/app/admin/help-panel";
import { CourseFunnel } from "@/app/admin/course-funnel";
import {
  v4CertificateFn,
  v4ExtendFn,
  v4HomeworkFn,
  v4PauseFn,
  v4QuizFn,
  v4SchoolFn,
  v4StudentFn,
} from "@/app/admin/v4-school.functions";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { schoolStudentsFn } from "@/app/admin/courses.functions";
import { Badge, Card, Empty, PageTitle, useAction } from "@/app/ui";
import { schoolDeskText } from "@/v4/screens/school-stock";
import { adminT } from "@/app/i18n/admin";
import { canEdit } from "@/core/auth/roles";

/**
 * «Ученики» онлайн-школы: все ученики всех курсов — поток, тариф,
 * прогресс, задания, кто отстаёт. Исключить из канала и прочие действия —
 * в карточке курса.
 */
export const Route = createFileRoute("/admin/_authed/students")({
  beforeLoad: ({ context }) => {
    if (!context.shop.modules.courses)
      throw redirect({ to: "/admin/locked/$module", params: { module: "courses" } });
  },
  loader: () => schoolStudentsFn(),
  component: StudentsPage,
});

function StudentsPage() {
  const courses = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = adminT(shop.locale);
  const [onlyBehind, setOnlyBehind] = useState(false);
  const [course, setCourse] = useState("");
  const shown = courses.filter((c) => !course || c.productId === course);
  const total = courses.reduce((n, c) => n + c.students.length, 0);
  const [school, setSchool] = useState<string | null>(null);
  useEffect(() => {
    if (shop.platform !== "v4") return;
    const lang =
      shop.locale === "kk" || shop.locale === "en" || shop.locale === "uz" ? shop.locale : "ru";
    void v4SchoolFn({ data: { lang } }).then((view) => {
      if (view.state === "ready") setSchool(view.text);
    });
  }, [shop.platform, shop.locale]);
  return (
    <>
      <PageTitle title={t("students.title")} subtitle={t("students.subtitle", { n: total })} />
      {shop.platform === "v4" && school ? <SchoolDesk text={school} lang={shop.locale} /> : null}
      {courses.length === 0 ? (
        <Empty>
          {t("students.noCourses")}{" "}
          <Link
            to="/admin/products/$id"
            params={{ id: "new" }}
            className="text-accent hover:underline"
          >
            {t("products.addFirstCourse")}
          </Link>
        </Empty>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
            {courses.length > 1 && (
              <select
                className="input w-auto"
                aria-label={t("students.allCourses")}
                value={course}
                onChange={(e) => setCourse(e.target.value)}
              >
                <option value="">{t("students.allCourses")}</option>
                {courses.map((c) => (
                  <option key={c.productId} value={c.productId}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={onlyBehind}
                onChange={(e) => setOnlyBehind(e.target.checked)}
              />
              {t("product.studentBehindOnly")}
              <HelpTip article="students" anchor="filters" />
            </label>
            {canEdit(shop.role) && (
              <a
                className="btn-secondary text-xs"
                href={`/api/admin/export/students${course ? `?productId=${course}` : ""}`}
              >
                {t("common.downloadCsv")}
              </a>
            )}
          </div>
          <div className="space-y-4">
            {shown.map((c) => {
              const list = c.students.filter((s) => !onlyBehind || s.behind);
              return (
                <Card
                  key={c.productId}
                  title={
                    <Link
                      to="/admin/products/$id"
                      params={{ id: c.productId }}
                      className="hover:underline"
                    >
                      {c.name}
                    </Link>
                  }
                  actions={<Badge>{list.length}</Badge>}
                >
                  {list.length === 0 ? (
                    <p className="text-sm text-muted">{t("product.courseStudentsEmpty")}</p>
                  ) : (
                    <ul className="divide-y divide-line text-sm">
                      {list.map((s) => (
                        <li
                          key={s.orderItemId}
                          className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5"
                        >
                          <span className="min-w-[10rem] flex-1 truncate">
                            {s.buyer ?? `#${s.orderNo}`}
                            {s.tariff ? ` · ${s.tariff}` : ""}
                            {s.cohort ? ` · ${s.cohort}` : ""}
                          </span>
                          {s.behind && (
                            <span className="badge text-xs text-warn">
                              {t("product.studentBehind")}
                            </span>
                          )}
                          {s.expired && (
                            <span className="badge text-xs">{t("product.studentExpired")}</span>
                          )}
                          <span className="max-w-full min-w-0 text-xs text-muted tabular-nums">
                            {s.startedAt
                              ? t("product.courseProgress", {
                                  done: s.done,
                                  total: c.total,
                                  open: s.open,
                                })
                              : t("product.courseNotStarted")}
                            {s.homework.submitted + s.homework.accepted + s.homework.revise > 0 &&
                              ` · 📝 ${t("product.studentHomework", {
                                accepted: s.homework.accepted,
                                waiting: s.homework.submitted,
                                revise: s.homework.revise,
                              })}`}
                            {s.quiz.lessons > 0 &&
                              ` · 🧪 ${t("school.studentQuiz", {
                                passed: s.quiz.passed,
                                lessons: s.quiz.lessons,
                                attempts: s.quiz.attempts,
                              })}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <CourseFunnel productId={c.productId} t={t} />
                </Card>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

function SchoolDesk({ text, lang }: { text: string; lang: string }) {
  const copy = schoolDeskText(lang);
  const [buyerId, setBuyerId] = useState("");
  const [lessonId, setLessonId] = useState("");
  const [productId, setProductId] = useState("");
  const [holder, setHolder] = useState("");
  const [accessId, setAccessId] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [body, setBody] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const homework = useAction(async () => {
    const r = await v4HomeworkFn({ data: { buyerId, lessonId, body } });
    setNote(r.ok ? r.value : r.code);
  });
  const quiz = useAction(async () => {
    const r = await v4QuizFn({ data: { buyerId, lessonId } });
    setNote(r.ok ? "ok" : r.code);
  });
  const pause = useAction(async () => {
    const r = await v4PauseFn({ data: { buyerId, lessonId } });
    setNote(r.ok ? copy.pause : r.code);
  });
  const paper = useAction(async () => {
    const r = await v4CertificateFn({
      data: {
        buyerId,
        productId,
        holder,
        lang: lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru",
      },
    });
    setNote(r.ok ? r.value : r.code);
  });
  const extend = useAction(async () => {
    const r = await v4ExtendFn({ data: { accessId, endsAt } });
    setNote(r.ok ? r.value : r.code);
  });
  const student = useAction(async () => {
    const view = await v4StudentFn({
      data: {
        buyerId,
        lang: lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru",
      },
    });
    setNote(view.state === "ready" ? view.text : view.state);
  });
  return (
    <Card title={copy.title}>
      <p className="whitespace-pre-line text-sm">{text}</p>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void homework.run().catch(() => {});
        }}
      >
        <input
          value={buyerId}
          onChange={(e) => setBuyerId(e.target.value)}
          placeholder="buyer"
          className="rounded border px-2 py-1 text-sm"
        />
        <input
          value={lessonId}
          onChange={(e) => setLessonId(e.target.value)}
          placeholder="lesson"
          className="rounded border px-2 py-1 text-sm"
        />
        <input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={copy.homework}
          className="min-w-0 flex-1 rounded border px-2 py-1 text-sm"
        />
        <button type="submit" className="btn-secondary" disabled={homework.busy}>
          {copy.homework}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={quiz.busy}
          onClick={() => void quiz.run().catch(() => {})}
        >
          {copy.quiz}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={pause.busy}
          onClick={() => void pause.run().catch(() => {})}
        >
          {copy.pause}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={student.busy}
          onClick={() => void student.run().catch(() => {})}
        >
          {copy.student}
        </button>
        <input
          value={productId}
          onChange={(e) => setProductId(e.target.value)}
          placeholder="product"
          className="rounded border px-2 py-1 text-sm"
        />
        <input
          value={holder}
          onChange={(e) => setHolder(e.target.value)}
          placeholder={copy.certificate}
          className="rounded border px-2 py-1 text-sm"
        />
        <button
          type="button"
          className="btn-secondary"
          disabled={paper.busy}
          onClick={() => void paper.run().catch(() => {})}
        >
          {copy.certificate}
        </button>
        <input
          value={accessId}
          onChange={(e) => setAccessId(e.target.value)}
          placeholder="access"
          className="rounded border px-2 py-1 text-sm"
        />
        <input
          value={endsAt}
          onChange={(e) => setEndsAt(e.target.value)}
          placeholder={copy.extend}
          className="rounded border px-2 py-1 text-sm"
        />
        <button
          type="button"
          className="btn-secondary"
          disabled={extend.busy}
          onClick={() => void extend.run().catch(() => {})}
        >
          {copy.extend}
        </button>
        {note ? <span className="text-sm text-muted">{note}</span> : null}
      </form>
    </Card>
  );
}
