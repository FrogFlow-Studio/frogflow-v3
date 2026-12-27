import type { BotSpec, Step } from "./schema";

/** Блоки, после которых бот сразу идёт дальше, не дожидаясь клиента. */
const PASSING = new Set([
  "table.show",
  "table.change",
  "table.drop",
  "web.send",
  "ticket.issue",
  "access.invite",
  "access.revoke",
  "access.approve",
  "invite.credit",
  "seats.confirm",
  "seats.release",
]);

/** Куда шаг ведёт, не дождавшись клиента. */
function straight(step: Step): Array<string | undefined> {
  switch (step.type) {
    case "message":
    case "place":
    case "contact":
    case "save":
    case "notify_owner":
    case "schedule":
    case "unschedule":
    case "tag":
    case "calc":
      return [step.next];
    case "branch":
      return [step.then, step.else];
    case "choose":
      return [...step.cases.map((c) => c.go), step.else];
    case "random":
      return step.options.map((o) => o.go);
    case "call":
      return [step.run, step.next];
    case "pick":
    case "cards":
      return [step.empty];
    case "block":
      return PASSING.has(step.block) ? [step.next, step.onFail] : [step.onFail];
    case "ask":
    case "review":
    case "form":
    case "poll":
    case "handoff":
    case "end":
      return [];
  }
}

/**
 * Замкнутые круги, из которых бот сам не выйдет: ни один шаг не ждёт клиента. Круг со счётчиком
 * или меткой и развилкой считаем намеренным: он кончится, когда условие сработает.
 */
export function endlessLoops(spec: BotSpec): string[][] {
  const ids = Object.keys(spec.steps);
  const next = new Map(
    ids.map((id) => [
      id,
      straight(spec.steps[id]!).filter((x): x is string => !!x && Object.hasOwn(spec.steps, x)),
    ]),
  );
  const reach = (from: string) => {
    const seen = new Set<string>();
    const queue = [...next.get(from)!];
    while (queue.length) {
      const id = queue.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      queue.push(...next.get(id)!);
    }
    return seen;
  };
  const all = new Map(ids.map((id) => [id, reach(id)]));
  const done = new Set<string>();
  const out: string[][] = [];
  for (const id of ids) {
    if (done.has(id) || !all.get(id)!.has(id)) continue;
    const ring = ids.filter((x) => all.get(id)!.has(x) && all.get(x)!.has(id));
    ring.forEach((x) => done.add(x));
    const types = new Set(ring.map((x) => spec.steps[x]!.type));
    const counts = types.has("calc") || types.has("tag");
    if (!(counts && (types.has("branch") || types.has("choose")))) out.push(ring);
  }
  return out;
}
