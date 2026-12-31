import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  GOOGLE_ADS_ID,
  GTAG_SRC,
  SIGNUP_CONVERSION,
  loadGoogleAds,
  reportSignupConversion,
  type AdsWindow,
} from "./google-ads";

function fakeWindow() {
  const scripts: { async: boolean; src: string }[] = [];
  const w: AdsWindow = {
    document: {
      createElement: () => ({ async: false, src: "" }),
      head: { appendChild: (n) => scripts.push(n as { async: boolean; src: string }) },
    },
  };
  return { w, scripts };
}

/** Команды очереди gtag как массивы (в очереди лежат объекты `arguments`). */
const commands = (w: AdsWindow) =>
  (w.dataLayer ?? []).map((a) => Array.from(a as ArrayLike<unknown>));

describe("тег Google Рекламы", () => {
  it("ставит gtag.js и config один раз, даже если страница вызвала дважды", () => {
    const { w, scripts } = fakeWindow();
    loadGoogleAds(w);
    loadGoogleAds(w);
    expect(scripts).toEqual([{ async: true, src: GTAG_SRC }]);
    expect(GTAG_SRC).toContain(GOOGLE_ADS_ID);
    const cmds = commands(w);
    expect(cmds.map((c) => c[0])).toEqual(["js", "config"]);
    expect(cmds[1]).toEqual(["config", GOOGLE_ADS_ID, { allow_enhanced_conversions: true }]);
    // gtag.js разбирает только объекты arguments, массив он бы пропустил.
    expect(Array.isArray(w.dataLayer?.[0])).toBe(false);
  });

  it("без браузера (сервер) ничего не делает", async () => {
    expect(() => loadGoogleAds(null)).not.toThrow();
    await expect(reportSignupConversion(null)).resolves.toBeUndefined();
  });

  it("конверсия регистрации уходит один раз с нужным send_to и ждёт ответа тега", async () => {
    const { w } = fakeWindow();
    const sent: unknown[][] = [];
    w.gtag = (...args: unknown[]) => {
      sent.push(args);
      const params = args[2] as { event_callback?: () => void } | undefined;
      params?.event_callback?.();
    };
    await reportSignupConversion(w, 60_000);
    await reportSignupConversion(w, 60_000);
    const events = sent.filter((a) => a[0] === "event");
    expect(events).toHaveLength(1);
    expect(events[0]?.[1]).toBe("conversion");
    expect(events[0]?.[2]).toMatchObject({ send_to: SIGNUP_CONVERSION });
    expect(SIGNUP_CONVERSION.startsWith(`${GOOGLE_ADS_ID}/`)).toBe(true);
  });

  it("заблокированный тег не держит регистрацию дольше ожидания", async () => {
    vi.useFakeTimers();
    try {
      const { w } = fakeWindow();
      let finished = false;
      const p = reportSignupConversion(w, 1500).then(() => (finished = true));
      await vi.advanceTimersByTimeAsync(1499);
      expect(finished).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await p;
      expect(finished).toBe(true);
      // Событие всё равно стоит в очереди: если тег догрузится, он его отправит.
      expect(commands(w).some((c) => c[0] === "event" && c[1] === "conversion")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("сломанный gtag не роняет регистрацию", async () => {
    const { w } = fakeWindow();
    w.gtag = () => {
      throw new Error("blocked");
    };
    await expect(reportSignupConversion(w, 60_000)).resolves.toBeUndefined();
  });

  it("конверсию отправляет только регистрация, после успешного ответа и до перехода в админку", () => {
    const routes = join(process.cwd(), "src/routes");
    const users = readdirSync(routes)
      .filter((f) => /\.tsx?$/.test(f))
      .filter((f) => readFileSync(join(routes, f), "utf8").includes("reportSignupConversion"));
    expect(users).toEqual(["signup.tsx"]);
    const src = readFileSync(join(routes, "signup.tsx"), "utf8");
    const call = src.indexOf("await signupFn(");
    const report = src.indexOf("await reportSignupConversion(");
    const go = src.indexOf("await navigate({ to: ");
    expect(call).toBeGreaterThan(-1);
    expect(report).toBeGreaterThan(call);
    expect(go).toBeGreaterThan(report);
  });
});
