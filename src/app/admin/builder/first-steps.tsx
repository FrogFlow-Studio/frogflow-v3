import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { AdminKey } from "@/app/i18n/admin";
import { firstSteps, type FirstStep } from "@/core/builder/build/first-steps";
import type { BotSpec } from "@/core/builder/spec";
import type { Screen } from "./shared";

interface Memo {
  tried?: boolean;
  hidden?: boolean;
  /** Бота собирают по вопросам (guide.tsx); at — на каком остановились. */
  guide?: boolean;
  at?: number;
}
const box = (shop: string) => `builder-first:${shop}`;

const load = (shop: string): Memo => {
  try {
    return (JSON.parse(localStorage.getItem(box(shop)) ?? "{}") as Memo | null) ?? {};
  } catch {
    // Хранилище закрыто или испорчено: подсказка просто показывается заново.
    return {};
  }
};
const store = (shop: string, memo: Memo) => {
  try {
    localStorage.setItem(box(shop), JSON.stringify(memo));
  } catch {
    // Без хранилища отметка живёт до перезагрузки.
  }
};

/** Запомнить на следующий раз, не меняя того, что сейчас на экране. */
export const rememberFirst = (shop: string, part: Memo) => store(shop, { ...load(shop), ...part });

/** Что владелец уже попробовал и убрал ли он подсказку: помнит только этот браузер. */
export function useFirstSteps(shop: string) {
  // На сервере подсказки нет: иначе она мелькнёт у того, кто её убрал.
  const [memo, setMemo] = useState<Memo | null>(null);
  useEffect(() => {
    setMemo(load(shop));
  }, [shop]);
  const put = (part: Memo) =>
    setMemo((now) => {
      const next = { ...now, ...part };
      store(shop, next);
      return next;
    });
  return { memo, put };
}

export function FirstSteps({
  s,
  spec,
  tried,
  telegram,
  onGo,
  onHide,
}: {
  s: Screen;
  spec: BotSpec;
  tried: boolean;
  telegram: boolean;
  onGo: (step: FirstStep) => void;
  onHide: () => void;
}) {
  const steps = firstSteps(spec, { tried, telegram, live: false });
  const next = steps.find((x) => !x.done)!.key;
  return (
    <section className="card px-4 py-3" aria-label={s.t("builder.first.title")}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-semibold">{s.t("builder.first.title")}</h3>
        <button type="button" className="btn-ghost text-xs" onClick={onHide}>
          {s.t("builder.first.hide")}
        </button>
      </div>
      <ol className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-5">
        {steps.map(({ key, done }, i) => (
          <li
            key={key}
            aria-current={key === next ? "step" : undefined}
            className={done ? "text-muted" : key === next ? "font-medium" : ""}
          >
            <span aria-hidden className={done ? "text-ok" : ""}>
              {done ? "✓" : `${i + 1}.`}
            </span>{" "}
            {s.t(`builder.first.${key}` as AdminKey)}
            {done && <span className="sr-only"> {s.t("builder.first.done")}</span>}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-muted">{s.t(`builder.first.${next}Hint` as AdminKey)}</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {next === "telegram" ? (
          <Link to="/admin/settings" className="btn-primary">
            {s.t("builder.first.telegramGo")}
          </Link>
        ) : (
          <button type="button" className="btn-primary" onClick={() => onGo(next)}>
            {s.t(`builder.first.${next}Go` as AdminKey)}
          </button>
        )}
        <Link to="/admin/help" search={{ a: "builder" }} className="text-sm underline">
          {s.t("builder.first.help")}
        </Link>
      </div>
    </section>
  );
}
