import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { v4Db } from "../test/pg";
import { postgrestV4Db, resetV4SchemaCheck, v4NotReady, V4_SCHEMA, type RpcClient } from "./db";

/**
 * Версия схемы v4 (разбор 06.12, 3.8): код знает номер последней миграции и сверяет его
 * с базой. Частично применённая схема — «v4 не подключена», а не 500 посреди хода.
 */
const files = readdirSync("migrations/v4").filter(
  (f) => /^\d{3}-.*\.sql$/.test(f) && !f.endsWith(".down.sql"),
);
const numberOf = (f: string) => Number(f.slice(0, 3));

function client(version: unknown, calls: string[] = []): RpcClient {
  return {
    schema: () => ({
      rpc: async (fn: string) => {
        calls.push(fn);
        if (fn === "schema_version") return { data: version, error: null };
        return { data: [{ ok: 1 }], error: null };
      },
    }),
  };
}

afterEach(() => resetV4SchemaCheck());

describe("версия схемы v4 (3.8)", () => {
  it("V4_SCHEMA — номер последней миграции; с 086 каждая поднимает версию своим номером", () => {
    expect(V4_SCHEMA).toBe(Math.max(...files.map(numberOf)));
    for (const f of files.filter((x) => numberOf(x) >= 86)) {
      const sql = readFileSync(`migrations/v4/${f}`, "utf8");
      expect(sql, f).toContain(`select v4.bump_schema(${numberOf(f)});`);
    }
  });

  it("база с той же версией — вызов идёт, сверка раз в пять минут", async () => {
    const calls: string[] = [];
    const db = postgrestV4Db(client(V4_SCHEMA, calls));
    expect(await db.call("list_products", {})).toEqual([{ ok: 1 }]);
    await db.call("list_products", {});
    expect(calls.filter((c) => c === "schema_version")).toHaveLength(1);
  });

  it("база старее кода или без версии — «v4 не подключена», функция не вызывается", async () => {
    for (const version of [V4_SCHEMA - 1, null]) {
      resetV4SchemaCheck();
      const calls: string[] = [];
      const err = await postgrestV4Db(client(version, calls))
        .call("list_products", {})
        .catch((e: unknown) => e);
      expect(v4NotReady(err)).toBe(true);
      expect(calls).toEqual(["schema_version"]);
    }
  });

  it("все миграции на чистой базе дают ту же версию", async () => {
    const pg = await v4Db();
    const r = await pg.query<{ v: number }>("select v4.schema_version() as v");
    expect(r.rows[0]!.v).toBe(V4_SCHEMA);
    await pg.close();
  }, 60_000);
});
