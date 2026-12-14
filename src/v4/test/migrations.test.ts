import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { V4_MIGRATIONS, v4Db, v4UpFiles } from "./pg";

describe("миграции v4", () => {
  const files = v4UpFiles();

  it("есть хотя бы схема, номера идут подряд с 001", () => {
    expect(files[0]).toMatch(/^001-/);
    files.forEach((f, i) => expect(f.slice(0, 3)).toBe(String(i + 1).padStart(3, "0")));
  });

  it("у каждой миграции есть откат и запрос-проверка для Якова", () => {
    for (const f of files) {
      expect(existsSync(join(V4_MIGRATIONS, f.replace(/\.sql$/, ".down.sql"))), f).toBe(true);
      expect(readFileSync(join(V4_MIGRATIONS, f), "utf8"), f).toMatch(/-- Проверка/);
    }
  });

  it("миграции трогают только схему v4, не public", () => {
    for (const f of files) {
      const sql = readFileSync(join(V4_MIGRATIONS, f), "utf8")
        .split("\n")
        .filter((l) => !l.trim().startsWith("--"))
        .join("\n");
      // 107, 153, 160, 165 и 166 (перенос): public только читается — каждое упоминание стоит после from/join.
      // 159 (откат на v3): кроме чтения — только строки в названных таблицах v3 (вставка
      // и правка баланса баллов и срока VIP); схему public, удаление и прочее — нельзя.
      // 173 (откат, «Все языки»): только правка отметки заказа v3.
      const carry =
        f.startsWith("159-") || f.startsWith("173-")
          ? sql.replace(
              /\b(insert\s+into|update)\s+public\.(bot_users|orders|order_items|order_counters|zernio_logs|vip_subscriptions)\b/gi,
              "$1 v3w.$2",
            )
          : sql;
      const reads =
        f.startsWith("107-") ||
        f.startsWith("153-") ||
        f.startsWith("159-") ||
        f.startsWith("160-") ||
        f.startsWith("165-") ||
        f.startsWith("166-") ||
        f.startsWith("173-")
          ? carry.replace(/\b(from|join)\s+public\./gi, "$1 v3.")
          : sql;
      expect(reads, f).not.toMatch(/\bpublic\./i);
      expect(carry, f).not.toMatch(
        /\b(alter|drop|truncate|delete\s+from|update)\s+(table\s+)?(?!v4\.|v3w\.)[a-z_]+\./i,
      );
    }
  });

  it("применяются на настоящем Postgres, схема v4 появляется", async () => {
    const db = await v4Db();
    const r = await db.query<{ nspname: string }>(
      "select nspname from pg_namespace where nspname = 'v4'",
    );
    expect(r.rows).toEqual([{ nspname: "v4" }]);
    await db.close();
  });

  it("откаты в обратном порядке возвращают базу без схемы v4", async () => {
    const db = await v4Db();
    for (const f of [...files].reverse())
      await db.exec(readFileSync(join(V4_MIGRATIONS, f.replace(/\.sql$/, ".down.sql")), "utf8"));
    const r = await db.query("select 1 from pg_namespace where nspname = 'v4'");
    expect(r.rows).toEqual([]);
    await db.close();
  });

  it("откат каждой миграции возвращает функции и колонки ровно к прежней (3.10)", async () => {
    // Снимок после каждой миграции «вперёд», потом откаты по одной назад: после отката N
    // функции v4 и колонки таблиц должны совпасть со снимком после N−1. Поздние миграции
    // переписывают 38 функций ранних — ошибка в .down вернула бы не тот текст.
    // Сравнение без комментариев и лишних пробелов: важен код функции.
    const db = await v4Db({ upTo: "000" });
    const snap = async () => {
      const fns = await db.query<{ d: string }>(
        `select p.oid::regprocedure::text || ' ' || md5(regexp_replace(regexp_replace(pg_get_functiondef(p.oid), '--[^\\n]*', '', 'g'), '\\s+', ' ', 'g')) as d
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'v4' order by 1`,
      );
      const cols = await db.query<{ d: string }>(
        `select table_name || '.' || column_name || ' ' || data_type || ' ' || coalesce(column_default, '') as d
           from information_schema.columns where table_schema = 'v4' order by 1`,
      );
      return [...fns.rows.map((r) => r.d), ...cols.rows.map((r) => r.d)].join("\n");
    };
    const after: string[] = [await snap()];
    for (const f of files) {
      await db.exec(readFileSync(join(V4_MIGRATIONS, f), "utf8"));
      after.push(await snap());
    }
    const wrong: string[] = [];
    // Одна ошибка отката тянется в сравнение всех следующих: считаем только новые расхождения.
    let carried = new Set<string>();
    for (let i = files.length - 1; i >= 0; i--) {
      const f = files[i]!;
      await db.exec(readFileSync(join(V4_MIGRATIONS, f.replace(/\.sql$/, ".down.sql")), "utf8"));
      const want = new Set(after[i]!.split("\n"));
      const have = new Set((await snap()).split("\n"));
      const diff = new Set([
        ...[...have].filter((x) => !want.has(x)).map((x) => `лишнее ${x.split(" ")[0]}`),
        ...[...want].filter((x) => !have.has(x)).map((x) => `нет ${x.split(" ")[0]}`),
      ]);
      const fresh = [...diff].filter((x) => !carried.has(x));
      if (fresh.length) wrong.push(`${f}: ${fresh.join("; ")}`);
      carried = diff;
    }
    await db.close();
    expect(wrong).toEqual([]);
  }, 300_000);
});
