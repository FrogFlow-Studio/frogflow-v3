import { useCallback, useEffect, useState } from "react";
import type { AdminT } from "@/app/i18n/admin";
import type { Locale } from "@/core/i18n/locale";
import {
  AssistantWindow,
  useAssistantLanding,
  type NowCard,
  type Msg,
  type WindowApi,
  type WindowHome,
} from "@/app/assistant/window";
import {
  shopAssistantAskFn,
  shopAssistantChatFn,
  shopAssistantChatSaveFn,
  shopAssistantHomeFn,
  shopAssistantStateFn,
  shopAssistantUndoFn,
  shopAssistantYesFn,
} from "@/app/admin/shop-assistant.functions";
import type { ShopAssistantHome } from "@/app/admin/shop-assistant.server";
import { auditActionLabel } from "@/app/admin/audit-labels";
import { ru as aiWindowRu } from "@/app/i18n/admin/assistant-window";
import type { JournalItem } from "@/core/assistant/agent/undo.server";

/** Подпись строки журнала помощника на языке панели. */
export function journalLabel(t: AdminT, locale: Locale, name: string): string {
  // Заказы и переписка не пишутся в журнал команды — у них подпись в словаре помощника.
  const own = `aiWindow.act.${name}`;
  if (own in aiWindowRu) return t(own as Parameters<AdminT>[0]);
  const audit = auditActionLabel(locale, name);
  if (audit === name) return t("aiWindow.act.other");
  return audit.charAt(0).toUpperCase() + audit.slice(1);
}

const toRecent = (t: AdminT, locale: Locale, r: JournalItem) => ({
  id: r.id,
  label: journalLabel(t, locale, r.name),
  at: r.at,
  undoable: r.undoable,
  ...(r.ask ? { ask: r.ask } : {}),
});

const api: WindowApi = {
  state: () => shopAssistantStateFn(),
  ask: (data) => shopAssistantAskFn({ data }),
  yes: (data) => shopAssistantYesFn({ data }),
  undo: (data) => shopAssistantUndoFn({ data }),
  chat: {
    load: () => shopAssistantChatFn() as Promise<Msg[]>,
    save: (data) => shopAssistantChatSaveFn({ data }),
  },
};

type NowKey = keyof ShopAssistantHome["now"];
/** Порядок карточек «Сейчас в магазине»: деньги и покупатели первыми. */
const NOW_ORDER: NowKey[] = ["checks", "unread", "toShip", "tickets", "homework", "lowStock"];

/** Карточки сводки: только известные и ненулевые числа (null — не прочиталось). */
export function nowCards(t: AdminT, now: ShopAssistantHome["now"]): NowCard[] {
  return NOW_ORDER.flatMap((k) => {
    const n = now[k];
    if (!n) return [];
    return [
      {
        key: k,
        n,
        label: t(`aiWindow.now.${k}`),
        cta: t(`aiWindow.now.${k}.cta`),
        ask: t(`aiWindow.now.${k}.ask`),
      },
    ];
  });
}

const IDEAS_SELL = [1, 2, 3, 4, 5, 6] as const;
const IDEAS_TALK = [1, 2, 3] as const;

function toHome(t: AdminT, locale: Locale, h: ShopAssistantHome): WindowHome {
  return {
    question: t("aiWindow.question", { shop: h.shop }),
    now: nowCards(t, h.now),
    ideas: h.sells
      ? IDEAS_SELL.map((i) => t(`aiWindow.idea.sell.${i}`))
      : IDEAS_TALK.map((i) => t(`aiWindow.idea.talk.${i}`)),
    recent: h.recent.map((r) => toRecent(t, locale, r)),
  };
}

/** Страница помощника магазина: свой помощник у каждого магазина, расход — с его ИИ-баланса. */
export function ShopAssistantWindow(p: {
  t: AdminT;
  botId: string;
  locale: Locale;
  enabled: boolean;
}) {
  const [home, setHome] = useState<WindowHome | null>(null);
  const reload = useCallback(() => {
    shopAssistantHomeFn()
      .then((h) => setHome(toHome(p.t, p.locale, h)))
      .catch(() => undefined);
  }, [p.t, p.locale]);
  useEffect(() => {
    if (p.enabled) reload();
  }, [p.enabled, reload]);
  return (
    <AssistantWindow
      {...p}
      api={api}
      home={home}
      onChanged={reload}
      topupHref="/admin/ai-balance"
    />
  );
}

/** Первый заход на «Обзор» в этой вкладке ведёт на помощника, если у магазина есть ИИ-баланс. */
export function useShopAssistantLanding(botId: string, enabled: boolean) {
  useAssistantLanding(botId, enabled, api.state, "/admin/assistant");
}
