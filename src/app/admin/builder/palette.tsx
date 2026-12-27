import { useState } from "react";
import {
  addStep,
  hasRoomForButton,
  NEW_BUTTON,
  PALETTE,
  type PaletteGroup,
  type StepKind,
} from "@/core/builder/build/palette";
import { stepLinks, stepOrder } from "@/core/builder/build/edit";
import type { BotSpec } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { Card } from "@/app/ui";
import { slotLabel, stepKind, stepTitle } from "./labels";
import { PasteList, type Here } from "./clips";
import type { Screen } from "./shared";

/** Куда встанет следующий шаг. */
export interface Place {
  after: string;
  slot: string;
}

/** Выходы шага, на которые можно поставить новый. */
export function placesOf(spec: BotSpec, id: string): string[] {
  const step = spec.steps[id];
  if (!step) return [];
  return [...(hasRoomForButton(step) ? [NEW_BUTTON] : []), ...stepLinks(step).map((l) => l.slot)];
}

/** Обычное место: у меню новая кнопка, у остальных «дальше». */
export function usualPlace(spec: BotSpec, id: string): Place | null {
  const slots = placesOf(spec, id);
  const step = spec.steps[id];
  const menu = step?.type === "message" && (step.buttons?.length || !step.next);
  const slot =
    menu && slots.includes(NEW_BUTTON) ? NEW_BUTTON : slots.find((x) => x !== NEW_BUTTON);
  return slot ? { after: id, slot } : null;
}

/** С этого собирают почти любого бота: остальное открывается кнопкой. */
const USUAL: readonly StepKind[] = ["message", "choice", "form", "booking", "shop", "transfer"];
/** Открыл все шаги один раз — до перезагрузки страницы они открыты. */
let openedAll = false;

/** Виды шагов: сначала самые нужные, по кнопке все группы. Нажатие сразу ставит шаг: он приходит рабочим, остаётся заполнить. */
export function AddStep({
  s,
  spec,
  place,
  utcOffset,
  here,
  onPlace,
  onAdded,
  onClose,
}: {
  s: Screen;
  spec: BotSpec;
  place: Place | null;
  utcOffset: string;
  here: Here;
  onPlace: (p: Place) => void;
  onAdded: (spec: BotSpec, id: string, next: Place) => void;
  onClose: () => void;
}) {
  const [all, setAll] = useState(openedAll);
  const kinds = (list: readonly StepKind[]) => (
    <div className="grid gap-1.5 sm:grid-cols-2">
      {list.map((kind) => {
        const made = place && addStep(spec, place.after, place.slot, kind, { utcOffset });
        return (
          <button
            key={kind}
            type="button"
            disabled={!made}
            className="rounded-md border border-line px-3 py-2 text-left hover:border-accent disabled:opacity-50"
            onClick={() =>
              made
                ? onAdded(made.spec, made.id, { after: made.last, slot: made.lastSlot })
                : undefined
            }
          >
            <span className="block text-sm font-medium">
              {s.t(`builder.kind.${kind}` as AdminKey)}
            </span>
            <span className="block text-xs text-muted">
              {s.t(`builder.about.${kind}` as AdminKey)}
            </span>
          </button>
        );
      })}
    </div>
  );
  const step = place ? spec.steps[place.after] : undefined;
  const slots = place ? placesOf(spec, place.after) : [];
  return (
    <Card
      title={s.t("builder.addStep")}
      actions={
        <button type="button" className="btn-ghost text-xs" onClick={onClose}>
          {s.t("builder.close")}
        </button>
      }
    >
      {place && step ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">{s.t("builder.addAfter")}</span>
              <select
                className="input"
                value={place.after}
                onChange={(e) => {
                  const next = usualPlace(spec, e.target.value);
                  if (next) onPlace(next);
                }}
              >
                {stepOrder(spec)
                  .filter(({ id }) => placesOf(spec, id).length)
                  .map(({ id }) => (
                    <option key={id} value={id}>
                      {stepKind(s.t, spec.steps[id]!)}: {stepTitle(s.t, spec, id, s.locale)}
                    </option>
                  ))}
              </select>
            </label>
            {slots.length > 1 ? (
              <label className="block">
                <span className="label">{s.t("builder.addWhere")}</span>
                <select
                  className="input"
                  value={place.slot}
                  onChange={(e) => onPlace({ after: place.after, slot: e.target.value })}
                >
                  {slots.map((x) => (
                    <option key={x} value={x}>
                      {slotLabel(s.t, spec, step, x, s.locale)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          <PasteList
            s={s}
            spec={spec}
            place={place}
            here={here}
            onAdded={(made) =>
              onAdded(made.spec, made.id, { after: made.last, slot: made.lastSlot })
            }
          />
          {all ? (
            (Object.keys(PALETTE) as PaletteGroup[]).map((g) => (
              <section key={g}>
                <h3 className="mb-1.5 text-sm font-semibold">
                  {s.t(`builder.group.${g}` as AdminKey)}
                </h3>
                {kinds(PALETTE[g])}
              </section>
            ))
          ) : (
            <>
              {kinds(USUAL)}
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  openedAll = true;
                  setAll(true);
                }}
              >
                {s.t("builder.allSteps")}
              </button>
            </>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted">{s.t("builder.addNowhere")}</p>
      )}
    </Card>
  );
}
