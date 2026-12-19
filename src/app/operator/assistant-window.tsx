import { useEffect, useState } from "react";
import { ru } from "@/app/i18n/admin/assistant-window";
import {
  AssistantWindow,
  useAssistantLanding,
  type WindowApi,
  type WindowKey,
  type WindowT,
} from "@/app/assistant/window";
import {
  operatorAssistantAskFn,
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
};

const t: WindowT = (key, vars) =>
  (OWN[key] ?? ru[key]).replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k] ?? ""));

const api: WindowApi = {
  state: () => operatorAssistantStateFn(),
  ask: (data) => operatorAssistantAskFn({ data }),
  yes: (data) => operatorAssistantYesFn({ data }),
  undo: (data) => operatorAssistantUndoFn({ data }),
};

/** Страница помощника пульта: на неё попадает оператор при входе (галочка ниже). */
/** Первый заход на обзор пульта в этой вкладке ведёт на помощника (если галочка «при входе»). */
export function useOperatorAssistantLanding() {
  useAssistantLanding("operator", true, api.state, "/operator/assistant");
}

export function OperatorAssistantWindow() {
  return (
    <AssistantWindow t={t} botId="operator" locale="ru" enabled api={api} footer={<Limit />} />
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
  return (
    <>
      <form
        className="mt-1 flex items-center gap-1"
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
        <span>
          Сегодня ${s.spent.toFixed(2)} из ${s.limit}. Предел в день:
        </span>
        <input
          aria-label="Предел в день, $"
          className="input h-6 w-16 px-1 text-[11px]"
          inputMode="decimal"
          placeholder={String(s.limit)}
          value={edit}
          onChange={(e) => setEdit(e.target.value)}
        />
        <button type="submit" className="btn-ghost text-[11px]" disabled={!edit}>
          Сохранить
        </button>
      </form>
      <label className="mt-1 flex items-center gap-1">
        <input
          type="checkbox"
          checked={s.auto}
          onChange={(e) =>
            void setOperatorAssistantAutoOpenFn({ data: { on: e.target.checked } }).then(load)
          }
        />
        При входе в пульт сразу открывать помощника
      </label>
    </>
  );
}
