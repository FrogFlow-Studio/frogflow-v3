import { useEffect, useState } from "react";
import { ru } from "@/app/i18n/admin/assistant-window";
import {
  AssistantWindow,
  useAssistantLanding,
  type Msg,
  type WindowApi,
  type WindowHome,
  type WindowKey,
  type WindowT,
} from "@/app/assistant/window";
import {
  operatorAssistantAskFn,
  operatorAssistantChatFn,
  operatorAssistantChatSaveFn,
  operatorAssistantStateFn,
  operatorAssistantUndoFn,
  operatorAssistantYesFn,
  setOperatorAssistantAutoOpenFn,
  setOperatorAssistantLimitFn,
} from "@/app/operator/operator-assistant.functions";

/** Пульт только по-русски: те же строки окна, свои — про оператора и ключ платформы. */
const OWN: Partial<Record<WindowKey, string>> = {
  "aiWindow.title": "ИИ-помощник оператора",
  "aiWindow.hello":
    "Здравствуйте! Я умею всё, что можно сделать в пульте: клиенты, тарифы, счета, оплаты, ИИ-балансы, лиды, модули, поддержка. Напишите, что сделать.",
  "aiWindow.placeholder": "Например: у кого кончается подписка на этой неделе",
  "aiWindow.short": "Дневной предел помощника исчерпан — поднимите его ниже или продолжите завтра.",
  "aiWindow.cost": "Платит ключ платформы.",
  "aiWindow.rights":
    "Удаление, рассылку многим, деньги и реквизиты помощник сначала покажет и спросит «Да». Что можно вернуть, он отмечает кнопкой «Отменить» — она работает 7 дней.",
};

/** Стартовый экран пульта: без сводки магазина, с подсказками оператора. */
const HOME: WindowHome = {
  question: "Что проверить на платформе?",
  now: null,
  ideas: [
    "У кого кончается подписка на этой неделе?",
    "Покажи расход ИИ по магазинам за неделю",
    "Проверь магазин ",
    "Какие боты молчат больше часа?",
    "Кто из клиентов ждёт ответа поддержки?",
    "Покажи оплаты тарифов за этот месяц",
  ],
  recent: [],
};

const t: WindowT = (key, vars) =>
  (OWN[key] ?? ru[key]).replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k] ?? ""));

const api: WindowApi = {
  state: () => operatorAssistantStateFn(),
  ask: (data) => operatorAssistantAskFn({ data }),
  yes: (data) => operatorAssistantYesFn({ data }),
  undo: (data) => operatorAssistantUndoFn({ data }),
  chat: {
    load: () => operatorAssistantChatFn() as Promise<Msg[]>,
    save: (data) => operatorAssistantChatSaveFn({ data }),
  },
};

/** Страница помощника пульта: на неё попадает оператор при входе (галочка ниже). */
/** Первый заход на обзор пульта в этой вкладке ведёт на помощника (если галочка «при входе»). */
export function useOperatorAssistantLanding() {
  useAssistantLanding("operator", true, api.state, "/operator/assistant");
}

export function OperatorAssistantWindow() {
  return (
    <AssistantWindow
      t={t}
      botId="operator"
      locale="ru"
      enabled
      api={api}
      home={HOME}
      footer={<Limit />}
    />
  );
}

function Limit() {
  const [s, setS] = useState<{ spent: number; limit: number; auto: boolean } | null>(null);
  const [edit, setEdit] = useState("");
  const load = () =>
    operatorAssistantStateFn()
      .then((x) => setS({ spent: x.spentUsd, limit: x.limitUsd, auto: x.autoOpenSetting }))
      .catch(() => undefined);
  useEffect(() => {
    void load();
  }, []);
  if (!s) return null;
  const share = s.limit > 0 ? Math.min(100, Math.round((s.spent / s.limit) * 100)) : 0;
  return (
    <section
      aria-labelledby="op-ai-limit"
      className="flex flex-col gap-3 rounded-lg bg-surface-2 p-5 text-sm"
    >
      <h2 id="op-ai-limit" className="text-base font-semibold">
        Помощник сегодня: ${s.spent.toFixed(2)} из ${s.limit}
      </h2>
      <div
        role="meter"
        aria-label="Расход помощника за день"
        aria-valuemin={0}
        aria-valuemax={s.limit}
        aria-valuenow={s.spent}
        className="h-2 overflow-hidden rounded-full bg-line"
      >
        <div className="h-full bg-accent" style={{ width: `${share}%` }} />
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const usd = Number(edit.replace(",", "."));
          if (!(usd > 0)) return;
          void setOperatorAssistantLimitFn({ data: { usd } }).then(() => {
            setEdit("");
            return load();
          });
        }}
      >
        <label htmlFor="op-ai-limit-usd">Предел в день, $</label>
        <input
          id="op-ai-limit-usd"
          className="input w-24"
          inputMode="decimal"
          placeholder={String(s.limit)}
          value={edit}
          onChange={(e) => setEdit(e.target.value)}
        />
        <button type="submit" className="btn-secondary" disabled={!edit}>
          Сохранить
        </button>
      </form>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          className="size-5"
          checked={s.auto}
          onChange={(e) =>
            void setOperatorAssistantAutoOpenFn({ data: { on: e.target.checked } }).then(load)
          }
        />
        При входе в пульт сразу открывать помощника
      </label>
    </section>
  );
}
