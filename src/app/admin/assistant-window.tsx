import type { AdminT } from "@/app/i18n/admin";
import type { Locale } from "@/core/i18n/locale";
import { AssistantWindow, type WindowApi } from "@/app/assistant/window";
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

/** ИИ-окно магазина: свой помощник у каждого магазина, расход — с его ИИ-баланса. */
export function ShopAssistantWindow(p: {
  t: AdminT;
  botId: string;
  locale: Locale;
  enabled: boolean;
}) {
  return <AssistantWindow {...p} api={api} topupHref="/admin/ai-balance" />;
}
