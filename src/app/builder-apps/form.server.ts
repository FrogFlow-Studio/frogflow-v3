import { isoToday, utcOffset } from "@/core/builder/engine/clock";
import { render } from "@/core/builder/engine/template";
import { loadSpec } from "@/core/builder/live.server";
import type { Lang, LocalText } from "@/core/builder/spec";
import { formSteps, type AskStep } from "@/core/builder/spec/answers";
import { parseMarkup } from "@/core/builder/spec/markup";
import { builderStore } from "@/core/builder/store.server";
import { validateInitData } from "@/core/storefront/init-data";
import { servedByV2 } from "@/core/tenant/directory";
import type { TenantContext } from "@/core/tenant/resolve.server";

/**
 * Анкета «Своего бота» на странице внутри чата: вопросы шага form, на котором сейчас стоит
 * разговор этого гостя. Чужих ответов и остальной схемы бота страница не видит.
 */
export interface FormQuestion {
  id: string;
  text: string;
  /** Подпись ошибки владельца, если он её написал. */
  error: string | null;
  choices: Array<{ value: string; text: string }>;
  /** То, по чему ответ проверяется: теми же правилами его проверит и бот. */
  step: Pick<AskStep, "input" | "check" | "scale" | "skip" | "choices">;
}
export type FormLayout =
  | { ok: false; reason: "off" | "auth" | "expired" | "unknown" }
  | { ok: true; today: string; lang: Lang; questions: FormQuestion[] };

export async function formLayout(
  ctx: TenantContext,
  initData: string,
  now: Date = new Date(),
): Promise<FormLayout> {
  const version = ctx.tenant.settings.builder?.live_version;
  if (!servedByV2(ctx.tenant) || !ctx.tenant.settings.builder_on || !version)
    return { ok: false, reason: "off" };
  const v = validateInitData(initData, ctx.secrets.telegramToken());
  if (!v.ok) return { ok: false, reason: v.reason === "expired" ? "expired" : "auth" };
  const conv = await builderStore(ctx).getConversation(String(v.user.id));
  if (!conv?.waiting) return { ok: false, reason: "unknown" };
  const spec = await loadSpec(ctx, version);
  if (spec.steps[conv.waiting]?.type !== "form") return { ok: false, reason: "unknown" };
  const say = (text: LocalText) =>
    parseMarkup(render(text[conv.lang] ?? text[spec.bot.defaultLanguage] ?? "", conv.vars)).text;
  const questions = formSteps(spec, conv.waiting)
    // Известное бот не спросит и в чате.
    .filter(({ step }) => {
      const was = conv.vars[step.saveAs];
      return !(step.known && was !== undefined && was !== null && was !== "");
    })
    .map(({ id, step }) => ({
      id,
      text: say(step.text),
      error: step.error ? say(step.error) : null,
      choices: (step.choices ?? []).map((c) => ({ value: c.value, text: say(c.text) })),
      step: {
        input: step.input,
        ...(step.check ? { check: step.check } : {}),
        ...(step.scale ? { scale: step.scale } : {}),
        ...(step.skip ? { skip: true } : {}),
        ...(step.choices ? { choices: step.choices } : {}),
      },
    }));
  return {
    ok: true,
    today: isoToday(now, utcOffset(ctx.timezone)),
    lang: conv.lang,
    questions,
  };
}
