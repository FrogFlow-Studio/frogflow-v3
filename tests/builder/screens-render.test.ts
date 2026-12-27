import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MenuEditor } from "@/app/admin/builder/buttons";
import { DataTab } from "@/app/admin/builder/data";
import { AddStep, usualPlace } from "@/app/admin/builder/palette";
import { SchemeMap } from "@/app/admin/builder/map";
import { Phone } from "@/app/admin/builder/phone";
import { StepList, StepPanel } from "@/app/admin/builder/scheme";
import type { Screen } from "@/app/admin/builder/shared";
import { adminT } from "@/app/i18n/admin";
import { stepOrder } from "@/core/builder/build/edit";
import { TEMPLATE_IDS, templateSpec } from "@/core/builder/build/templates";
import { SUPPORTED_LOCALES } from "@/core/i18n/locale";

/**
 * Экраны конструктора рисуются для каждого готового бота и каждого его шага на всех языках
 * панели: без браузера ловим падение отрисовки и ключи словаря, которые не нашлись.
 */
describe("экраны «Своего бота» рисуются", () => {
  for (const locale of SUPPORTED_LOCALES)
    it(`все готовые боты, язык панели ${locale}`, () => {
      const s: Screen = {
        ai: "ok",
        hear: true,
        t: adminT(locale),
        locale,
        refresh: async () => {},
      };
      for (const id of TEMPLATE_IDS) {
        const spec = templateSpec(id, { locale, name: "Студия", utcOffset: "+05:00" });
        const lang = spec.bot.defaultLanguage;
        const noop = () => {};
        const html = [
          renderToString(
            createElement(StepList, {
              s,
              spec,
              selected: spec.start,
              onSelect: noop,
              onAdd: noop,
              blankSteps: [],
              wrong: new Map(),
            }),
          ),
          ...stepOrder(spec).map(({ id: step }) =>
            renderToString(
              createElement(StepPanel, {
                s,
                spec,
                id: step,
                lang,
                here: { from: "d1", shop: "1" },
                wrong: [],
                setLang: noop,
                onChange: noop,
                onSelect: noop,
                onAdd: noop,
              }),
            ),
          ),
          ...stepOrder(spec).map(({ id: step }) =>
            renderToString(
              createElement(AddStep, {
                s,
                spec,
                place: usualPlace(spec, step),
                utcOffset: "+05:00",
                here: { from: "d1", shop: "1" },
                onPlace: noop,
                onAdded: noop,
                onClose: noop,
              }),
            ),
          ),
          renderToString(createElement(Phone, { s, spec })),
          renderToString(
            createElement(MenuEditor, { s, spec, lang, setLang: noop, onChange: noop }),
          ),
          renderToString(
            createElement(SchemeMap, {
              s,
              spec,
              selected: spec.start,
              onSelect: noop,
              onChange: noop,
            }),
          ),
          renderToString(createElement(DataTab, { s, spec, onChange: noop, onClient: noop })),
        ].join("");
        // Ключ, которого нет в словаре, adminT отдаёт как есть: «builder.…» на экране.
        expect(html, `${id}/${locale}`).not.toMatch(/builder\.[a-z]/);
        expect(html).toContain(s.t("builder.steps"));
        expect(html).toContain(s.t("builder.map"));
      }
    });
});
