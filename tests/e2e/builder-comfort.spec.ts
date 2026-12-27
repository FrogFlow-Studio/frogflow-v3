import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/** Удобство сборки: бот из двадцати шагов, ни одна правка не потерялась. */
test("двадцать шагов: сохраняется само, переживает обрыв и перезагрузку, отмена и копии", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  const mine = F.BUILDER_COMFORT[info.project.name as keyof typeof F.BUILDER_COMFORT];
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const text = page.getByRole("textbox", { name: "Текст", exact: true });
  const saved = page.getByRole("status").filter({ hasText: /^Сохранено$/ });
  const steps = page.locator("ol > li");
  const errors = await watch(page);

  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(mine.login);
  await page.locator('input[name="password"]').fill(F.BUILDER_PASSWORD);
  await button("Войти").click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/builder");
  await button("Начать с пустого листа").click();
  await button("Показать все шаги").click();
  await expect(page.getByRole("heading", { name: "Шаги", exact: true })).toBeVisible();
  // Подсказка первой сборки тоже список: скрываем, после перезагрузки она не возвращается.
  await button("Скрыть подсказку").click();
  const before = await steps.count();

  // Восемнадцать вопросов подряд, сохранять нигде не нажимаем.
  const lines = Array.from({ length: 18 }, (_, i) => `Вопрос номер ${i + 1}?`);
  for (const [i, line] of lines.entries()) {
    if (i) await button("Добавить шаг после этого").click();
    await page
      .getByRole("button", { name: /^Вопрос(?! с)/ })
      .last()
      .click();
    await text.fill(line);
  }
  await expect(steps).toHaveCount(before + 18);
  await expect(saved).toBeVisible();
  await page.reload();
  await expect(steps).toHaveCount(before + 18);
  for (const line of lines) await expect(steps.filter({ hasText: line })).toHaveCount(1);

  // Поиск по тексту находит шаг, название и заметка видны в списке.
  const search = page.getByRole("searchbox", { name: "Найти по тексту", exact: true });
  await search.fill("номер 7");
  await expect(steps).toHaveCount(1);
  await steps.getByRole("button").first().click();
  await expect(text).toHaveValue("Вопрос номер 7?");
  await search.fill("");
  await page.getByText("Название и заметка", { exact: true }).click();
  await page.getByRole("textbox", { name: "Название шага", exact: true }).fill("Седьмой");
  await expect(steps.filter({ hasText: "Седьмой" })).toHaveCount(1);
  await shot("comfort-1-steps");

  // Отмена возвращает удалённый шаг, повтор снова убирает.
  await text.fill("Седьмой по-новому?");
  await button("Отменить").click();
  await expect(text).toHaveValue("Вопрос номер 7?");
  await button("Вернуть").click();
  await expect(text).toHaveValue("Седьмой по-новому?");

  // Связь пропала: правка ждёт в браузере и после перезагрузки уходит на сервер.
  await expect(saved).toBeVisible();
  await page.route("**/_serverFn/**", (r) =>
    r.request().method() === "POST" ? r.abort() : r.continue(),
  );
  await text.fill("Написано без связи");
  await expect(page.getByRole("status").filter({ hasText: /^Не сохранилось/ })).toBeVisible();
  await shot("comfort-2-offline");
  await page.unroute("**/_serverFn/**");
  await page.reload();
  await expect(steps.filter({ hasText: "Седьмой" })).toHaveCount(1);
  await expect(saved).toBeVisible();
  await page.reload();
  await search.fill("без связи");
  await expect(steps).toHaveCount(1);
  await steps.getByRole("button").first().click();
  await search.fill("");

  // Проба с середины: разговор начинается с выбранного шага.
  await button("Начать пробу с этого шага").click();
  await button("Начать разговор").click();
  await expect(
    page.locator("div.whitespace-pre-wrap", { hasText: "Написано без связи" }).last(),
  ).toBeVisible();

  // Копия шага и своя библиотека.
  await button("Копировать шаг").click();
  await button("Выбрать, куда вставить").click();
  await button("Сохранить в библиотеку").click();
  await expect(page.getByText("Сохранено в библиотеку.", { exact: true })).toBeVisible();
  await shot("comfort-3-paste");
  await button("Вставить сюда").first().click();
  await expect(steps).toHaveCount(before + 19);
  await expect(saved).toBeVisible();

  // Карта: шаг двигается мышкой или пальцем, место переживает перезагрузку.
  const map = page.getByRole("img", { name: "Карта бота", exact: true });
  await map.scrollIntoViewIfNeeded();
  const node = map.locator("g[data-step]").first();
  await node.evaluate((el) => el.scrollIntoView({ block: "center", inline: "center" }));
  const at = (await node.boundingBox())!;
  const from = { x: at.x + 30, y: at.y + 12 };
  if (info.project.name === "phone") {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y }],
      });
    await touch("touchStart", from.x, from.y);
    for (let i = 1; i <= 4; i++) await touch("touchMove", from.x + i * 15, from.y + i * 5);
    await touch("touchEnd", 0, 0);
  } else {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + 20, { steps: 4 });
    await page.mouse.up();
  }
  await expect(button("Разложить заново")).toBeVisible();
  await expect(saved).toBeVisible();
  await page.reload();
  await expect(button("Разложить заново")).toBeVisible();
  await map.scrollIntoViewIfNeeded();
  await shot("comfort-4-map");

  // Бот говорит на двух языках: пока казахский не заполнен, запуск закрыт и видно, где именно.
  await steps.first().getByRole("button").first().click();
  await text.fill("Здравствуйте!");
  await expect(saved).toBeVisible();
  await page.getByRole("tab", { name: "Запуск и версии", exact: true }).click();
  await expect(button("Запустить")).toBeDisabled();
  await button("Исправить").first().click();
  await expect(button("kk")).toHaveAttribute("aria-pressed", "true");
  page.once("dialog", (d) => void d.accept());
  await page.getByText("Название и языки бота", { exact: true }).click();
  await page.getByRole("checkbox", { name: "Қазақша", exact: true }).uncheck();
  await expect(saved).toBeVisible();

  // Проверочная ссылка: открыть, увидеть адрес, закрыть.
  await page.getByRole("tab", { name: "Запуск и версии", exact: true }).click();
  await button("Получить ссылку").click();
  await expect(page.getByRole("link", { name: /^https:\/\/t\.me\/.+\?start=/ })).toBeVisible();
  await expect(page.getByText(/^Работает до .+ \/exit$/)).toBeVisible();
  // Версия 1, потом правка: сравнение показывает её по шагам.
  page.once("dialog", (d) => void d.accept());
  await expect(button("Запустить")).toBeEnabled();
  await button("Запустить").click();
  await expect(page.getByText("Работает, версия 1", { exact: true })).toBeVisible();
  await button("Сравнить").click();
  await expect(page.getByText("Черновик такой же, как эта версия.", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Схема", exact: true }).click();
  await steps.first().getByRole("button").first().click();
  await text.fill("Здравствуйте, это новое начало");
  await expect(saved).toBeVisible();
  await page.getByRole("tab", { name: "Запуск и версии", exact: true }).click();
  await button("Сравнить").click();
  await expect(page.getByText("Изменённые шаги", { exact: true })).toBeVisible();
  await expect(page.getByText(/новое начало.*\(текст\)/)).toBeVisible();
  await shot("comfort-5-launch");
  await button("Закрыть пробу").click();
  await expect(button("Получить ссылку")).toBeVisible();

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  expect(errors.filter((e) => !/Failed to fetch|ERR_FAILED/.test(e))).toEqual([]);
});
