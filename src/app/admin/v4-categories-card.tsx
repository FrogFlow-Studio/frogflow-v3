import { useEffect, useState } from "react";
import {
  v4CategoriesFn,
  v4DeleteCategoryFn,
  v4SaveCategoryFn,
  v4SetCategoryProductsFn,
} from "@/app/admin/v4-categories.functions";
import { Card, ErrorBox, useAction } from "@/app/ui";
import { panelT } from "@/v4/screens/panel-texts";
import type { SellerLang } from "@/v4/screens/screens";

type View = NonNullable<Awaited<ReturnType<typeof v4CategoriesFn>>>;
type Cat = View["categories"][number];

/** Дерево разделов: родитель перед детьми, глубина — для отступа. */
function tree(cats: Cat[]): Array<{ c: Cat; depth: number }> {
  const ids = new Set(cats.map((c) => c.id));
  const kids = new Map<string | null, Cat[]>();
  for (const c of cats) {
    const k = c.parentId && ids.has(c.parentId) ? c.parentId : null;
    kids.set(k, [...(kids.get(k) ?? []), c]);
  }
  const out: Array<{ c: Cat; depth: number }> = [];
  const walk = (at: string | null, depth: number, seen: Set<string>) => {
    for (const c of kids.get(at) ?? []) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      out.push({ c, depth });
      walk(c.id, depth + 1, seen);
    }
  };
  walk(null, 0, new Set());
  return out;
}

/**
 * Разделы каталога v4 (153): добавить, переименовать, скрыть, порядок, удалить
 * (товары и подразделы поднимаются выше) и отметить товары раздела.
 */
export function V4CategoriesCard({ lang, editable }: { lang: SellerLang; editable: boolean }) {
  const t = panelT(lang);
  const [view, setView] = useState<View | null>(null);
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const [picked, setPicked] = useState("");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const reload = async () => {
    const v = await v4CategoriesFn();
    setView(v);
    return v;
  };
  useEffect(() => {
    void reload().catch(() => {});
  }, []);
  const pick = (id: string, v: View | null = view) => {
    setPicked(id);
    setNote("");
    setChosen(new Set(v?.categories.find((c) => c.id === id)?.productIds ?? []));
  };
  const add = useAction(async () => {
    const r = await v4SaveCategoryFn({ data: { name, parentId: parent || null } });
    if (!r.ok) throw new Error(r.code);
    setName("");
    await reload();
  });
  const act = useAction(async (run: () => Promise<unknown>) => {
    await run();
    const v = await reload();
    if (picked) pick(picked, v);
  });
  // Ошибку показывает ErrorBox: отказ из run не должен уйти необработанным.
  const go = (run: () => Promise<unknown>) => void act.run(run).catch(() => {});
  const saveProducts = useAction(async () => {
    const r = await v4SetCategoryProductsFn({
      data: { categoryId: picked, productIds: [...chosen] },
    });
    if (!r.ok) throw new Error(r.code);
    const v = await reload();
    pick(picked, v);
    setNote(t("catsSaved"));
  });
  if (!view) return null;
  const rows = tree(view.categories);
  const siblings = (c: Cat) =>
    view.categories
      .filter((x) => (x.parentId ?? null) === (c.parentId ?? null))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const swap = (c: Cat, dir: -1 | 1) => {
    const list = siblings(c);
    const i = list.findIndex((x) => x.id === c.id);
    const other = list[i + dir];
    if (!other) return;
    // Порядок номерами по месту: равные sort_order не мешают обмену.
    const order = list.map((x) => x.id);
    order[i] = other.id;
    order[i + dir] = c.id;
    go(async () => {
      for (const [n, id] of order.entries()) {
        const x = list.find((y) => y.id === id)!;
        if (x.sortOrder !== n)
          await v4SaveCategoryFn({
            data: { id, name: x.name, parentId: x.parentId, sortOrder: n },
          });
      }
    });
  };
  return (
    <Card title={t("catsTitle")} className="mt-4">
      <p className="mb-2 text-sm text-muted">{t("catsHint")}</p>
      <ErrorBox error={add.error ?? act.error ?? saveProducts.error} />
      {rows.length === 0 ? (
        <p className="text-sm">{t("catsEmpty")}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {rows.map(({ c, depth }) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center gap-2"
              style={{ paddingLeft: depth * 16 }}
            >
              <span>
                📁 {c.name} · {c.productIds.length}
                {c.visible ? "" : ` · ${t("catsHidden")}`}
              </span>
              {editable ? (
                <>
                  <button type="button" className="btn-secondary" onClick={() => swap(c, -1)}>
                    ↑
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => swap(c, 1)}>
                    ↓
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      const n = prompt(t("catsRename"), c.name)?.trim();
                      if (n && n !== c.name)
                        go(() =>
                          v4SaveCategoryFn({ data: { id: c.id, name: n, parentId: c.parentId } }),
                        );
                    }}
                  >
                    {t("catsRename")}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() =>
                      go(() =>
                        v4SaveCategoryFn({
                          data: {
                            id: c.id,
                            name: c.name,
                            parentId: c.parentId,
                            visible: !c.visible,
                          },
                        }),
                      )
                    }
                  >
                    {c.visible ? t("catsHide") : t("catsShow")}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      if (confirm(t("catsDeleteConfirm")))
                        go(async () => {
                          await v4DeleteCategoryFn({ data: { id: c.id } });
                          if (picked === c.id) setPicked("");
                        });
                    }}
                  >
                    {t("catsDelete")}
                  </button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {editable ? (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) void add.run().catch(() => {});
          }}
        >
          <input
            className="input"
            placeholder={t("catsName")}
            aria-label={t("catsName")}
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
          <select
            className="input"
            aria-label={t("catsInside")}
            value={parent}
            onChange={(e) => setParent(e.target.value)}
          >
            <option value="">{t("catsTop")}</option>
            {rows.map(({ c, depth }) => (
              <option key={c.id} value={c.id}>
                {"— ".repeat(depth)}
                {c.name}
              </option>
            ))}
          </select>
          <button type="submit" className="btn-primary" disabled={add.busy || !name.trim()}>
            {t("catsAdd")}
          </button>
        </form>
      ) : null}
      {editable && rows.length > 0 ? (
        <div className="mt-4">
          <h3 className="mb-1 text-sm font-semibold">{t("catsProducts")}</h3>
          <select
            className="input mb-2"
            aria-label={t("catsPick")}
            value={picked}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">{t("catsPick")}</option>
            {rows.map(({ c, depth }) => (
              <option key={c.id} value={c.id}>
                {"— ".repeat(depth)}
                {c.name}
              </option>
            ))}
          </select>
          {picked ? (
            <>
              <ul className="max-h-64 space-y-1 overflow-auto text-sm">
                {view.products.map((p) => (
                  <li key={p.id}>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={chosen.has(p.id)}
                        onChange={(e) => {
                          const next = new Set(chosen);
                          if (e.target.checked) next.add(p.id);
                          else next.delete(p.id);
                          setChosen(next);
                          setNote("");
                        }}
                      />
                      {p.title}
                      {p.archived ? ` · ${t("catsHidden")}` : ""}
                    </label>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="btn-primary mt-2"
                disabled={saveProducts.busy}
                onClick={() => void saveProducts.run().catch(() => {})}
              >
                {t("save")}
              </button>
              {note ? <span className="ml-2 text-sm text-muted">{note}</span> : null}
            </>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
