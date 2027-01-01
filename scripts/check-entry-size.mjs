// Проверка веса общего файла (index-*.js), который грузит каждая страница: главная,
// витрины, блог. Всё, что маршрут берёт вне компонента (validateSearch, beforeLoad,
// loader, head), попадает сюда. 28.12 так утекли конструктор и словари админки:
// 3,1 МБ (903 КБ в сжатом виде), LCP главной на телефоне 4,6 с. После правки вышло не ~150,
// а 337 КБ (замер 01.01 на 81f15fd): в общем файле остаются словари landing/storefront, которые
// берут head() маршрутов (index, for.$niche, blog.*, s.$slug.p.$id). Цель — 250 КБ после выноса
// текстов head на сервер; пока предел держит нынешний вес, чтобы файл не рос дальше.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const LIMIT_GZ = 350 * 1024;
const dir = process.argv[2] ?? ".output/public/assets";
const files = await readdir(dir).catch(() => null);
if (!files) {
  console.log(`check-entry-size: нет ${dir} — пропускаю`);
} else {
  const entries = files.filter((f) => /^index-[\w-]+\.js$/.test(f));
  let worst = { file: "", gz: 0 };
  for (const f of entries) {
    const gz = gzipSync(await readFile(join(dir, f))).length;
    if (gz > worst.gz) worst = { file: f, gz };
  }
  const kb = (n) => `${Math.round(n / 1024)} КБ`;
  if (worst.gz > LIMIT_GZ) {
    console.error(
      `check-entry-size: ${worst.file} весит ${kb(worst.gz)} в gzip (предел ${kb(LIMIT_GZ)}). ` +
        "Скорее всего маршрут импортирует тяжёлый модуль вне компонента: вынесите константу " +
        "для validateSearch/beforeLoad в лёгкий файл (как app/admin/builder/tabs.ts).",
    );
    process.exit(1);
  }
  console.log(`check-entry-size: ${worst.file || "общий файл"} ${kb(worst.gz)} в gzip — в пределе`);
}
