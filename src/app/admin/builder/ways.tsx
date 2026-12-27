import { MAX_WAYS, newWay, type Way } from "@/core/builder/build/pay";
import type { BotSpec, Lang } from "@/core/builder/spec";
import type { Screen } from "./shared";

const toSum = (v: string) => (v.trim() === "" ? 0 : Math.max(0, Number(v)));

/** Как клиент получит заказ: подпись кнопки, цена, с какой суммы бесплатно, нужен ли адрес. */
export function WaysField({
  s,
  spec,
  lang,
  value,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  lang: Lang;
  value: Way[];
  onChange: (next: Way[]) => void;
}) {
  const put = (i: number, part: Partial<Way>) =>
    onChange(value.map((w, n) => (n === i ? { ...w, ...part } : w)));
  return (
    <fieldset className="space-y-2">
      <legend className="label">{s.t("builder.set.delivery")}</legend>
      {value.map((w, i) => (
        <div key={i} className="space-y-2 rounded-md border border-line p-2">
          <input
            className="input"
            aria-label={s.t("builder.way.name", { n: i + 1 })}
            value={w.text[lang] ?? ""}
            onChange={(e) => put(i, { text: { ...w.text, [lang]: e.target.value } })}
          />
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs text-muted">
              {s.t("builder.way.price")}
              <input
                type="number"
                className="input mt-1"
                min={0}
                value={w.price}
                onChange={(e) => put(i, { price: toSum(e.target.value) })}
              />
            </label>
            <label className="block text-xs text-muted">
              {s.t("builder.way.freeFrom")}
              <input
                type="number"
                className="input mt-1"
                min={0}
                placeholder={s.t("builder.notSet")}
                value={w.freeFrom ?? ""}
                onChange={(e) => put(i, { freeFrom: toSum(e.target.value) })}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={w.ask === "address"}
                onChange={(e) => put(i, { ask: e.target.checked ? "address" : "none" })}
              />
              {s.t("builder.way.address")}
            </label>
            <button
              type="button"
              className="btn-ghost text-xs text-danger"
              onClick={() => onChange(value.filter((_, n) => n !== i))}
            >
              {s.t("builder.way.remove")}
            </button>
          </div>
        </div>
      ))}
      {value.length < MAX_WAYS ? (
        <button
          type="button"
          className="btn-secondary text-sm"
          onClick={() => onChange([...value, newWay(spec, value)])}
        >
          {s.t("builder.way.add")}
        </button>
      ) : null}
    </fieldset>
  );
}
