#!/usr/bin/env node
/**
 * Выгрузка переписки одного аккаунта из ящика Zernio — только чтение.
 *
 * Зачем: реплики менеджеров (написанные руками в Instagram) в базу FrogFlow не
 * попадают, Zernio присылает в вебхуке только входящие. Чтобы сравнить бота с
 * живым менеджером (разбор BOVI 18.12), нужна переписка целиком из ящика.
 *
 * Что делает: GET /inbox/conversations и GET /inbox/conversations/{id}/messages,
 * ничего не отправляет и не меняет. Имена, ники и id покупателей не пишет:
 * диалоги нумеруются по порядку, телефоны, @ники, почта и ссылки в тексте
 * заменяются метками. Каждая строка файла — одно сообщение (JSON Lines).
 *
 * Кто есть кто в сообщении (поле who) — как в src/channels/zernio/manager-guard.ts:
 *   customer — входящее от покупателя;
 *   manager  — исходящее, отправленное человеком (sentVia "human" или пусто,
 *              без id сценария Zernio);
 *   bot      — исходящее через API (наш бот, sentVia "api" и прочее);
 *   scenario — исходящее сценарием Zernio (автоответ, цепочка, рассылка).
 *
 * Запуск (ключ — свой, в окружении; скрипт его никуда не пишет):
 *   ZERNIO_API_KEY=... node scripts/zernio-export-dialogs.mjs \
 *     --account 6ac62be9efcf3b3c7c6c7464 --platform instagram \
 *     --out bovi-zernio-export.jsonl [--since 2026-09-01] [--max-conversations 2000]
 *
 * Необязательно: ZERNIO_BASE_URL (по умолчанию https://zernio.com/api/v1).
 */
import { writeFileSync } from "node:fs";

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .reduce(
      (acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc),
      [],
    ),
);
const KEY = process.env.ZERNIO_API_KEY?.trim();
const BASE = (process.env.ZERNIO_BASE_URL?.trim() || "https://zernio.com/api/v1").replace(
  /\/+$/,
  "",
);
const ACCOUNT = args.account;
const PLATFORM = args.platform || "instagram";
const OUT = args.out || "zernio-export.jsonl";
const SINCE = args.since ? Date.parse(args.since) : NaN;
const MAX_CONVERSATIONS = Number(args["max-conversations"] || 2000);
const PAGE = 50;
const MESSAGES_PAGE = 100;
const TIMEOUT_MS = 20_000;

if (!KEY || !ACCOUNT) {
  console.error(
    "Нужны ZERNIO_API_KEY в окружении и --account <id аккаунта Zernio>. Пример — в начале файла.",
  );
  process.exit(1);
}

async function get(path, query) {
  const url = new URL(`${BASE}${path}`);
  for (const [k, v] of Object.entries(query)) if (v != null) url.searchParams.set(k, String(v));
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${KEY}`, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Чтение безопасно повторить: на 429 ждём и пробуем ещё, до трёх раз.
    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      continue;
    }
    if (!res.ok)
      throw new Error(`Zernio ${res.status} на ${path}: ${(await res.text()).slice(0, 300)}`);
    return res.json();
  }
}

/** Курсор следующей страницы, если Zernio его вернул; поле не сверено с документацией. */
const nextCursor = (r) =>
  r?.nextCursor ?? r?.pagination?.nextCursor ?? r?.meta?.nextCursor ?? r?.cursor?.next ?? null;

const PHONE = /(?:\+?\d[\d\s()-]{8,}\d)/g;
const HANDLE = /@[\p{L}\d._]{2,}/gu;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const LINK = /https?:\/\/\S+/g;
const scrub = (t) =>
  String(t ?? "")
    .replace(EMAIL, "[почта]")
    .replace(LINK, "[ссылка]")
    .replace(HANDLE, "[ник]")
    .replace(PHONE, "[телефон]");

function who(m) {
  if (m.direction !== "outgoing") return "customer";
  if (m.automationId || m.workflowId || m.sequenceId || m.broadcastId || m.executionId)
    return "scenario";
  if (m.sentVia == null || m.sentVia === "human") return "manager";
  return "bot";
}

const conversations = [];
let cursor = null;
let truncated = false;
do {
  const r = await get("/inbox/conversations", {
    platform: PLATFORM,
    accountId: ACCOUNT,
    sortOrder: "desc",
    limit: PAGE,
    cursor,
  });
  const page = (r.data ?? r.conversations ?? []).filter((c) => c && typeof c.id === "string");
  conversations.push(...page);
  cursor = nextCursor(r);
  if (!cursor && page.length === PAGE) truncated = true;
} while (cursor && conversations.length < MAX_CONVERSATIONS);

const lines = [];
const counts = { customer: 0, manager: 0, bot: 0, scenario: 0 };
let n = 0;
let messagesTruncated = 0;
for (const c of conversations.slice(0, MAX_CONVERSATIONS)) {
  n++;
  const msgs = [];
  let mc = null;
  do {
    const r = await get(`/inbox/conversations/${encodeURIComponent(c.id)}/messages`, {
      accountId: ACCOUNT,
      limit: MESSAGES_PAGE,
      sortOrder: "desc",
      cursor: mc,
    });
    const page = r.messages ?? r.data ?? [];
    msgs.push(...page);
    mc = nextCursor(r);
    if (!mc && page.length === MESSAGES_PAGE) messagesTruncated++;
  } while (mc);
  msgs
    .map((m) => ({ ...m, at: m.createdAt ?? m.sentAt }))
    .filter((m) => !Number.isFinite(SINCE) || Date.parse(m.at ?? "") >= SINCE)
    .sort((a, b) => Date.parse(a.at ?? "") - Date.parse(b.at ?? ""))
    .forEach((m) => {
      const w = who(m);
      counts[w]++;
      lines.push(
        JSON.stringify({
          dialog: n,
          at: m.at ?? null,
          who: w,
          text: scrub(m.message ?? m.text),
          attachments: Array.isArray(m.attachments)
            ? m.attachments.map((a) => a?.type ?? "file")
            : [],
        }),
      );
    });
  if (n % 25 === 0) console.error(`диалогов прочитано: ${n}`);
}

writeFileSync(OUT, lines.join("\n") + "\n");
console.error(
  `Готово: ${OUT}. Диалогов ${n}, сообщений ${lines.length} ` +
    `(покупатель ${counts.customer}, менеджер ${counts.manager}, бот ${counts.bot}, сценарий ${counts.scenario}).`,
);
if (truncated)
  console.error(
    `Внимание: Zernio не вернул курсор следующей страницы — выгружены только последние ${PAGE} диалогов.`,
  );
if (messagesTruncated)
  console.error(
    `Внимание: в ${messagesTruncated} диалогах выгружены только последние ${MESSAGES_PAGE} сообщений.`,
  );
