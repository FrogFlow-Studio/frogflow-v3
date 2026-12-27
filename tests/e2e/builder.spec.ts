import { expect, test, type Page } from "@playwright/test";
import { signInitData } from "../../src/core/storefront/init-data.ts";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/** Конструктор «Свой бот», этап 3: готовый бот без ИИ, правка схемы, проба в телефоне, запуск. */
async function login(page: Page, username: string) {
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill(F.BUILDER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test("готовый бот «Заявки»: правка текста, проба в телефоне, данные и запуск", async ({
  page,
}, info) => {
  const errors = await watch(page);
  const mine = F.BUILDER_SHOPS[info.project.name as keyof typeof F.BUILDER_SHOPS];
  await login(page, mine.login);
  await page.goto("/admin/builder");
  await expect(page.getByRole("heading", { name: "Свой бот", exact: true })).toBeVisible();
  // Бесплатная неделя: ИИ закрыт, готовые боты открыты.
  await page.getByText("Описать словами, соберёт ИИ", { exact: true }).click();
  await page.getByText("Готовые примеры", { exact: true }).click();
  await expect(page.getByText(/ИИ в конструкторе откроется сразу после перехода/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Собрать с ИИ", exact: true })).toBeDisabled();
  await page.screenshot({ path: info.outputPath("builder-start.png"), fullPage: true });

  const card = page.locator("div.rounded-lg", { hasText: "Что случилось, фото, адрес" });
  await card.getByRole("button", { name: "Взять", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Схема", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Шаги", exact: true })).toBeVisible();

  // Проба в телефоне идёт по схеме без базы.
  await page.getByRole("button", { name: "Начать разговор", exact: true }).click();
  // Текст приветствия есть и в списке шагов, и в поле правки: ищем реплику в телефоне.
  await expect(
    page.locator("div.whitespace-pre-wrap", {
      hasText: "Здравствуйте! Опишите поломку, и мастер свяжется с вами.",
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Оставить заявку", exact: true }).first().click();
  await expect(page.getByText("Что случилось?", { exact: true }).last()).toBeVisible();

  // Правка приветствия: телефон сразу говорит новым текстом, сервер получает правку сам.
  const text = page.getByRole("textbox", { name: "Текст", exact: true });
  await text.fill("Добрый день! Опишите поломку.");
  await expect(page.getByText("Сохраняем…", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Сначала", exact: true }).click();
  await page.getByRole("button", { name: "Начать разговор", exact: true }).click();
  await expect(
    page.locator("div.whitespace-pre-wrap", { hasText: "Добрый день! Опишите поломку." }),
  ).toBeVisible();
  await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Текст", exact: true })).toHaveValue(
    "Добрый день! Опишите поломку.",
  );
  await page.screenshot({ path: info.outputPath("builder-scheme.png"), fullPage: true });

  await page.getByRole("tab", { name: "Данные", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Что записал бот", exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Запуск и версии", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Всё готово к запуску", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Бот ещё ни разу не запускался.", { exact: true })).toBeVisible();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Запустить", exact: true }).click();
  await expect(page.getByText(/^Бот запущен, версия 1\./)).toBeVisible();
  await expect(page.getByText("Работает, версия 1", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("builder-launch.png"), fullPage: true });

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("бот с пустого листа: шаги руками, проба в телефоне, таблица и запуск", async ({
  page,
}, info) => {
  const errors = await watch(page);
  const mine = F.BUILDER_BLANK[info.project.name as keyof typeof F.BUILDER_BLANK];
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await login(page, mine.login);
  await page.goto("/admin/builder");
  await button("Начать с пустого листа").click();
  await button("Показать все шаги").click();
  await expect(page.getByRole("heading", { name: "Шаги", exact: true })).toBeVisible();
  // Пустой лист сразу предлагает первый шаг.
  await shot("own-1-palette");
  await page.getByRole("button", { name: /^Запись на время/ }).click();
  await shot("own-2-booking");
  await page.getByRole("button", { name: /^Сообщение начало/ }).click();
  await page
    .getByRole("textbox", { name: "Текст", exact: true })
    .fill("Здравствуйте! Это студия растяжки.");
  await shot("own-3-hello");

  // Кнопки: новая со ссылкой, цвет, место в ряду, готовое «Скопировать».
  await page.getByText("Добавить кнопку", { exact: true }).first().click();
  await page.getByRole("combobox", { name: "Что делает кнопка", exact: true }).selectOption({
    label: "Открыть сайт",
  });
  await page.getByRole("textbox", { name: "Подпись кнопки", exact: true }).first().fill("Наш сайт");
  await page
    .getByRole("textbox", { name: "Адрес страницы", exact: true })
    .fill("https://example.com");
  await button("Добавить").click();
  await button("Зелёная").click();
  await expect(button("Зелёная")).toHaveAttribute("aria-pressed", "true");
  await button("Выше").click();
  await expect(button("Наш сайт ↗")).toHaveAttribute("aria-pressed", "true");
  // «Синяя» действительно синяя, а не цвета панели.
  await button("Синяя").click();
  await expect(button("Наш сайт ↗")).toHaveCSS("background-color", "rgb(36, 129, 204)");
  await shot("own-3b-buttons");
  // На компьютере кнопку переставляют мышкой: первая уходит в конец второго ряда.
  if (info.project.name === "desktop") {
    const last = button("Написать человеку").first();
    // Плашка «Сохранить» прилипает к низу: тянем кнопки посреди экрана.
    await last.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const box = (await last.boundingBox())!;
    await button("Записаться")
      .first()
      .dragTo(last, { targetPosition: { x: box.width - 8, y: box.height / 2 } });
    const y = async (name: string) => Math.round((await button(name).first().boundingBox())!.y);
    expect(await y("Записаться")).toBe(await y("Написать человеку"));
    expect(await y("Наш сайт ↗")).toBeLessThan(await y("Записаться"));
    await button("Наш сайт ↗").click();
  }
  // Любую кнопку можно переделать: ссылка становится «Скопировать».
  await page
    .getByRole("combobox", { name: "Что делает кнопка", exact: true })
    .first()
    .selectOption({ label: "Скопировать текст" });
  await page.getByRole("textbox", { name: "Что скопировать", exact: true }).fill("+77010000000");
  await expect(button("Наш сайт ⧉").first()).toBeVisible();
  // Постоянное меню под полем ввода.
  await page.getByText("Меню под полем ввода", { exact: true }).first().click();
  await page.getByRole("textbox", { name: "Подпись кнопки", exact: true }).last().fill("Главная");
  await button("Добавить кнопку").click();
  await expect(button("Главная").first()).toBeVisible();
  await shot("own-3c-menu");

  // Оформление слов: выделил и нажал, знаки ставит редактор.
  const words = page.getByRole("textbox", { name: "Текст", exact: true });
  await words.fill("Здравствуйте! Это студия растяжки.");
  await words.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(18, 24));
  await button("Жирный").first().click();
  await expect(words).toHaveValue("Здравствуйте! Это **студия** растяжки.");
  // Редактор сам возвращает выделение в текст; печатать дальше раньше этого человек не успеет.
  await expect(words).toBeFocused();
  // Файл к сообщению: ссылка на фото встаёт с картинкой.
  await page.route("https://pics.test/**", (r) =>
    r.fulfill({ path: "public/icon-512.png", contentType: "image/png" }),
  );
  await page.getByPlaceholder("Или ссылка на файл").first().fill("https://pics.test/hall.png");
  await page.getByPlaceholder("Или ссылка на файл").first().blur();
  await expect(page.locator('img[src="https://pics.test/hall.png"]').first()).toBeVisible();
  await shot("own-3d-media");

  // Карточки с листанием.
  await button("Добавить шаг").click();
  await page.getByRole("button", { name: /^Карточки Клиент листает/ }).click();
  await page.getByRole("textbox", { name: "Карточка 1", exact: true }).fill("**Шпагат за месяц**");
  await page.getByRole("textbox", { name: "Карточка 2", exact: true }).fill("**Здоровая спина**");
  await shot("own-3e-cards");

  await button("Начать разговор").click();
  await expect(
    page.locator("div.whitespace-pre-wrap", { hasText: "Здравствуйте! Это студия растяжки." }),
  ).toBeVisible();
  // Клиент нажимает кнопку, которую поставили руками.
  await page.getByRole("button", { name: "Записаться", exact: true }).last().click();
  await expect(page.getByText("Что вас интересует?", { exact: true }).last()).toBeVisible();
  await shot("own-4-phone");
  // Жирное слово видно жирным, карточки листаются на месте.
  await expect(page.locator("strong", { hasText: "студия" }).first()).toBeVisible();
  await button("Сначала").click();
  await button("Начать разговор").click();
  await page.getByRole("button", { name: "Посмотреть список", exact: true }).last().click();
  await expect(page.locator("strong", { hasText: "Шпагат за месяц" }).last()).toBeVisible();
  await page.getByRole("button", { name: "›", exact: true }).last().click();
  await expect(page.locator("strong", { hasText: "Здоровая спина" }).last()).toBeVisible();
  await shot("own-4b-cards");
  await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Данные", exact: true }).click();
  await shot("own-5-data");
  await page.getByRole("tab", { name: "Запуск и версии", exact: true }).click();
  await shot("own-6-launch");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("логика руками: ветки по ответу, напоминание молчащему, слова и ссылка", async ({
  page,
}, info) => {
  const errors = await watch(page);
  const mine = F.BUILDER_LOGIC[info.project.name as keyof typeof F.BUILDER_LOGIC];
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const text = page.getByRole("textbox", { name: "Текст", exact: true });
  const said = (line: string) => page.locator("div.whitespace-pre-wrap", { hasText: line });
  await login(page, mine.login);
  await page.goto("/admin/builder");
  await button("Начать с пустого листа").click();
  await button("Показать все шаги").click();
  await page.getByRole("button", { name: /^Число/ }).click();
  await text.fill("Сколько вам лет?");
  await page.getByLabel("Напомнить, если клиент замолчал", { exact: true }).check();
  await shot("logic-1-nudge");

  // Ветки: 18–30 лет одним путём, остальные другим.
  await button("Добавить шаг после этого").click();
  await page.getByRole("button", { name: /^Несколько веток/ }).click();
  const branch = page.getByRole("group", { name: "ветка 1", exact: true });
  const value = branch.getByRole("spinbutton", { name: "С чем сравнить", exact: true });
  await value.fill("18");
  await branch.getByRole("button", { name: "Добавить условие", exact: true }).click();
  await branch
    .getByRole("combobox", { name: "Какой ответ проверить", exact: true })
    .last()
    .selectOption({ label: "Сколько вам лет?" });
  await branch
    .getByRole("combobox", { name: "Сравнение", exact: true })
    .last()
    .selectOption({ label: "не больше" });
  await value.last().fill("30");
  await button("Добавить ветку").click();
  await expect(page.getByRole("group", { name: "ветка 2", exact: true })).toBeVisible();
  await shot("logic-2-branches");

  // Слова клиента: новый ответ открывается сразу, чтобы его написать.
  await page.getByText("Ответы на слова клиента", { exact: true }).click();
  await page
    .getByRole("textbox", { name: "Например: цена, сколько стоит", exact: true })
    .fill("цена, сколько стоит");
  await button("Добавить ответ").click();
  await text.fill("Занятие стоит 3000 ₸");
  await page.getByText("Ссылки с разным началом", { exact: true }).click();
  await page.getByRole("textbox", { name: "Например: insta", exact: true }).fill("insta");
  await button("Добавить ссылку").click();
  await expect(page.getByText("t.me/ваш_бот?start=insta", { exact: true })).toBeVisible();
  await page.getByText("Метки и счётчики", { exact: true }).click();
  await page.getByRole("textbox", { name: "Название новой метки", exact: true }).fill("Купил");
  await button("Добавить").and(page.locator(":enabled")).last().click();
  await shot("logic-3-words");

  await button("Начать разговор").click();
  await page.getByPlaceholder("Сообщение").last().fill("ценна");
  await page.getByPlaceholder("Сообщение").last().press("Enter");
  await expect(said("Занятие стоит 3000 ₸").last()).toBeVisible();
  await shot("logic-4-phone");
  await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("анкета руками: десять вопросов, проверка ответов, итог с исправлением и страница", async ({
  page,
}, info) => {
  const errors = await watch(page);
  const mine = F.BUILDER_FORM[info.project.name as keyof typeof F.BUILDER_FORM];
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const text = page.getByRole("textbox", { name: "Текст", exact: true });
  const said = (line: string) => page.locator("div.whitespace-pre-wrap", { hasText: line });
  await login(page, mine.login);
  await page.goto("/admin/builder");
  await button("Начать с пустого листа").click();
  await button("Показать все шаги").click();
  const questions: Array<[RegExp, string]> = [
    [/^Вопрос(?! с)/, "Как вас зовут?"],
    [/^Телефон/, "Ваш телефон?"],
    [/^Почта/, "Ваша почта?"],
    [/^ИИН/, "Ваш ИИН?"],
    [/^Дата/, "Когда удобно прийти?"],
    [/^Время/, "Во сколько?"],
    [/^Число/, "Сколько вас будет?"],
    [/^Несколько вариантов/, "Что подготовить?"],
    [/^Вопрос с вариантами/, "Откуда узнали о нас?"],
    [/^Оценка/, "Как вам у нас?"],
  ];
  for (const [i, [kind, line]] of questions.entries()) {
    if (i) await button("Добавить шаг после этого").click();
    await page.getByRole("button", { name: kind }).click();
    await text.fill(line);
    if (i === 1) await page.getByLabel("Можно пропустить", { exact: true }).check();
    if (i === 6) {
      await page.getByText("Проверка ответа", { exact: true }).click();
      await page.getByRole("spinbutton", { name: "Не больше", exact: true }).fill("5");
      await page
        .getByRole("textbox", { name: "Что сказать, если ответ не подошёл", exact: true })
        .fill("Больше пяти не поместится.");
      await shot("form-1-check");
    }
    if (i === 7) await shot("form-2-many");
  }
  await button("Добавить шаг после этого").click();
  await shot("form-3-kinds");
  await page.getByRole("button", { name: /^Итог анкеты/ }).click();

  // Проба: негодный ответ не проходит, один ответ исправляется без повтора остальных.
  await button("Начать разговор").click();
  const field = page.getByPlaceholder("Сообщение").last();
  const send = async (line: string, next: string) => {
    await field.fill(line);
    await field.press("Enter");
    await expect(said(next).last()).toBeVisible();
  };
  await button("Оставить заявку").last().click();
  await expect(said("Как вас зовут?").last()).toBeVisible();
  await send("Асель", "Ваш телефон?");
  await page.getByRole("button", { name: "Пропустить", exact: true }).last().click();
  await expect(said("Ваша почта?").last()).toBeVisible();
  await send("asel@mail.kz", "Ваш ИИН?");
  await send("900101300017", "Когда удобно прийти?");
  await send("31.12.2027", "Во сколько?");
  await send("14:30", "Сколько вас будет?");
  await send("9", "Больше пяти не поместится.");
  await send("4", "Что подготовить?");
  await page
    .getByRole("button", { name: /Вариант 1/ })
    .last()
    .click();
  await page.getByRole("button", { name: "Готово", exact: true }).last().click();
  await expect(said("Откуда узнали о нас?").last()).toBeVisible();
  await page
    .getByRole("button", { name: /Вариант 2/ })
    .last()
    .click();
  await expect(said("Как вам у нас?").last()).toBeVisible();
  await page.getByRole("button", { name: /5/ }).last().click();
  await expect(said("Проверьте ответы").last()).toContainText("31.12.2027");
  await shot("form-4-phone");
  await page
    .getByRole("button", { name: "Изменить", exact: true })
    .and(page.locator(":enabled"))
    .last()
    .click();
  await page.getByRole("button", { name: "Ваша почта?", exact: true }).last().click();
  await send("new@mail.kz", "Проверьте ответы");
  await expect(said("Проверьте ответы").last()).toContainText("new@mail.kz");
  await expect(said("Проверьте ответы").last()).toContainText("Асель");
  await page.getByRole("button", { name: "Всё верно", exact: true }).last().click();
  await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("без открытого раздела страница конструктора уводит на обзор", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "один магазин на оба проекта");
  const errors = await watch(page);
  await login(page, F.BUILDER_OFF.login);
  await page.goto("/admin/builder");
  await expect(page).toHaveURL(/\/admin$/);
  expect(errors).toEqual([]);
});

test("анкета на странице внутри чата: проверяет ответы и отдаёт их боту", async ({
  page,
}, info) => {
  const errors = await watch(page);
  const initData = signInitData(
    {
      auth_date: String(Math.floor(Date.now() / 1000)),
      user: JSON.stringify({ id: F.BUILDER_GUEST, first_name: "Асель" }),
    },
    F.BUILDER_LIVE_TOKEN,
  );
  await page.route("https://telegram.org/**", (r) =>
    r.fulfill({ contentType: "text/javascript", body: "" }),
  );
  await page.addInitScript((data) => {
    const w = globalThis as unknown as Record<string, unknown>;
    w.Telegram = {
      WebApp: { initData: data, ready() {}, expand() {}, sendData: (s: string) => (w.sent = s) },
    };
  }, initData);
  await page.goto(`/app/${F.BUILDER_LIVE.id}/form?lang=ru`);
  const field = (name: string) => page.getByRole("textbox", { name, exact: true });
  const submit = page.getByRole("button", { name: "Отправить ответы", exact: true });
  await field("Как вас зовут?").fill("Асель");
  await field("Ваша почта?").fill("asel");
  await page.getByRole("checkbox", { name: "Чай", exact: true }).check();
  await submit.click();
  await expect(page.getByText("Почта нужна для билета.", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("page-1-errors.png"), fullPage: true });
  await field("Ваша почта?").fill("asel@mail.kz");
  await page.getByRole("button", { name: "5", exact: true }).click();
  await submit.click();
  const sent = await page.evaluate(() => (globalThis as unknown as { sent?: string }).sent);
  expect(JSON.parse(sent ?? "null")).toEqual({
    answers: { name: "Асель", mail: "asel@mail.kz", many: ["tea"], rate: "5" },
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  expect(errors).toEqual([]);
});
