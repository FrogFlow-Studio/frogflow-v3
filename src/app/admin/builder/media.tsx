import { useState } from "react";
import type { AdminKey } from "@/app/i18n/admin";
import { uploadFile } from "@/app/admin/upload-client";
import {
  addCard,
  albumOf,
  goodFileUrl,
  moveAlbum,
  moveCard,
  removeCard,
  setAlbum,
  setCaption,
  setCard,
  setMedia,
  setPlace,
} from "@/core/builder/build/media";
import { varsBefore } from "@/core/builder/build/vars";
import type { BotSpec, Lang, Media } from "@/core/builder/spec";
import { mediaKindOf, mediaKindsFor, previewUrl, uploadUrl } from "@/core/builder/spec/files";
import { isShownError } from "@/lib/shown-error";
import { VarText } from "./fields";
import type { Screen } from "./shared";

interface Edit {
  s: Screen;
  spec: BotSpec;
  id: string;
  lang: Lang;
  onChange: (next: BotSpec | null, problem?: string) => void;
}

const ICON: Record<Media["kind"], string> = {
  photo: "🖼",
  video: "🎬",
  document: "📄",
  voice: "🎤",
  video_note: "⏺",
  audio: "🎵",
  animation: "GIF",
};

/** Картинка или значок файла: по нему владелец узнаёт, что стоит в сообщении. */
export function Thumb({
  media,
  className,
}: {
  media: Pick<Media, "kind" | "url">;
  className: string;
}) {
  const src = media.kind === "photo" ? previewUrl(media.url) : null;
  return src ? (
    <img src={src} alt="" className={`${className} rounded-md object-cover`} />
  ) : (
    <span
      className={`${className} flex items-center justify-center rounded-md bg-surface-2 text-sm text-muted`}
    >
      {ICON[media.kind]}
    </span>
  );
}

/** Файл с телефона или ссылка: то, что вернётся, можно ставить в сообщение. */
export function FilePick({
  s,
  accept,
  photoOnly,
  onPick,
}: {
  s: Screen;
  accept: string;
  photoOnly?: boolean;
  onPick: (media: Media) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const failed = (status: number) => s.t("broadcasts.uploadFailed", { status });
      // WebP и крупное фото Telegram по ссылке не берёт как фото: такое идёт файлом.
      const photo = /\.(jpe?g|png)$/i.test(file.name) && file.size <= 5 * 1024 * 1024;
      if (photo) {
        const key = await uploadFile("chatPhoto", file, s.t, failed);
        onPick({ kind: "photo", url: uploadUrl("img", key), name: file.name.slice(0, 120) });
      } else if (photoOnly) setError(s.t("builder.media.hint"));
      else {
        const key = await uploadFile("builderFile", file, s.t, failed);
        const kind = mediaKindOf(file.name);
        onPick({
          kind: kind === "photo" ? "document" : kind,
          url: uploadUrl("file", key),
          name: file.name.slice(0, 120),
        });
      }
    } catch (e) {
      setError(isShownError(e) ? e.message : s.t("broadcasts.uploadFailed", { status: 0 }));
    } finally {
      setBusy(false);
    }
  };
  const link = (raw: string) => {
    const url = raw.trim();
    if (!url) return;
    if (!goodFileUrl(url)) return setError(s.t("builder.media.badLink"));
    setError(null);
    const guess = mediaKindOf(new URL(url).pathname);
    // Ссылка без расширения чаще всего на картинку.
    const known = /\.[a-z0-9]{2,5}$/i.test(new URL(url).pathname);
    onPick({ kind: photoOnly || !known ? "photo" : guess, url });
  };
  return (
    <div className="space-y-2">
      <label
        className={`btn-secondary inline-flex cursor-pointer text-sm focus-within:outline-2 ${busy ? "opacity-60" : ""}`}
      >
        <input
          type="file"
          className="sr-only"
          accept={accept}
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void upload(file);
          }}
        />
        {s.t(busy ? "builder.media.uploading" : "builder.media.upload")}
      </label>
      <input
        className="input"
        inputMode="url"
        aria-label={s.t("builder.media.link")}
        placeholder={s.t("builder.media.link")}
        onBlur={(e) => {
          link(e.target.value);
          if (goodFileUrl(e.target.value.trim())) e.target.value = "";
        }}
      />
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      <p className="text-xs text-muted">{s.t("builder.media.hint")}</p>
    </div>
  );
}

function Order({
  s,
  first,
  last,
  onMove,
  onRemove,
}: {
  s: Screen;
  first: boolean;
  last: boolean;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <span className="flex flex-wrap gap-1">
      <button
        type="button"
        className="btn-ghost text-xs"
        disabled={first}
        onClick={() => onMove(-1)}
      >
        ↑ {s.t("builder.media.left")}
      </button>
      <button type="button" className="btn-ghost text-xs" disabled={last} onClick={() => onMove(1)}>
        ↓ {s.t("builder.media.right")}
      </button>
      <button type="button" className="btn-ghost text-xs text-danger" onClick={onRemove}>
        {s.t("builder.media.remove")}
      </button>
    </span>
  );
}

const ANY =
  "image/jpeg,image/png,image/gif,image/webp,video/mp4,video/quicktime,audio/*,.ogg,.pdf,.zip,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv";

/** Файл сообщения или альбом до 10 фото и видео. */
export function MediaField({ s, spec, id, lang, onChange }: Edit) {
  const step = spec.steps[id];
  if (step?.type !== "message") return null;
  const items = albumOf(step);
  const media = step.media;
  const albumFits = items.length > 0 && items.length < 10;
  return (
    <fieldset className="space-y-2">
      <legend className="label">{s.t("builder.set.media")}</legend>
      {media ? (
        <div className="flex items-start gap-3 rounded-md border border-line p-2">
          <Thumb media={media} className="size-16 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="truncate text-xs text-muted">{media.name ?? media.url}</p>
            {mediaKindsFor(media.kind).length > 1 ? (
              <select
                className="input"
                aria-label={s.t("builder.media.as")}
                value={media.kind}
                onChange={(e) =>
                  onChange(setMedia(spec, id, { ...media, kind: e.target.value as Media["kind"] }))
                }
              >
                {mediaKindsFor(media.kind).map((k) => (
                  <option key={k} value={k}>
                    {s.t(`builder.media.kind.${k}` as AdminKey)}
                  </option>
                ))}
              </select>
            ) : null}
            {media.kind === "video_note" || media.kind === "voice" ? (
              <p className="text-xs text-muted">{s.t("builder.media.noteHint")}</p>
            ) : null}
            <button
              type="button"
              className="btn-ghost text-xs text-danger"
              onClick={() => onChange(setMedia(spec, id, null))}
            >
              {s.t("builder.media.remove")}
            </button>
          </div>
        </div>
      ) : null}
      {step.album?.map((m, i) => (
        <div key={i} className="flex items-start gap-3 rounded-md border border-line p-2">
          <Thumb media={m} className="size-16 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1">
            <input
              className="input"
              aria-label={s.t("builder.media.caption", { n: i + 1 })}
              placeholder={s.t("builder.media.caption", { n: i + 1 })}
              value={m.caption?.[lang] ?? ""}
              onChange={(e) => onChange(setCaption(spec, id, i, lang, e.target.value))}
            />
            <Order
              s={s}
              first={i === 0}
              last={i === step.album!.length - 1}
              onMove={(by) => onChange(moveAlbum(spec, id, i, i + by))}
              onRemove={() =>
                onChange(
                  setAlbum(
                    spec,
                    id,
                    step.album!.filter((_, n) => n !== i),
                  ),
                )
              }
            />
          </div>
        </div>
      ))}
      {!items.length && !media ? (
        <FilePick s={s} accept={ANY} onPick={(m) => onChange(setMedia(spec, id, m))} />
      ) : null}
      {albumFits ? (
        <details>
          <summary className="cursor-pointer text-xs text-muted">
            {s.t("builder.media.album")}
          </summary>
          <div className="mt-2">
            <FilePick
              s={s}
              accept="image/jpeg,image/png,video/mp4"
              onPick={(m) =>
                onChange(
                  m.kind === "photo" || m.kind === "video"
                    ? setAlbum(spec, id, [...items, { kind: m.kind, url: m.url }])
                    : null,
                  s.t("builder.media.album"),
                )
              }
            />
          </div>
        </details>
      ) : null}
    </fieldset>
  );
}

/** Карточки, которые клиент листает. */
export function CardsField({ s, spec, id, lang, onChange }: Edit) {
  const step = spec.steps[id];
  if (step?.type !== "cards" || !step.items) return null;
  const items = step.items;
  const vars = varsBefore(spec, id).filter((v) => v.kind !== "photo");
  return (
    <fieldset className="space-y-3">
      <legend className="label">{s.t("builder.set.items")}</legend>
      {items.map((c, i) => (
        <div key={c.value} className="space-y-2 rounded-md border border-line p-2">
          <VarText
            s={s}
            spec={spec}
            long
            rich
            label={s.t("builder.card", { n: i + 1 })}
            value={c.text[lang] ?? ""}
            vars={vars}
            onChange={(text) => onChange(setCard(spec, id, i, { lang, text }))}
          />
          {c.photo ? (
            <div className="flex items-center gap-2">
              <Thumb media={{ kind: "photo", url: c.photo }} className="size-14 shrink-0" />
              <button
                type="button"
                className="btn-ghost text-xs text-danger"
                onClick={() => onChange(setCard(spec, id, i, { photo: null }))}
              >
                {s.t("builder.media.remove")}
              </button>
            </div>
          ) : (
            <details>
              <summary className="cursor-pointer text-xs text-muted">
                {s.t("builder.media.kind.photo")}
              </summary>
              <div className="mt-2">
                <FilePick
                  s={s}
                  photoOnly
                  accept="image/jpeg,image/png"
                  onPick={(m) => onChange(setCard(spec, id, i, { photo: m.url }))}
                />
              </div>
            </details>
          )}
          {items.length > 1 ? (
            <Order
              s={s}
              first={i === 0}
              last={i === items.length - 1}
              onMove={(by) => onChange(moveCard(spec, id, i, i + by))}
              onRemove={() => onChange(removeCard(spec, id, i))}
            />
          ) : null}
        </div>
      ))}
      {items.length < 30 ? (
        <button
          type="button"
          className="btn-secondary text-sm"
          onClick={() => onChange(addCard(spec, id))}
        >
          {s.t("builder.addCard")}
        </button>
      ) : null}
    </fieldset>
  );
}

export function PlaceField({
  s,
  spec,
  id,
  value,
  onChange,
}: Omit<Edit, "lang"> & { value: { lat: number; lng: number } }) {
  const shown = `${value.lat}, ${value.lng}`;
  return (
    <label className="block">
      <span className="label">{s.t("builder.set.place")}</span>
      <input
        key={shown}
        className="input"
        defaultValue={shown}
        onBlur={(e) =>
          e.target.value.trim() === shown
            ? undefined
            : onChange(setPlace(spec, id, e.target.value), s.t("builder.placeHint"))
        }
      />
      <span className="mt-1 block text-xs text-muted">{s.t("builder.placeHint")}</span>
      <a
        className="mt-1 inline-block text-xs underline"
        href={`https://www.google.com/maps?q=${value.lat},${value.lng}`}
        target="_blank"
        rel="noreferrer"
      >
        {s.t("builder.placeOpen")}
      </a>
    </label>
  );
}
