/**
 * Файлы материала: к какому варианту файл и короткое описание к нему.
 *
 * Схема не меняется: сами файлы — строки product_material_files (язык, путь,
 * имя), а привязка и описание — запись app_settings `material_meta:<товар>`,
 * по пути файла. Файл без варианта — «для всех вариантов»: его получает
 * покупатель любого варианта; файл с вариантом — только купивший этот вариант
 * (на своём языке). Вариант — по названию: у нового варианта до сохранения
 * ещё нет id, а при сохранении карточки id сохраняются по названию
 * (setProductVariants).
 *
 * Чистый модуль: его читает и форма в браузере.
 */
export type MaterialFileMeta = { variant: string | null; note: string | null };

export type MaterialMeta = { files: Record<string, MaterialFileMeta> };

export const MATERIAL_META_PREFIX = "material_meta:";
export const MATERIAL_NOTE_MAX = 120;
export const VARIANT_NAME_MAX = 80;

export function materialMetaKey(productId: string): string {
  return `${MATERIAL_META_PREFIX}${productId}`;
}

export const EMPTY_MATERIAL_META: MaterialMeta = { files: {} };

const clean = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim().slice(0, max);
  return s || null;
};

export function parseMaterialMeta(raw: string | null | undefined): MaterialMeta {
  if (!raw) return { files: {} };
  try {
    const parsed: unknown = JSON.parse(raw);
    const files =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as { files?: unknown }).files
        : null;
    if (!files || typeof files !== "object" || Array.isArray(files)) return { files: {} };
    const out: Record<string, MaterialFileMeta> = {};
    for (const [path, v] of Object.entries(files as Record<string, unknown>)) {
      if (!path || !v || typeof v !== "object") continue;
      const r = v as Record<string, unknown>;
      const variant = clean(r.variant, VARIANT_NAME_MAX);
      const note = clean(r.note, MATERIAL_NOTE_MAX);
      if (variant || note) out[path] = { variant, note };
    }
    return { files: out };
  } catch {
    return { files: {} };
  }
}

/** Только файлы, у которых что-то задано; пустая запись — `{"files":{}}`. */
export function serializeMaterialMeta(
  files: ReadonlyArray<{ filePath: string; variant?: string | null; note?: string | null }>,
): string {
  const out: Record<string, MaterialFileMeta> = {};
  for (const f of files) {
    const variant = clean(f.variant, VARIANT_NAME_MAX);
    const note = clean(f.note, MATERIAL_NOTE_MAX);
    if (variant || note) out[f.filePath] = { variant, note };
  }
  return JSON.stringify({ files: out });
}

/** Названия вариантов сравниваются без регистра и лишних пробелов. */
export function sameVariant(a: string | null | undefined, b: string | null | undefined): boolean {
  const n = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  return n(a) !== "" && n(a) === n(b);
}

export function fileMeta(
  meta: MaterialMeta | null | undefined,
  filePath: string | null | undefined,
): MaterialFileMeta | null {
  if (!meta || !filePath) return null;
  return meta.files[filePath] ?? null;
}

/**
 * Достаётся ли файл покупателю варианта `variant`. `undefined` — вариант не
 * важен (список файлов товара в целом: счётчики, «продаётся ли»); `null` —
 * товар куплен без варианта: только файлы «для всех».
 */
export function fileForVariant(
  meta: MaterialMeta | null | undefined,
  filePath: string | null | undefined,
  variant: string | null | undefined,
): boolean {
  if (variant === undefined) return true;
  const own = fileMeta(meta, filePath)?.variant ?? null;
  if (!own) return true;
  return sameVariant(own, variant);
}

/** Есть ли у товара файлы, привязанные к вариантам. */
export function hasVariantFiles(meta: MaterialMeta | null | undefined): boolean {
  return Object.values(meta?.files ?? {}).some((f) => Boolean(f.variant));
}

/**
 * Проверка формы перед сохранением цифрового товара: файл не привязан к
 * варианту, которого нет, и у каждого варианта есть что выдать (свой файл
 * или файл «для всех»). `needsFiles` — товар выдаётся файлами (цифровой, не курс).
 */
export function checkVariantFiles(
  materials: ReadonlyArray<{ variant?: string | null }>,
  variants: ReadonlyArray<{ name: string }>,
  needsFiles: boolean,
): { kind: "gone" | "empty"; name: string } | null {
  if (!needsFiles) return null;
  for (const m of materials) {
    const own = m.variant?.trim();
    if (own && !variants.some((v) => sameVariant(v.name, own))) return { kind: "gone", name: own };
  }
  if (!materials.some((m) => m.variant?.trim())) return null;
  const common = materials.some((m) => !m.variant?.trim());
  if (common) return null;
  for (const v of variants)
    if (!materials.some((m) => sameVariant(m.variant, v.name)))
      return { kind: "empty", name: v.name.trim() };
  return null;
}
