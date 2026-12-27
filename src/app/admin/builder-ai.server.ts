import { platformAiKey } from "@/core/ai/client.server";
import { editorModel, paidCall, type QuickModel } from "@/core/builder/ai/call.server";
import {
  readTone,
  readTranslations,
  TEXTS_SYSTEM,
  tonePrompt,
  translatePrompt,
  type Source,
  type Tone,
  type Translated,
} from "@/core/builder/ai/texts";
import { ADVICE_PEOPLE, advicePrompt, readTips, weakest, type Tip } from "@/core/builder/ai/advice";
import type { Locale } from "@/core/i18n/locale";
import type { AiAccess } from "@/core/builder/build/access";
import type { Lang } from "@/core/builder/spec";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { builderAiAccess } from "@/core/builder/ai/access.server";
import { assertBuilderOn } from "./builder.server";

/**
 * ИИ над текстами своего бота. Черновик здесь не меняется: ответ уходит на экран, а там
 * ложится в схему обычной правкой, которую видно и можно отменить.
 */
export type AiWhy = Exclude<AiAccess, "ok"> | "short" | "model";

const live = async (): Promise<QuickModel> => {
  const { anthropicAgentModel } = await import("@/core/assistant/agent/model");
  return editorModel(await anthropicAgentModel(platformAiKey()!));
};

/** Открыт ли ИИ этому магазину, а если да — какой моделью отвечать. */
export async function openAi(
  ctx: TenantContext,
  model?: QuickModel,
): Promise<QuickModel | Exclude<AiAccess, "ok">> {
  assertBuilderOn(ctx);
  const access = await builderAiAccess(ctx);
  return access === "ok" ? (model ?? (await live())) : access;
}

const TRANSLATE_USD = 0.25;
const TONE_USD = 0.08;
const ADVICE_USD = 0.1;

export async function translateTexts(
  ctx: TenantContext,
  p: { from: Lang; to: Lang[]; texts: Source[] },
  model?: QuickModel,
): Promise<{ ok: true; got: Translated } | { ok: false; why: AiWhy }> {
  const ask = await openAi(ctx, model);
  if (typeof ask === "string") return { ok: false, why: ask };
  const to = p.to.filter((l) => l !== p.from);
  const r = await paidCall(
    ctx,
    TRANSLATE_USD,
    { system: TEXTS_SYSTEM, prompt: translatePrompt(p.from, to, p.texts), maxTokens: 12_000 },
    ask,
  );
  return r.ok ? { ok: true, got: readTranslations(r.text, to, p.texts) } : r;
}

export async function changeTone(
  ctx: TenantContext,
  p: { text: string; tone: Tone },
  model?: QuickModel,
): Promise<{ ok: true; text: string } | { ok: false; why: AiWhy | "lost" }> {
  const ask = await openAi(ctx, model);
  if (typeof ask === "string") return { ok: false, why: ask };
  const r = await paidCall(
    ctx,
    TONE_USD,
    { system: TEXTS_SYSTEM, prompt: tonePrompt(p.tone, p.text), maxTokens: 4_000 },
    ask,
  );
  if (!r.ok) return r;
  const text = readTone(r.text, p.text);
  return text === null ? { ok: false, why: "lost" } : { ok: true, text };
}

const LANGUAGE: Record<Locale, string> = {
  ru: "русский",
  kk: "казахский",
  en: "английский",
  uz: "узбекский, латиница",
};

/** Что поправить там, где клиенты уходят. Модели уходят тексты шагов и числа, без клиентов. */
export async function adviseReport(
  ctx: TenantContext,
  p: { days: number | null; locale: Locale },
  model?: QuickModel,
): Promise<{ ok: true; tips: Tip[] } | { ok: false; why: AiWhy | "few" }> {
  const ask = await openAi(ctx, model);
  if (typeof ask === "string") return { ok: false, why: ask };
  const { reportOf } = await import("./builder-clients.server");
  const { spec, report } = await reportOf(ctx, p.days, p.locale);
  const steps = weakest(report.steps);
  if (!spec || report.people < ADVICE_PEOPLE || !steps.length) return { ok: false, why: "few" };
  const r = await paidCall(
    ctx,
    ADVICE_USD,
    { ...advicePrompt(spec, report.people, steps, LANGUAGE[p.locale]), maxTokens: 4_000 },
    ask,
  );
  if (!r.ok) return r;
  const tips = readTips(r.text, steps);
  return tips.length ? { ok: true, tips } : { ok: false, why: "model" };
}
