import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rawPostgrestV4Db as postgrestV4Db, V4_JSON_FUNCTIONS, type RpcClient } from "./db";

/** Функции v4 с `returns jsonb` (или json) во всех файлах миграций «вперёд». */
function jsonFunctions(): string[] {
  const names = new Set<string>();
  const re = /function\s+v4\.(\w+)\s*\((?:[^()]|\([^()]*\))*\)\s*returns\s+jsonb?\b/gi;
  for (const f of readdirSync("migrations/v4")) {
    if (!f.endsWith(".sql") || f.endsWith(".down.sql")) continue;
    for (const m of readFileSync(`migrations/v4/${f}`, "utf8").matchAll(re)) names.add(m[1]!);
  }
  return [...names].sort();
}

function client(data: unknown): RpcClient {
  return { schema: () => ({ rpc: async () => ({ data, error: null }) }) };
}

describe("jsonb из PostgREST читается так же, как из PGlite", () => {
  it("список функций с jsonb совпадает с миграциями", () => {
    expect([...V4_JSON_FUNCTIONS].sort()).toEqual(jsonFunctions());
  });

  it("объект и массив jsonb — одна строка { fn: значение }, не строки таблицы", async () => {
    expect(await postgrestV4Db(client({ methods: [] })).call("shop_checkout", {})).toEqual([
      { shop_checkout: { methods: [] } },
    ]);
    expect(await postgrestV4Db(client([{ id: "f1" }])).call("list_funnels", {})).toEqual([
      { list_funnels: [{ id: "f1" }] },
    ]);
    expect(await postgrestV4Db(client(null)).call("buyer_address", {})).toEqual([
      { buyer_address: null },
    ]);
  });

  it("таблица и скаляр остаются как были", async () => {
    expect(await postgrestV4Db(client([{ a: 1 }])).call("list_products", {})).toEqual([{ a: 1 }]);
    expect(await postgrestV4Db(client(true)).call("claim_funnel_send", {})).toEqual([
      { claim_funnel_send: true },
    ]);
  });
});
