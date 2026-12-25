import type { Db } from "@/core/db/client.server";
import { serverFailure } from "@/lib/server-failure";
import { builtinBlocks } from "./engine/blocks/index";
import { validateSpec, type BotSpec, type Issue } from "./spec";
import { builderDb } from "./db";

export type PublishResult = { ok: true; version: number } | { ok: false; issues: Issue[] };

/**
 * Описание годится для работы: верно само по себе, все его блоки есть в движке, а счёт
 * pay.invoice умеет доставить канал (сейчас это только Звёзды Telegram).
 */
export function checkSpec(
  input: unknown,
): { ok: true; spec: BotSpec } | { ok: false; issues: Issue[] } {
  const r = validateSpec(input);
  if (!r.ok) return r;
  const issues: Issue[] = [];
  for (const [id, step] of Object.entries(r.spec.steps)) {
    if (step.type !== "block") continue;
    const path = `steps.${id}`;
    if (!Object.hasOwn(builtinBlocks, step.block))
      issues.push({ code: "unknown_block", path, message: `Нет блока «${step.block}»` });
    if (step.block === "pay.invoice" && String(step.params?.currency).toUpperCase() !== "XTR")
      issues.push({
        code: "unsupported_payment",
        path,
        message: "Счёт в Telegram пока только в Звёздах, для тенге есть перевод pay.transfer",
      });
  }
  return issues.length ? { ok: false, issues } : { ok: true, spec: r.spec };
}

/**
 * Сохраняет новую версию описания бота после проверки. Клиентам она видна, только когда её
 * номер записан в settings.builder.live_version (patchTenantSettings); откат — прежний номер.
 * db — service_role: ключ арендатора описание менять не может.
 */
export async function publishSpec(
  db: Db,
  botId: string,
  input: unknown,
  by: string | null,
): Promise<PublishResult> {
  const checked = checkSpec(input);
  if (!checked.ok) return checked;
  const { data, error } = await builderDb(db).rpc("publish", {
    p_bot: botId,
    p_spec: checked.spec,
    p_by: by,
  });
  if (error) throw serverFailure(`Конструктор, публикация: ${error.message}`);
  return { ok: true, version: Number(data) };
}
