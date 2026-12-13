import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { v4CourierFn, v4OrderPhotoFn, v4TrackFn } from "@/app/admin/v4-today.functions";
import { uploadFile } from "@/app/admin/upload-client";
import { adminT } from "@/app/i18n/admin";
import { ErrorBox, useAction } from "@/app/ui";
import { COURIER_PROVIDERS, courierName, type CourierProvider } from "@/v4/core/tracking";
import { panelT } from "@/v4/screens/panel-texts";
import type { SellerLang } from "@/v4/screens/screens";

/** Трек-номер посылки: покупатель получает его сообщением в своём канале («Сегодня» и «Заказы» v4). */
export function V4TrackForm({ orderId, lang }: { orderId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const router = useRouter();
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4TrackFn({ data: { orderId, text } });
    if (r.ok) {
      setNote(t(r.value === "already" ? "trackAlready" : "trackSent"));
      setText("");
    } else setNote(r.code === "bad_status" ? t("trackBad") : r.code);
    await router.invalidate();
  });
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <input
        className="input max-w-xs"
        aria-label={t("trackLabel")}
        placeholder={t("trackLabel")}
        value={text}
        maxLength={300}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="btn-secondary" disabled={act.busy || !text.trim()}>
        {t("trackSend")}
      </button>
      {note ? (
        <span className="text-muted" role="status">
          {note}
        </span>
      ) : null}
    </form>
  );
}

/**
 * Передать заказ курьеру (модуль courier, 130): продавец вызвал курьера в
 * приложении службы и вносит службу, ссылку и телефон. Покупатель получает
 * сообщение в своём канале, «где мой заказ» показывает курьера.
 */
export function V4CourierForm({ orderId, lang }: { orderId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const router = useRouter();
  const [provider, setProvider] = useState<CourierProvider>("yandex");
  const [url, setUrl] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4CourierFn({
      data: {
        orderId,
        provider,
        ...(url.trim() ? { url } : {}),
        ...(phone.trim() ? { phone } : {}),
      },
    });
    if (r.ok) {
      setNote(t(r.value === "already" ? "courierAlready" : "courierSent"));
      setUrl("");
      setPhone("");
    } else setNote(r.code === "bad_status" ? t("courierBad") : r.code);
    await router.invalidate();
  });
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      aria-label={t("courierSend")}
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <select
        className="input max-w-[12rem]"
        aria-label={t("courierService")}
        value={provider}
        onChange={(e) => setProvider(e.target.value as CourierProvider)}
      >
        {COURIER_PROVIDERS.map((p) => (
          <option key={p} value={p}>
            {courierName(lang, p)}
          </option>
        ))}
      </select>
      <input
        className="input max-w-xs"
        aria-label={t("courierUrl")}
        placeholder={t("courierUrl")}
        value={url}
        maxLength={500}
        onChange={(e) => setUrl(e.target.value)}
      />
      <input
        className="input max-w-[12rem]"
        aria-label={t("courierPhone")}
        placeholder={t("courierPhone")}
        value={phone}
        maxLength={40}
        onChange={(e) => setPhone(e.target.value)}
      />
      <button type="submit" className="btn-secondary" disabled={act.busy}>
        {t("courierSend")}
      </button>
      {note ? (
        <span className="text-muted" role="status">
          {note}
        </span>
      ) : null}
    </form>
  );
}

/**
 * Фото упаковки (138): продавец снимает собранный заказ, покупатель получает
 * фото в своём канале. Файл уходит в хранилище по подписанной ссылке, как фото товара.
 */
export function V4PackPhotoForm({ orderId, lang }: { orderId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async (file: File) => {
    const at = adminT(lang);
    const key = await uploadFile("image", file, at, (status) =>
      at("product.uploadFailed", { status }),
    );
    const r = await v4OrderPhotoFn({ data: { orderId, key } });
    setNote(r.ok ? t(r.value === "already" ? "packAlready" : "packSent") : r.code);
  });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="btn-secondary cursor-pointer">
        {t("packPhoto")}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          disabled={act.busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void act.run(file).catch(() => {});
          }}
        />
      </label>
      {note ? (
        <span className="text-muted" role="status">
          {note}
        </span>
      ) : null}
      <ErrorBox error={act.error} />
    </div>
  );
}
