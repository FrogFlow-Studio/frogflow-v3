import { createContext, useContext, type ReactNode } from "react";
import { HelpTip } from "@/app/admin/help-panel";
import { settingsEntry, settingsHelp } from "./registry";

/** Какие разделы страницы настроек показаны (тема и поиск) и какие менялись недавно. */
export type SettingsFilter = {
  shown: ReadonlySet<string>;
  recent: ReadonlySet<string>;
  available?: ReadonlySet<string>;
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
 * Обёртка карточки настроек: якорь `#id`, одна клетка сетки темы (карточка
 * не растягивается на весь ряд — иначе следующий раздел остаётся только
 * слева), скрытие по теме и поиску (карточка остаётся в странице —
 * введённое в форму не пропадает), недавно изменённые — вперёд. Разделу без
 * записи в реестре здесь не место: `registry.test.ts` ловит его раньше.
 * В углу — «?»: статья «Помощи» про тему раздела, открытая на нём
 * (`settingsHelp`).
 */
export function SettingsSection({ id, children }: { id: string; children: ReactNode }) {
  const f = useContext(Ctx);
  if (f?.available && !f.available.has(id)) return null;
  const entry = settingsEntry(id);
  const shown = !f || f.shown.has(id);
  const recent = Boolean(f?.recent.has(id));
  return (
    <div
      id={id}
      data-settings-section={id}
      hidden={!shown}
      className="relative min-w-0 scroll-mt-4"
      style={recent ? { order: -1 } : undefined}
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
