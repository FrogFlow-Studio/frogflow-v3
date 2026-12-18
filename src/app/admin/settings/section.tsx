import { createContext, useContext, type ReactNode } from "react";
import { HelpTip } from "@/app/admin/help-panel";
import { settingsEntry, settingsHelp } from "./registry";

/** Какие разделы страницы настроек показаны (тема и поиск) и какие менялись недавно. */
export type SettingsFilter = {
  shown: ReadonlySet<string>;
  recent: ReadonlySet<string>;
  available?: ReadonlySet<string>;
  /** Клетка ряда: 2 — карточка на всю ширину темы. */
  span?: ReadonlyMap<string, 1 | 2>;
  /** Порядок в сетке: темы целыми блоками, недавние — впереди своей темы. */
  order?: ReadonlyMap<string, number>;
};
const Ctx = createContext<SettingsFilter | null>(null);
export const SettingsFilterProvider = Ctx.Provider;

/**
 * Короткие поля одной природы: две равные колонки. Полная ширина, «только
 * слева» и пара в одном потоке не смешиваются — длинный текст и кнопки
 * сохранения стоят отдельным блоком под сеткой.
 */
export const fieldGrid = "grid gap-3 sm:grid-cols-2";

/**
 * Обёртка карточки настроек: якорь `#id`, ряд своей темы (большая карточка
 * и одинокая короткая — на всю ширину, короткие — парами одной высоты),
 * скрытие по теме и поиску (карточка остаётся в странице — введённое в
 * форму не пропадает). Разделу без записи в реестре здесь не место:
 * `registry.test.ts` ловит его раньше. В углу — «?»: статья «Помощи» про
 * тему раздела, открытая на нём (`settingsHelp`).
 */
export function SettingsSection({ id, children }: { id: string; children: ReactNode }) {
  const f = useContext(Ctx);
  if (f?.available && !f.available.has(id)) return null;
  const entry = settingsEntry(id);
  const shown = !f || f.shown.has(id);
  const span = f?.span?.get(id) ?? 1;
  const place = f?.order?.get(id);
  return (
    <div
      id={id}
      data-settings-section={id}
      hidden={!shown}
      className={`relative flex h-full min-w-0 scroll-mt-4 flex-col [&>.card]:h-full ${span === 2 ? "lg:col-span-2" : ""}`}
      style={place != null ? { order: place } : undefined}
    >
      {children}
      {entry && !entry.to && (
        <span className="absolute -top-2 -right-2 rounded-full bg-surface">
          <HelpTip {...settingsHelp(entry)} />
        </span>
      )}
    </div>
  );
}
