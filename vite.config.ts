import fs from "node:fs/promises";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, type Plugin } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

/**
 * Разделение 2 МБ словаря админки по языкам в браузерной сборке:
 * `admin-dict-{ru,kk,en,uz}.ts` импортируют одни и те же файлы `./admin/*.ts`,
 * поэтому без разделения по query-суффиксу сборщик поднимает все 4 языка в общий
 * чанк. Отдельный id `?i18n=<lang>` позволяет tree-shaking выбросить три чужих
 * языка из каждого языкового чанка без дублирования исходников.
 */
function splitAdminI18nByLocale(): Plugin {
  const DICT_RE = /[/\\]src[/\\]app[/\\]i18n[/\\]admin-dict-(ru|kk|en|uz)\.ts$/;
  const SECTION_RE = /^\.\/admin\/[^?]+$/;
  return {
    name: "split-admin-i18n-by-locale",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!importer || !SECTION_RE.test(source)) return null;
      const m = importer.match(DICT_RE);
      if (!m) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!resolved) return null;
      return `${resolved.id}?i18n=${m[1]}`;
    },
    async load(id) {
      const idx = id.indexOf("?i18n=");
      if (idx < 0) return null;
      return fs.readFile(id.slice(0, idx), "utf8");
    },
  };
}

export default defineConfig({
  server: { port: 3000 },
  plugins: [
    splitAdminI18nByLocale(),
    tsconfigPaths(),
    tailwindcss(),
    tanstackStart({ srcDirectory: "src", server: { entry: "server" } }),
    nitro({
      vercel: {
        // Одна функция на всё. Отдельные функции (vercel.functionRules) Nitro
        // собирает копией основной, и в копии node_modules/tslib — ссылка по
        // абсолютному пути сборочной машины: на Vercel её нет. С тех пор как
        // pdf-lib принёс вторую версию tslib, все /_serverFn, вебхуки и кроны
        // отвечали 500, а главная падала в «Something went wrong!».
        // Вебхуки каналов выдают файлы крупного заказа минутами, кроны — дольше.
        functions: { maxDuration: 120 },
      },
    }),
    viteReact(),
  ],
});
