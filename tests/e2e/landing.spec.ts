import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * Главная, страницы ниш, карта сайта и регистрация: сборка поднимается,
 * страницы рисуются и оживают, серверные функции отвечают. После #30 все
 * /_serverFn на проде отдавали 500, а главная молча прятала кнопку
 * регистрации — модульные тесты при этом были зелёными.
 */

test("главная: страница рисуется, серверная функция отвечает — есть кнопка регистрации", async ({
  page,
}) => {
  const errors = await watch(page);
  await page.goto("/");
  await expect(page).toHaveTitle(/FrogFlow/);
  // Кнопка регистрации появляется, только если signupEnabledFn ответила.
  // Кнопка первого экрана (в шапке на телефоне её нет).
  await expect(page.locator('main a[href="/signup"]').first()).toBeVisible();
  // Цены из реестра планов: подключение по тарифам, годовая оплата, канал сверх тарифа.
  for (const setup of [/подключение 15\s000/, /подключение 30\s000/, /подключение 60\s000/])
    await expect(page.getByText(setup)).toBeVisible();
  await expect(page.getByText(/2 мес\. в подарок/)).toBeVisible();
  await expect(page.getByText(/5\s000\s₸ в месяц за канал/)).toBeVisible();
  // Первый экран: продавец жмёт «Деньги пришли», и заказ показывает, что файл ушёл покупателю.
  await page.getByRole("button", { name: "Деньги пришли", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "✓ Файл отправлен покупателю", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

test("главная FrogFlow: бренд, превью ссылки, клиенты, вопросы; на телефоне — кнопка внизу", async ({
  page,
}, info) => {
  const errors = await watch(page);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "FrogFlow", exact: true }).first()).toBeVisible();
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    "https://www.frogflow.tech/og-frogflow.png",
  );
  await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute(
    "content",
    "FrogFlow",
  );
  expect((await page.request.get("/og-frogflow.png")).status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("продаёт сам");
  await expect(page.getByText("Уже продают с FrogFlow")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/enveriq/i);
  if (info.project.name === "phone") {
    // Кнопки первого экрана видны — нижней нет; прокрутили к возможностям — появилась.
    const sticky = page.getByTestId("sticky-cta");
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(sticky).not.toBeInViewport();
    await page.locator("#features").scrollIntoViewIfNeeded();
    await expect(sticky).toBeInViewport();
    await expect(sticky.getByRole("link")).toHaveAttribute("href", "/signup");
  }
  await page.getByRole("link", { name: "KZ", exact: true }).click();
  await expect(page).toHaveURL(/\?lang=kk$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("өзі сатады");
  expect(errors).toEqual([]);
});

test("страница ниши: свой заголовок и canonical, тарифы ниши, переход с главной", async ({
  page,
}) => {
  const errors = await watch(page);
  await page.goto("/");
  await page.getByRole("link", { name: "Для кондитерских" }).first().click();
  await expect(page).toHaveURL(/\/for\/cakes$/);
  await expect(page).toHaveTitle(/Бот для кондитерской/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://www.frogflow.tech/for/cakes",
  );
  await expect(page.getByRole("heading", { level: 1 })).toContainText("торты");
  // Тарифы только этой ниши: без вкладок, со строкой кондитерской.
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.getByText("Задаток, ручной заказ, проверка чека Kaspi")).toBeVisible();
  // Лимиты тарифа — в карточке, из реестра планов.
  await expect(page.getByText("Проверка чека Kaspi: 100 в месяц")).toBeVisible();
  await page.getByRole("link", { name: "KZ" }).click();
  await expect(page).toHaveURL(/\/for\/cakes\?lang=kk$/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://www.frogflow.tech/for/cakes?lang=kk",
  );
  const missing = await page.goto("/for/unknown");
  expect(missing?.status()).toBe(404);
  expect(errors).toEqual([]);
});

test("калькулятор тарифа: каналы и годовая оплата меняют цену, кнопка ведёт на регистрацию", async ({
  page,
}) => {
  const errors = await watch(page);
  await page.goto("/for/cakes");
  // Калькулятор свёрнут под карточками тарифов (один вид цен), раскрывается кнопкой.
  const calc = page.getByTestId("tariff-calc");
  await expect(calc).toBeHidden();
  await page.locator("summary", { hasText: "Рассчитать тариф для своего магазина" }).click();
  await expect(calc.getByText("Рекомендуем Basic")).toBeVisible();
  await expect(calc.getByText(/^9\s900\s₸ в месяц$/)).toBeVisible();
  // Instagram у кондитерской — с Pro, на Basic это доплата 5 000.
  await calc.getByLabel("Instagram").check();
  await expect(calc.getByText(/^14\s900\s₸ в месяц$/)).toBeVisible();
  await expect(calc.getByText(/Доплата за каналы \(Instagram\)/)).toBeVisible();
  await expect(calc.getByText(/Подключение 15\s000/)).toBeVisible();
  await calc.getByLabel(/Годовая оплата/).check();
  await expect(calc.getByText(/в месяц при оплате за год/)).toBeVisible();
  // Оплата от 3 месяцев — подключение бесплатно.
  await expect(calc.getByText("Подключение бесплатно: оплата за год")).toBeVisible();
  await expect(
    calc.getByRole("link", { name: "Зарегистрироваться с этим тарифом", exact: true }),
  ).toHaveAttribute("href", /\/signup/);
  expect(errors).toEqual([]);
});

test("регистрация открыта: форма на месте", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/signup");
  await expect(page.getByRole("heading", { name: "Открыть магазин" })).toBeVisible();
  const login = page.locator('input[name="username"]');
  await expect(login).toBeVisible();
  // Телефон ставит заглавную первую букву: логин сам становится строчным и проходит проверку.
  await login.fill("MyShop");
  await expect(login).toHaveValue("myshop");
  await expect(login).toHaveJSProperty("validity.valid", true);
  await expect(page.locator('input[name="contact"]')).toHaveAttribute("required", "");
  // Товар не из списка: поле «Что именно продаёте» появляется, оператор поможет настроить.
  await expect(page.locator('input[name="goodsNote"]')).toHaveCount(0);
  await page.locator('select[name="vertical"]').selectOption("other");
  await expect(page.locator('input[name="goodsNote"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test("переход по объявлению Google запоминается до регистрации", async ({ page }) => {
  for (const path of ["/", "/for/cakes", "/signup"]) {
    await page.goto(`${path}?gclid=e2e-click`);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("ff-source:__platform")))
      .toBe("site:google/ads");
    await page.evaluate(() => localStorage.clear());
  }
});

test("карта сайта платформы: в индексе есть карта страниц, в ней главная и ниши", async ({
  request,
}) => {
  const index = await (await request.get("/sitemap.xml")).text();
  expect(index).toContain("/sitemap-pages.xml</loc>");
  const pages = await request.get("/sitemap-pages.xml");
  expect(pages.status()).toBe(200);
  const xml = await pages.text();
  expect(xml).toContain("https://www.frogflow.tech/for/cakes</loc>");
  expect(xml).toContain("https://www.frogflow.tech/?lang=kk</loc>");
  expect(xml).toContain("https://www.frogflow.tech/blog/telegram-sales-bot</loc>");
  expect(xml).toContain("https://www.frogflow.tech/blog/online-school-bot?lang=uz</loc>");
});

test("статья: заголовок, canonical, смена языка, ссылка из подвала, 404 на чужой адрес", async ({
  page,
}) => {
  const errors = await watch(page);
  await page.goto("/");
  await page.getByRole("link", { name: "Бот для продаж в Telegram", exact: true }).first().click();
  await expect(page).toHaveURL(/\/blog\/telegram-sales-bot$/);
  await expect(page).toHaveTitle(/Бот для продаж в Telegram/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://www.frogflow.tech/blog/telegram-sales-bot",
  );
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Бот для продаж");
  await page.getByRole("link", { name: "EN", exact: true }).click();
  await expect(page).toHaveURL(/\/blog\/telegram-sales-bot\?lang=en$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Telegram sales bot");
  const missing = await page.goto("/blog/unknown");
  expect(missing?.status()).toBe(404);
  expect(errors).toEqual([]);
});

test("регистрация со страницы ниши: ниша выбрана, метки видны оператору", async ({
  page,
}, info) => {
  const errors = await watch(page);
  const login = `e2e${Date.now()}${info.project.name[0]}`;
  const name = `Кондитерская ${login}`;
  await page.goto("/for/cakes?utm_source=google&utm_campaign=spring");
  await page
    .getByRole("link", { name: /бесплатно/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/signup\?.*vertical=confectionery/);
  await expect(page.locator('select[name="vertical"]')).toHaveValue("confectionery");
  await page.locator('input[name="name"]').fill(name);
  await page.locator('input[name="username"]').fill(login);
  await page.locator('input[name="password"]').fill("e2e-password-123");
  await page.locator('input[name="contact"]').fill("+7 700 000 00 00");
  // Защита от ботов не принимает форму быстрее 3 секунд (CHALLENGE_MIN_FILL_MS).
  await page.waitForTimeout(3_100);
  await page.getByRole("button", { name: "Создать магазин" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 20_000 });

  await page.goto("/operator/login");
  await page.locator('input[name="username"]').fill(F.OPERATOR_LOGIN);
  await page.locator('input[name="password"]').fill(F.OPERATOR_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/operator$/);
  await page.getByRole("link", { name }).first().click();
  await expect(
    page.getByText("пришёл: метка google/spring · страница «для кондитерских»"),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("иконки: /favicon.ico и иконки манифеста отдаются, у главной ссылки в head, у витрины своя", async ({
  page,
  request,
}) => {
  for (const [path, type] of [
    ["/favicon.ico", /image\/(x-icon|vnd\.microsoft\.icon)/],
    ["/favicon-32.png", /image\/png/],
    ["/icon-192.png", /image\/png/],
    ["/apple-touch-icon.png", /image\/png/],
    ["/site.webmanifest", /manifest\+json|application\/json/],
  ] as const) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()["content-type"], path).toMatch(type);
  }
  await page.goto("/");
  await expect(page.locator('head link[rel="icon"][href="/favicon.ico"]')).toHaveCount(1);
  await expect(page.locator('head link[rel="manifest"]')).toHaveAttribute(
    "href",
    "/site.webmanifest",
  );
  await expect(page.locator('head link[hreflang="ru-KZ"]')).toHaveAttribute(
    "href",
    /frogflow\.tech\/$/,
  );
  await page.goto(`/s/${F.SHOP_SLUG}`);
  await expect(page.locator('head link[rel="icon"]')).toHaveAttribute(
    "href",
    `/s/${F.SHOP_SLUG}/icon/192`,
  );
  await expect(page.locator('head link[rel="manifest"]')).toHaveCount(1);
});

test("главная не подгружает словарь панели и статьи справки", async ({ request }) => {
  // Аудит 02.11: 79 файлов, ≈1,1 МБ; из них словарь панели 421 КБ и справка 373 КБ.
  const html = await (await request.get("/")).text();
  const preloads = [...html.matchAll(/modulepreload" href="\/assets\/([^"]+)"/g)].map(
    (m) => m[1] ?? "",
  );
  expect(preloads.length).toBeGreaterThan(0);
  expect(preloads.filter((f) => /^(admin|articles|storefront)-[\w-]{8}\.js$/.test(f))).toEqual([]);
});
