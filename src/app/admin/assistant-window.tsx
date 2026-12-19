import type { AdminT } from "@/app/i18n/admin";
import type { Locale } from "@/core/i18n/locale";
import { AssistantWindow, useAssistantLanding, type WindowApi } from "@/app/assistant/window";
import {
  shopAssistantAskFn,
  shopAssistantStateFn,
  shopAssistantUndoFn,
  shopAssistantYesFn,
} from "@/app/admin/shop-assistant.functions";

const api: WindowApi = {
  state: () => shopAssistantStateFn(),
  ask: (data) => shopAssistantAskFn({ data }),
  yes: (data) => shopAssistantYesFn({ data }),
  undo: (data) => shopAssistantUndoFn({ data }),
};

/** Страница помощника магазина: свой помощник у каждого магазина, расход — с его ИИ-баланса. */
export function ShopAssistantWindow(p: {
  t: AdminT;
  botId: string;
  locale: Locale;
  enabled: boolean;
}) {
  return <AssistantWindow {...p} api={api} topupHref="/admin/ai-balance" />;
}

/** Первый заход на «Обзор» в этой вкладке ведёт на помощника, если у магазина есть ИИ-баланс. */
export function useShopAssistantLanding(botId: string, enabled: boolean) {
  useAssistantLanding(botId, enabled, api.state, "/admin/assistant");
}
