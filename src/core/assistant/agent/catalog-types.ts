/** Запись каталога серверных функций (scripts/assistant-catalog.ts). */
export type CatalogEntry = {
  name: string;
  /** Модуль без src/app/ и .ts, например "admin/catalog.functions". */
  file: string;
  method: "GET" | "POST";
  /** JSDoc над функцией: что она делает. */
  doc: string;
  /** Подсказка из кода: страница панели, модуль/роль гварда, модули ядра. */
  hint: string;
  /** Текст zod-схемы входа; пусто — функция без входа. */
  input: string;
};
