import { createContext, useContext, useState, type ReactNode } from "react";

/** Поиск и якорь раскрывают свёрнутый раздел: иначе его не найти. */
const Ctx = createContext({ query: "", hash: "", offLabel: "" });

export function FoldProvider({
  query,
  hash,
  offLabel,
  children,
}: {
  query: string;
  hash: string;
  offLabel: string;
  children: ReactNode;
}) {
  return <Ctx.Provider value={{ query, hash, offLabel }}>{children}</Ctx.Provider>;
}

/**
 * Выключенный раздел свёрнут под своим названием. Он остаётся в своей теме,
 * а не прячется за другой подписью меню.
 */
export function Fold({
  id,
  off,
  title,
  children,
}: {
  id: string;
  off: boolean;
  title: string;
  children: ReactNode;
}) {
  const { query, hash, offLabel } = useContext(Ctx);
  const [open, setOpen] = useState(false);
  const pinned = decodeURIComponent(hash.replace(/^#/, "")) === id;
  if (!off || open || Boolean(query.trim()) || pinned) return children;
  return (
    <button
      type="button"
      className="card flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      aria-expanded={false}
      onClick={() => setOpen(true)}
    >
      <span className="text-sm font-semibold">{title}</span>
      <span className="text-xs text-muted">{offLabel}</span>
    </button>
  );
}
