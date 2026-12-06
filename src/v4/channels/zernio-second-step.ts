import { DEFAULT_SECOND_DM, type AutomationButton } from "@/core/instagram/comment-rules";
import type { CardButton } from "./card";
import { legacyPayload } from "./shop-hook";

/**
 * Вторая ступень правила Zernio для магазина v4 (решение Якова 06.12:
 * comment-to-DM шлёт автоматизация Zernio). Первое сообщение отправил Zernio,
 * на «+» покупателя v4 отвечает текстом и кнопками из меты правила — тем, что
 * продавец настроил в разделе Instagram. Правило без двух ступеней — null.
 */
export function secondStepOf(
  meta:
    | { twoStepDm?: boolean; secondDmMessage?: string; secondDmButtons?: AutomationButton[] }
    | undefined,
): { text: string; buttons: CardButton[] } | null {
  if (!meta?.twoStepDm) return null;
  const buttons: CardButton[] = [];
  for (const b of meta.secondDmButtons ?? []) {
    const label = b.title?.trim();
    if (!label) continue;
    if (b.type === "url" && b.url && /^https:\/\//i.test(b.url))
      buttons.push({ label, data: "", url: b.url });
    else if (b.type === "postback" && b.payload?.trim())
      buttons.push({ label, data: legacyPayload(b.payload) });
  }
  return {
    text: meta.secondDmMessage?.trim() || DEFAULT_SECOND_DM,
    buttons: buttons.slice(0, 3),
  };
}
