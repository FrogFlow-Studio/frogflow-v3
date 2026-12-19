/**
 * Каталог серверных функций для ИИ-помощника (core/assistant/agent).
 *
 * Помощник умеет всё, что умеет панель: каждое `export const XFn =
 * createServerFn(...)` из src/app/admin и src/app/operator попадает в каталог с
 * описанием (JSDoc над функцией) и входом (текст zod-схемы из `.validator`).
 * Вызов идёт через саму серверную функцию — с её гвардом, ролью и журналом.
 *
 * Запуск: `node scripts/assistant-catalog.ts` — перезаписывает
 * src/app/assistant/catalog.gen.ts. Тест catalog.test.ts падает, если
 * файл отстал от кода.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Scope = "admin" | "operator";
export type CatalogEntry = {
  name: string;
  file: string;
  method: "GET" | "POST";
  doc: string;
  input: string;
};

const MAX_INPUT = 1500;
const MAX_DOC = 600;

/** Аргумент вызова, начинающегося на `open` (индекс «(»): с учётом скобок, строк и комментариев. */
function balanced(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === "`") {
      const q = c;
      for (i++; i < src.length && src[i] !== q; i++) if (src[i] === "\\") i++;
      continue;
    }
    if (c === "/" && src[i + 1] === "/") {
      i = src.indexOf("\n", i);
      if (i < 0) break;
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      i = src.indexOf("*/", i) + 1;
      continue;
    }
    if (c === "(" || c === "{" || c === "[") depth++;
    if (c === ")" || c === "}" || c === "]") {
      depth--;
      if (depth === 0) return src.slice(open + 1, i);
    }
  }
  return "";
}

function cleanDoc(raw: string): string {
  return raw
    .replace(/^\/\*\*|\*\/$/g, "")
    .split("\n")
    .map((l) => l.replace(/^\s*\* ?/, "").trim())
    .filter(Boolean)
    .join(" ")
    .slice(0, MAX_DOC);
}

function cleanInput(raw: string): string {
  const s = raw
    .replace(/^\s*\(?\s*\w+\s*(:\s*unknown)?\s*\)?\s*=>\s*/, "")
    .replace(/\.parse\(\s*\w+\s*\)\s*,?\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > MAX_INPUT ? `${s.slice(0, MAX_INPUT)}…` : s;
}

const DECL = /export const (\w+)\s*=\s*createServerFn\(\s*(\{[^}]*\})?\s*\)/g;

/** Схемы файла вида `const name = z...;` — чтобы вход «z.object({ a: name })» был понятен. */
function localSchemas(src: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of src.matchAll(/^(?:export )?const (\w+)(?:: [^=]+)? = (z[.\s][\s\S]*?);\n/gm))
    out.set(m[1]!, m[2]!.replace(/\s+/g, " ").trim());
  return out;
}

function withSchemas(input: string, schemas: Map<string, string>): string {
  if (!input) return input;
  const used = [...schemas.keys()].filter((k) => new RegExp(`\\b${k}\\b`).test(input));
  if (!used.length) return input;
  const defs = used.map((k) => `${k} = ${schemas.get(k)}`).join("; ");
  const s = `${input}; где ${defs}`;
  return s.length > MAX_INPUT ? `${s.slice(0, MAX_INPUT)}…` : s;
}

/** Функции одного файла (src — текст, file — путь без src/app/ и .ts). */
export function entriesOf(src: string, file: string): CatalogEntry[] {
  const out: CatalogEntry[] = [];
  const decls = [...src.matchAll(DECL)];
  const schemas = localSchemas(src);
  decls.forEach((m, k) => {
    const start = m.index!;
    const end = decls[k + 1]?.index ?? src.length;
    const body = src.slice(start, end);
    const before = src.slice(0, start).trimEnd();
    // Только JSDoc вплотную над функцией: от последнего «/**» до конца — один комментарий.
    const jsdoc = before.endsWith("*/") ? before.slice(before.lastIndexOf("/**")) : "";
    const doc = jsdoc.indexOf("*/") === jsdoc.length - 2 ? jsdoc : "";
    const v = /\.(validator|inputValidator)\(/.exec(body);
    out.push({
      name: m[1]!,
      file,
      method: /method:\s*"POST"/.test(m[2] ?? "") ? "POST" : "GET",
      doc: doc ? cleanDoc(doc) : "",
      input: v ? withSchemas(cleanInput(balanced(body, v.index + v[0].length - 1)), schemas) : "",
    });
  });
  return out;
}

export function scan(root: string, scope: Scope): CatalogEntry[] {
  const dir = join(root, "src/app", scope);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".functions.ts"))
    .sort()
    .flatMap((f) =>
      entriesOf(readFileSync(join(dir, f), "utf8"), `${scope}/${f.replace(/\.ts$/, "")}`),
    );
}

export function render(root: string): string {
  const admin = scan(root, "admin");
  const operator = scan(root, "operator");
  const files = [...new Set([...admin, ...operator].map((e) => e.file))].sort();
  const loaders = files
    .map((f) => `  ${JSON.stringify(f)}: () => import("@/app/${f}"),`)
    .join("\n");
  return `// Создано scripts/assistant-catalog.ts — не править руками.
// Пересобрать: node scripts/assistant-catalog.ts
import type { CatalogEntry } from "@/core/assistant/agent/catalog-types";

export const ADMIN_CATALOG: CatalogEntry[] = ${JSON.stringify(admin, null, 1)};

export const OPERATOR_CATALOG: CatalogEntry[] = ${JSON.stringify(operator, null, 1)};

export const LOADERS: Record<string, () => Promise<Record<string, unknown>>> = {
${loaders}
};
`;
}

export const OUT = "src/app/assistant/catalog.gen.ts";

if (process.argv[1]?.endsWith("assistant-catalog.ts")) {
  writeFileSync(OUT, render(process.cwd()));
  console.log(`assistant catalog → ${OUT}`);
}
