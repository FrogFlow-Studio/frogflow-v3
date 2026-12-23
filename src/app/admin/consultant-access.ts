import { UserError } from "@/core/i18n/user-error";
import { isConsultantVertical, type VerticalKey } from "@/core/verticals/registry";

/** ИИ-консультант — отдельный продукт: магазин его не включает и не пробует, даже через ИИ-помощника. */
export function requireConsultant(vertical: VerticalKey): void {
  if (!isConsultantVertical(vertical))
    throw new UserError(
      "err.admin.consultantSeparate",
      "ИИ-консультант — отдельный продукт, в магазин он не входит. Напишите в поддержку, если он вам нужен.",
    );
}
