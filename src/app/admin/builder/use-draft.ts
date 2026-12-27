import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { saveBuilderFn } from "@/app/admin/builder.functions";
import { diffSpec } from "@/core/builder/build/edit";
import { record, redo, startHistory, undo, type History } from "@/core/builder/build/history";
import { hardIssues } from "@/core/builder/build/issues";
import { dropOrphans } from "@/core/builder/build/notes";
import type { BotSpec } from "@/core/builder/spec";
import type { DraftView, Screen } from "./shared";

/** Пауза после последней правки, за которой идёт сохранение. */
const SAVE_MS = 1500;
/** Связь пропала: пробуем снова, всё реже. */
const RETRY_MS = [3000, 10_000, 30_000];

export type SaveState = "saved" | "waiting" | "saving" | "offline" | "invalid";

const same = (a: BotSpec, b: BotSpec) => Object.keys(diffSpec(a, b)).length === 0;
const read = (spec: string) => JSON.parse(spec) as BotSpec;

/** Несохранённая схема в браузере: переживает закрытую вкладку и пропавшую связь. */
const box = (id: string) => `ff-builder:${id}`;
function kept(id: string): { hash: string; spec: BotSpec } | null {
  try {
    const v = JSON.parse(localStorage.getItem(box(id)) ?? "null") as {
      hash: string;
      spec: BotSpec;
    } | null;
    return v?.spec?.steps && v.spec.bot ? v : null;
  } catch {
    return null;
  }
}
function keep(id: string, v: { hash: string; spec: BotSpec } | null): void {
  try {
    if (v) localStorage.setItem(box(id), JSON.stringify(v));
    else localStorage.removeItem(box(id));
  } catch {
    // Память браузера закрыта или полна: правка всё равно уйдёт на сервер через секунду.
  }
}

/**
 * Черновик на экране: история правок и сохранение само собой. origin — что лежит на сервере;
 * правки уходят разницей с ним. Ответ на своё сохранение местных правок не трогает, чужое
 * изменение показываем, а свои несохранённые правки предлагаем вернуть.
 */
export function useDraft(draft: DraftView, s: Screen) {
  const [origin, setOrigin] = useState(() => ({
    hash: draft.hash!,
    rev: draft.rev,
    spec: read(draft.spec!),
  }));
  const [history, setHistory] = useState<History>(() => startHistory(origin.spec));
  const [phase, setPhase] = useState<"idle" | "saving" | "offline">("idle");
  const [tries, setTries] = useState(0);
  /** Растёт, когда схема сменилась не вводом в поле: поля на экране перечитывают значения. */
  const [epoch, setEpoch] = useState(0);
  const [lost, setLost] = useState<BotSpec | null>(null);
  const [refused, setRefused] = useState<Array<{ code: string; path: string }>>([]);
  const sent = useRef<BotSpec | null>(null);
  const local = history.now;
  const now = useRef(local);
  now.current = local;
  const known = useRef(origin);
  known.current = origin;

  const dirty = useMemo(() => !same(origin.spec, local), [origin, local]);
  const late = useDeferredValue(local);
  const issues = useMemo(() => hardIssues(late), [late]);

  // Вкладку закрыли раньше, чем правка сохранилась: возвращаем её.
  useEffect(() => {
    const was = kept(draft.id);
    if (!was || same(known.current.spec, was.spec)) return;
    if (was.hash === known.current.hash) {
      setHistory((h) => record(h, was.spec, Date.now()));
      setEpoch((n) => n + 1);
    } else setLost(was.spec);
  }, [draft.id]);

  // Сервер прислал описание: своё сохранение, правку ИИ, отмену или правку из другой вкладки.
  useEffect(() => {
    const { rev } = draft;
    const hash = draft.hash!;
    // Запоздавший ответ: после него черновик уже меняли.
    if (rev <= known.current.rev) return;
    if (hash === known.current.hash) {
      setOrigin((o) => ({ ...o, rev }));
      return;
    }
    const spec = read(draft.spec!);
    if (sent.current && same(spec, sent.current)) {
      // Ответ на сохранение потерялся, но само оно дошло.
      setOrigin({ hash, rev, spec });
      return;
    }
    if (!same(known.current.spec, now.current) && !same(spec, now.current)) setLost(now.current);
    setOrigin({ hash, rev, spec });
    setHistory(startHistory(spec));
    setRefused([]);
    setEpoch((n) => n + 1);
  }, [draft]);

  useEffect(() => {
    keep(draft.id, dirty ? { hash: origin.hash, spec: local } : null);
  }, [draft.id, dirty, origin.hash, local]);

  const { refresh } = s;
  const save = useCallback(async () => {
    const spec = now.current;
    const base = known.current;
    setPhase("saving");
    sent.current = spec;
    try {
      const r = await saveBuilderFn({
        data: {
          draftId: draft.id,
          base: base.hash,
          patch: JSON.stringify(diffSpec(base.spec, spec)),
        },
      });
      setRefused(r.result === "invalid" ? r.issues : []);
      if (r.result === "ok" || r.result === "nothing") {
        setOrigin({ hash: r.hash, rev: r.rev, spec });
        setTries(0);
      } else if (r.result === "busy") setTries((n) => n + 1);
      setPhase(r.result === "busy" ? "offline" : "idle");
      if (r.result !== "busy") await refresh();
    } catch {
      setPhase("offline");
      setTries((n) => n + 1);
    }
  }, [draft.id, refresh]);

  const ready = dirty && phase !== "saving" && late === local && !issues.length && !refused.length;
  useEffect(() => {
    if (!ready) return;
    const wait = phase === "offline" ? RETRY_MS[Math.min(tries, RETRY_MS.length) - 1]! : SAVE_MS;
    const timer = setTimeout(() => void save(), wait);
    return () => clearTimeout(timer);
  }, [ready, phase, tries, save, local]);

  const state: SaveState = !dirty
    ? "saved"
    : phase === "saving"
      ? "saving"
      : issues.length || refused.length
        ? "invalid"
        : phase === "offline"
          ? "offline"
          : "waiting";
  const move = (f: (h: History) => History) => {
    setRefused([]);
    setHistory(f);
  };
  const jump = (f: (h: History) => History) => {
    move(f);
    setEpoch((n) => n + 1);
  };
  return {
    local,
    /** Что сохранено на сервере: его и запускают. */
    stored: origin.spec,
    epoch,
    dirty,
    state,
    issues: issues.length ? issues : refused,
    change: (next: BotSpec) => move((h) => record(h, dropOrphans(next), Date.now())),
    /** Правка поверх того, что на экране сейчас: пока ИИ думал, владелец мог печатать дальше. */
    update: (make: (spec: BotSpec) => BotSpec) =>
      jump((h) => record(h, dropOrphans(make(h.now)), Date.now())),
    undo: history.past.length ? () => jump(undo) : null,
    redo: history.future.length ? () => jump(redo) : null,
    saveNow: () => void save(),
    lost: lost && !same(lost, local) ? lost : null,
    takeLost: (yes: boolean) => {
      if (yes && lost) jump((h) => record(h, lost, Date.now()));
      setLost(null);
    },
  };
}
