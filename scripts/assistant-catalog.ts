/**
 * Каталог серверных функций для ИИ-помощника (core/assistant/agent).
 *
 * Помощник умеет всё, что умеет панель: каждое `export const XFn =
 * createServerFn(...)` из src/app/admin и src/app/operator попадает в каталог с
 * описанием (JSDoc над функцией) и входом (текст zod-схемы из `.validator`).
 * Подсказка `hint` выводится из кода, а не пишется руками: на какой странице
 * панели функция используется (адрес и заголовок), какой модуль/роль требует
 * гвард и какие модули ядра она зовёт. Так у каждой функции есть описание, и
 * новая функция получает его сама.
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
  hint: string;
  input: string;
};

const MAX_INPUT = 1500;
const MAX_DOC = 600;
const MAX_HINT = 400;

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
  for (const m of src.matchAll(/^(?:export )?const (\w+)(?:: [^=]+)? = (z[.\s][\s\S]*?);\r?\n/gm))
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

/** Где функция видна в панели: имя → страницы «адрес «заголовок»». */
export type Pages = (name: string) => string[];
const noPages: Pages = () => [];

/** Подсказка из кода тела: гвард (модуль, роль) и модули ядра, которые функция зовёт. */
export function hintOf(
  body: string,
  pages: string[],
  dir = "app",
  helpers: Map<string, string> = new Map(),
): string {
  const parts: string[] = [];
  if (pages.length) parts.push(`Страница: ${pages.slice(0, 3).join("; ")}`);
  const mod = /requireAdminModule\(\s*"(\w+)"(?:\s*,\s*"(\w+)")?/.exec(body);
  const role = /requireAdminRole\(\s*"(\w+)"/.exec(body);
  if (mod) parts.push(`Модуль ${mod[1]}${mod[2] ? `, роль ${mod[2]}` : ""}`);
  else if (role) parts.push(`Роль ${role[1]}`);
  else if (/requireAdminFinance\(/.test(body)) parts.push("Доступ к деньгам");
  // Модули, которые функция подгружает: `const { a } = await import("…")` и `(await import("…")).a`.
  const calls = new Map<string, Set<string>>();
  const add = (path: string, names: string[]) => {
    const mod = path.startsWith("./") ? `${dir}/${path.slice(2)}` : path.replace(/^@\//, "");
    if (/^app\/auth\/guards/.test(mod) || !names.length) return;
    const set = calls.get(mod) ?? new Set<string>();
    names.forEach((n) => set.add(n));
    calls.set(mod, set);
  };
  for (const m of body.matchAll(/const \{([^}]+)\} = await import\("([@.][\w/.-]+)"\)/g))
    add(
      m[2]!,
      m[1]!
        .split(",")
        .map((n) => n.split(":")[0]!.trim())
        .filter(Boolean),
    );
  for (const m of body.matchAll(/\(\s*await import\("([@.][\w/.-]+)"\)\s*\)\s*\.(\w+)/g))
    add(m[1]!, [m[2]!]);
  for (const [helper, path] of helpers)
    for (const m of body.matchAll(
      new RegExp(`\\(\\s*await ${helper}\\(\\)\\s*\\)\\s*\\.(\\w+)`, "g"),
    ))
      add(path, [m[1]!]);
  if (calls.size)
    parts.push(
      `Зовёт ${[...calls]
        .slice(0, 3)
        .map(([mod, names]) => `${mod} (${[...names].join(", ")})`)
        .join("; ")}`,
    );
  const s = parts.join(". ");
  return s.length > MAX_HINT ? `${s.slice(0, MAX_HINT)}…` : s;
}

/** Функции одного файла (src — текст, file — путь без src/app/ и .ts). */
export function entriesOf(src: string, file: string, pages: Pages = noPages): CatalogEntry[] {
  const out: CatalogEntry[] = [];
  const decls = [...src.matchAll(DECL)];
  const schemas = localSchemas(src);
  // Помощники вида `const server = () => import("./x.server")` — для подсказки «зовёт».
  const helpers = new Map(
    [...src.matchAll(/^const (\w+) = (?:async )?\(\) =>\s*(?:await )?import\("([^"]+)"\)/gm)].map(
      (m) => [m[1]!, m[2]!] as const,
    ),
  );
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
      hint: hintOf(body, pages(m[1]!), `app/${file.split("/")[0]}`, helpers),
      input: v ? withSchemas(cleanInput(balanced(body, v.index + v[0].length - 1)), schemas) : "",
    });
  });
  return out;
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)],
  );
}

/** Русские строки интерфейса: ключ → первое значение (в файлах i18n первым идёт ru). */
function ruStrings(root: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of walk(join(root, "src/app/i18n")).filter(
    (f) => f.endsWith(".ts") && !/admin-dict-(?:kk|en|uz)\.ts$/.test(f),
  ))
    for (const m of readFileSync(f, "utf8").matchAll(/^\s*"([\w.-]+)":\s*"((?:[^"\\]|\\.)*)"/gm))
      if (!out.has(m[1]!)) out.set(m[1]!, m[2]!);
  return out;
}

/** «admin._authed.clients.$id.tsx» → «/admin/clients/$id». */
export function routePath(file: string): string {
  const parts = file
    .replace(/\.tsx$/, "")
    .split(".")
    .filter((p) => !p.startsWith("_") && p !== "index");
  return `/${parts.join("/")}`;
}

/** Страницы панели, на которых используется функция (маршрут или его компонент). */
export function pagesIndex(root: string): Pages {
  const ru = ruStrings(root);
  const routesDir = join(root, "src/routes");
  const routes = readdirSync(routesDir)
    .filter((f) => /^(admin|operator)\..*\.tsx$/.test(f))
    .map((f) => {
      const src = readFileSync(join(routesDir, f), "utf8");
      const key = /<PageTitle[^>]*?title=\{t\("([\w.-]+)"\)\}/.exec(src)?.[1];
      const lit = /<PageTitle[^>]*?title="([^"]+)"/.exec(src)?.[1];
      const title = (key && ru.get(key)) || lit || "";
      return { src, page: title ? `${routePath(f)} «${title}»` : routePath(f) };
    });
  const comps = walk(join(root, "src/app"))
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => ({
      src: readFileSync(f, "utf8"),
      mod: `@/${f
        .slice(join(root, "src").length + 1)
        .replace(/\\/g, "/")
        .replace(/\.tsx$/, "")}`,
    }));
  const uses = (src: string, name: string) => new RegExp(`\\b${name}\\b`).test(src);
  return (name) => {
    const direct = routes.filter((r) => uses(r.src, name)).map((r) => r.page);
    const via = comps
      .filter((c) => uses(c.src, name))
      .flatMap((c) => routes.filter((r) => r.src.includes(`"${c.mod}"`)).map((r) => r.page));
    return [...new Set([...direct, ...via])].sort();
  };
}

export function scan(root: string, scope: Scope, pages: Pages = pagesIndex(root)): CatalogEntry[] {
  const dir = join(root, "src/app", scope);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".functions.ts"))
    .sort()
    .flatMap((f) =>
      entriesOf(readFileSync(join(dir, f), "utf8"), `${scope}/${f.replace(/\.ts$/, "")}`, pages),
    );
}

export function render(root: string): string {
  const pages = pagesIndex(root);
  const admin = scan(root, "admin", pages);
  const operator = scan(root, "operator", pages);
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
