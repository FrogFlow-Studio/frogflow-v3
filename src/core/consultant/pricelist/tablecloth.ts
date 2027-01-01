import { findProducts, type ConsultantProduct, type ProductSearchQuery } from "./catalog";

/**
 * Скатерть и стол (BOVI 24.12). «Скатерти на большой стол, размер где-то
 * 3.50-3.60» — это длина стола, а в прайсе стоит размер скатерти. Поиск честно
 * находил 170х350, и бот предлагал оформить скатерть без свеса, хотя 170х400
 * были в наличии. Поэтому к выдаче по скатертям прикладывается правило и
 * варианты длиннее названного: чей это размер, решает модель по разговору.
 */
const CLOTH_RE = /скатерт|tablecloth/i;
/** Подложка под скатерть — не скатерть. */
const UNDER_RE = /под\s+скатерт|подложк/i;

/** Свес с двух сторон: от 15 до 55 см на край. */
const OVERHANG_MIN_CM = 30;
const OVERHANG_MAX_CM = 110;
const LONGER_LIMIT = 4;

const RULE =
  "Размер в прайсе — размер самой скатерти, не стола. Скатерть должна быть длиннее и шире стола: примерно на 20–30 см с каждой стороны. Если покупатель назвал размер стола — предлагайте скатерть длиннее (longer), а не равную столу. Непонятно, чей это размер, — одним вопросом уточните: это размер стола или скатерти? До этого «Оформляем?» не пишите.";

export function isTablecloth(p: ConsultantProduct): boolean {
  return CLOTH_RE.test(p.name) && !UNDER_RE.test(p.name);
}

/** Самая длинная сторона, названная в тексте, в см: «170x350», «350», «3.50-3.60», «3,5 м». */
function longestSideCm(text: string): number | null {
  const sides = [...text.matchAll(/\d+(?:[.,]\d+)?/g)]
    .map(([n]) => {
      const value = Number(n.replace(",", "."));
      return value < 10 ? Math.round(value * 100) : value;
    })
    .filter((n) => n >= 100 && n <= 700);
  return sides.length ? Math.max(...sides) : null;
}

export type TableclothFit = { rule: string; longer: ConsultantProduct[] };

/** Подсказка к поиску скатертей; спрашивают о другом — null. */
export function tableclothFit(
  q: ProductSearchQuery,
  catalog: ConsultantProduct[],
): TableclothFit | null {
  const asked = `${q.category ?? ""} ${q.query ?? ""}`;
  if (!CLOTH_RE.test(asked) || UNDER_RE.test(asked)) return null;
  const side = longestSideCm(`${q.size ?? ""} ${q.query ?? ""}`);
  if (side === null) return { rule: RULE, longer: [] };

  const cloths = catalog.filter((p) => {
    if (!p.stock || !isTablecloth(p)) return false;
    const extra = (longestSideCm(p.size) ?? 0) - side;
    return extra >= OVERHANG_MIN_CM && extra <= OVERHANG_MAX_CM;
  });
  const scope = { color: q.color, max_price_kzt: q.max_price_kzt, limit: cloths.length };
  // Сначала та же модель или марка; слова запроса ничего не дали — любые скатерти.
  const words = (q.query ?? "").replace(/[\d.,xх×*-]*\d[\d.,xх×*-]*/gi, " ").trim();
  const same = words ? findProducts({ ...scope, query: words }, cloths).all : [];
  const longer = same.length ? same : findProducts(scope, cloths).all;
  return {
    rule: RULE,
    longer: [...longer]
      .sort(
        (a, b) =>
          longestSideCm(a.size)! - longestSideCm(b.size)! ||
          a.price_kzt - b.price_kzt ||
          a.id.localeCompare(b.id),
      )
      .slice(0, LONGER_LIMIT),
  };
}
