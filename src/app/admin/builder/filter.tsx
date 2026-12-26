import { useEffect, useState } from "react";
import { builderSourcesFn } from "@/app/admin/builder-clients.functions";
import type { AdminKey } from "@/app/i18n/admin";
import type { ClientFilter } from "@/core/builder/clients";
import type { Lang } from "@/core/builder/spec";
import type { Screen } from "./shared";

const DAYS = [1, 7, 30, 90] as const;

/** Отбор клиентов: один и тот же в списке и в рассылке. */
export function FilterFields({
  s,
  tags,
  languages,
  value,
  onChange,
}: {
  s: Screen;
  tags: Record<string, string>;
  languages: readonly Lang[];
  value: ClientFilter;
  onChange: (next: ClientFilter) => void;
}) {
  const [sources, setSources] = useState<string[]>([]);
  useEffect(() => {
    let on = true;
    // Без списка ссылок остальной отбор работает как обычно.
    builderSourcesFn()
      .then((r) => on && setSources(r.sources))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, []);
  const set = (change: Partial<ClientFilter>) => {
    const next = { ...value, ...change };
    onChange(
      Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as ClientFilter,
    );
  };
  const box = (label: string, now: string, put: (v: string) => void, list: [string, string][]) => (
    <label className="block min-w-0">
      <span className="label">{label}</span>
      <select className="input" value={now} onChange={(e) => put(e.target.value)}>
        <option value="">{s.t("builder.filter.any")}</option>
        {list.map(([k, title]) => (
          <option key={k} value={k}>
            {title}
          </option>
        ))}
      </select>
    </label>
  );
  const seen = value.seen ? `${value.seen.than}:${value.seen.days}` : "";
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {Object.keys(tags).length
        ? box(
            s.t("builder.filter.tag"),
            value.tag ?? "",
            (v) => set({ tag: v || undefined }),
            Object.entries(tags),
          )
        : null}
      {box(
        s.t("builder.filter.bought"),
        value.bought ?? "",
        (v) => set({ bought: (v || undefined) as ClientFilter["bought"] }),
        (["yes", "no"] as const).map((k) => [k, s.t(`builder.filter.bought.${k}`)]),
      )}
      {languages.length > 1
        ? box(
            s.t("builder.filter.lang"),
            value.lang ?? "",
            (v) => set({ lang: (v || undefined) as Lang | undefined }),
            languages.map((l) => [l, l]),
          )
        : null}
      {box(
        s.t("builder.filter.seen"),
        seen,
        (v) => {
          const [than, days] = v.split(":");
          set({
            seen: v ? { than: than as "less" | "more", days: Number(days) } : undefined,
          });
        },
        (["less", "more"] as const).flatMap((than) =>
          DAYS.map((d): [string, string] => [
            `${than}:${d}`,
            s.t(`builder.filter.seen.${than}` as AdminKey, { n: d }),
          ]),
        ),
      )}
      {sources.length
        ? box(
            s.t("builder.filter.source"),
            value.source === "" ? "\0self" : (value.source ?? ""),
            (v) => set({ source: v === "\0self" ? "" : v || undefined }),
            [
              ["\0self", s.t("builder.filter.self")],
              ...sources.map((x): [string, string] => [x, x]),
            ],
          )
        : null}
    </div>
  );
}
