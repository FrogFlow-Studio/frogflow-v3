import { useEffect, useState } from "react";
import {
  builderLibraryFn,
  deleteBuilderClipFn,
  saveBuilderClipFn,
} from "@/app/admin/builder.functions";
import { Clip, MAX_CLIP, pasteClip, takeClip } from "@/core/builder/build/copy";
import type { Added } from "@/core/builder/build/palette";
import type { BotSpec } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { ErrorBox, useAction } from "@/app/ui";
import { stepTitle } from "./labels";
import type { Place } from "./palette";
import type { Screen } from "./shared";

/** Откуда копируем и куда вставляем: этот черновик и этот магазин. */
export interface Here {
  from: string;
  shop: string;
}

/** Скопированное лежит в браузере: его видно и в другом боте, и в другом магазине владельца. */
const KEY = "ff-builder-clip";
export function readClip(): Clip | null {
  try {
    const r = Clip.safeParse(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** Кнопки «копировать» под шагом. */
export function CopyStep({
  s,
  spec,
  id,
  here,
  onPaste,
}: {
  s: Screen;
  spec: BotSpec;
  id: string;
  here: Here;
  /** Открыть список, где выбирают место и вставляют. */
  onPaste: () => void;
}) {
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const copy = (branch: boolean) => {
    const clip = takeClip(spec, id, {
      ...here,
      branch,
      title: stepTitle(s.t, spec, id, s.locale),
    });
    if (!clip) return setNote({ ok: false, text: s.t("builder.copyBig", { n: MAX_CLIP }) });
    try {
      localStorage.setItem(KEY, JSON.stringify(clip));
    } catch {
      return setNote({ ok: false, text: s.t("builder.copyFailed") });
    }
    setNote({ ok: true, text: s.t("builder.copied", { n: Object.keys(clip.steps).length }) });
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-ghost text-xs" onClick={() => copy(false)}>
          {s.t("builder.copyStep")}
        </button>
        <button type="button" className="btn-ghost text-xs" onClick={() => copy(true)}>
          {s.t("builder.copyBranch")}
        </button>
      </div>
      {note && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className={note.ok ? "text-muted" : "text-danger"}>{note.text}</span>
          {note.ok && (
            <button type="button" className="btn-secondary text-xs" onClick={onPaste}>
              {s.t("builder.pasteWhere")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type Items = Awaited<ReturnType<typeof builderLibraryFn>>["items"];

/** Вставка: скопированное и своя библиотека. */
export function PasteList({
  s,
  spec,
  place,
  here,
  onAdded,
}: {
  s: Screen;
  spec: BotSpec;
  place: Place;
  here: Here;
  onAdded: (made: Added) => void;
}) {
  const [clip, setClip] = useState<Clip | null>(null);
  const [name, setName] = useState("");
  const [items, setItems] = useState<Items>([]);
  const [note, setNote] = useState<string | null>(null);
  const load = useAction(async () => setItems((await builderLibraryFn()).items));
  useEffect(() => {
    const was = readClip();
    setClip(was);
    setName(was?.title ?? "");
    void load.run().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const save = useAction(async () => {
    const r = await saveBuilderClipFn({ data: { title: name, clip: JSON.stringify(clip) } });
    setNote(s.t(`builder.library.${r.result}` as AdminKey));
    if (r.result === "ok") await load.run();
  });
  const drop = useAction(async (id: string) => {
    if (!window.confirm(s.t("builder.library.confirm"))) return;
    await deleteBuilderClipFn({ data: { id } });
    await load.run();
  });
  const paste = (c: Clip) => {
    const made = pasteClip(spec, c, place.after, place.slot, here);
    if (made) onAdded(made);
    else setNote(s.t("builder.cant"));
  };
  if (!clip && !items.length) return <ErrorBox error={load.error} />;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{s.t("builder.paste")}</h3>
      {clip && (
        <div className="space-y-2 rounded-md border border-line p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 text-sm">
              <span className="block truncate font-medium">{clip.title}</span>
              <span className="block text-xs text-muted">
                {s.t("builder.copiedNow", { n: Object.keys(clip.steps).length })}
              </span>
            </span>
            <button type="button" className="btn-primary text-sm" onClick={() => paste(clip)}>
              {s.t("builder.pasteHere")}
            </button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1">
              <span className="label">{s.t("builder.library.name")}</span>
              <input
                className="input"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn-secondary text-sm"
              disabled={!name.trim() || save.busy}
              onClick={() => void save.run().catch(() => {})}
            >
              {s.t("builder.library.save")}
            </button>
          </div>
        </div>
      )}
      {items.length > 0 && (
        <div>
          <div className="label">{s.t("builder.library")}</div>
          <ul className="divide-y divide-line rounded-md border border-line">
            {items.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{x.title}</span>
                  <span className="block text-xs text-muted">
                    {x.clip
                      ? s.t("builder.library.steps", { n: x.steps })
                      : s.t("builder.library.old")}
                  </span>
                </span>
                {x.clip && (
                  <button
                    type="button"
                    className="btn-secondary text-xs"
                    onClick={() => paste(JSON.parse(x.clip!) as Clip)}
                  >
                    {s.t("builder.pasteHere")}
                  </button>
                )}
                <button
                  type="button"
                  className="btn-ghost text-xs text-danger"
                  disabled={drop.busy}
                  onClick={() => void drop.run(x.id).catch(() => {})}
                >
                  {s.t("builder.library.drop")}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {note && <p className="text-sm text-muted">{note}</p>}
      <ErrorBox error={load.error ?? save.error ?? drop.error} />
    </section>
  );
}
