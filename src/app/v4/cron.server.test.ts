import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setEnvForTests } from "@/config/env";
import type { V4Db } from "@/v4/core/db";
import type { Tenant } from "@/core/tenant/types";
import { runV4CronJob } from "./cron.server";

/**
 * Крон v4 в проде берёт модули тарифа из справочника магазинов: без модуля
 * курсов и листа ожидания их работа не идёт, с модулем — идёт.
 */
function tenant(modules: Partial<Tenant["modules"]>): Tenant {
  return {
    id: "aaaaaaaa-0000-4000-8000-0000000000f1",
    settings: { served_by: "v4" },
    modules,
  } as unknown as Tenant;
}

async function tickCalls(modules: Partial<Tenant["modules"]>): Promise<string[]> {
  const calls: string[] = [];
  const db: V4Db = {
    call: async (fn) => {
      calls.push(fn);
      if (fn === "tick") return [{ tick: {} }];
      if (fn === "claim_funnel_waits") return [];
      return [{ [fn]: 0 }];
    },
  };
  await runV4CronJob("tick", {
    tenants: [tenant(modules)],
    db,
    appUrl: "https://frogflow.tech/",
    shops: async () => [],
  });
  return calls;
}

beforeAll(() => setEnvForTests({}));
afterAll(() => setEnvForTests(undefined));

describe("крон v4: модули тарифа из справочника", () => {
  it("без модулей лист ожидания и курсы не трогаются, с модулями — трогаются", async () => {
    const off = await tickCalls({});
    expect(off).not.toContain("ping_waitlist");
    expect(off).not.toContain("nudge_idle_students");
    const on = await tickCalls({ waitlist: true, courses: true, funnel: true });
    expect(on).toContain("ping_waitlist");
    expect(on).toContain("nudge_idle_students");
    expect(on).toContain("claim_funnel_waits");
  });
});
