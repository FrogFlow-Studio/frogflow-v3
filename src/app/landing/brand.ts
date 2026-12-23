/**
 * Бренд главной: имя продукта, логотип и подпись студии. Название пока
 * остаётся FrogFlow (решение Якова 23.12.2026), вид страницы — от ноябрьской
 * переделки. Имя в текстах главной подставляется отсюда, логотип — файлы в
 * `public/brand/`. Домен — frogflow.tech (`SITE_URL` в `./config`).
 */
export const BRAND = {
  /** Имя продукта в тексте. */
  name: "FrogFlow",
  /** Надпись-логотип (Exo 2 Black Italic, кривыми): для светлого и тёмного фона. */
  logo: { src: "/brand/frogflow-logo.svg", width: 282, height: 67 },
  logoOnDark: { src: "/brand/frogflow-logo-on-dark.svg", width: 282, height: 67 },
  /** Квадратный знак (аватар, маленькие места). */
  mark: { src: "/icon-192.png", width: 192, height: 192 },
  /** Подпись под логотипом: одинаковая на всех языках. */
  byline: "A FrogFlow Studio product",
  studioUrl: "https://frogflow-studio.tech",
  /** Картинка превью ссылки на главную, 1200×630. */
  ogImage: "/og-frogflow.png",
} as const;
