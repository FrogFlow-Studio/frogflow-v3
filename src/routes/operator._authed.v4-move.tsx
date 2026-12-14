import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { v4MoveFn, v4MovePrepareFn, v4MoveSwitchFn } from "@/app/operator/v4-desk.functions";
import { Badge, Card, Empty, ErrorBox, PageTitle, useAction } from "@/app/ui";

/**
 * Переезд магазина v3 → v4 одной кнопкой (разбор 1.9, 1.10): копия, ИИ-продавец, опись,
 * предполёт и один отчёт. Магазин остаётся на v3. Переключение флага выключено, пока
 * Яков отдельно его не включит (`MOVE_SWITCH_ON`).
 */
export const Route = createFileRoute("/operator/_authed/v4-move")({
  loader: () => v4MoveFn(),
  component: V4MovePage,
});

type Prepared = Awaited<ReturnType<typeof v4MovePrepareFn>>;
type Switched = Awaited<ReturnType<typeof v4MoveSwitchFn>>;

const REFUSAL: Record<string, string> = {
  not_v2: "Магазин не на v3: переезд готовится только для магазинов v3.",
  already_v4: "Магазин уже на v4.",
  not_found: "Магазин не найден.",
  switch_off: "Переключение выключено. Флаг обслуживания отсюда не пишется.",
  not_ready: "Магазин не готов: сначала уберите то, что мешает.",
  open_orders_v4: "У магазина есть открытые заказы v4: откат подождёт их закрытия.",
  not_v4: "Магазин не на v4: возвращать нечего.",
};

function V4MovePage() {
  const view = Route.useLoaderData();
  const [result, setResult] = useState<{
    botId: string;
    prepared?: Prepared;
    switched?: Switched;
  }>();
  const prepare = useAction(v4MovePrepareFn);
  const doSwitch = useAction(v4MoveSwitchFn);

  return (
    <>
      <PageTitle
        title="Переезд"
        subtitle="«Подготовить» копирует каталог и покупателей в схему v4. Флаг не пишется. Кнопок переключения нет."
      />
      {!view.switchOn && (
        <p className="operator-band text-sm">
          {view.text} Кнопка ниже только копирует. Переключателя на этой странице нет.
        </p>
      )}
      <div className="mt-4">
        {view.shops.length === 0 ? (
          <Empty>Магазинов v3 и v4 нет.</Empty>
        ) : (
          <div className="operator-move-board">
            {view.shops.map((s) => (
              <article key={s.botId} className="operator-move-card">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold">{s.name}</h2>
                  <Badge tone={s.lane === "v4" ? "ok" : "neutral"}>
                    {s.lane === "v4" ? "v4" : "v3"}
                  </Badge>
                </div>
                {s.lane === "v4" ? (
                  <p className="text-xs text-muted">Уже на v4. Копировать нечего.</p>
                ) : null}
                {s.lane === "v2" && (
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={prepare.busy}
                    onClick={async () =>
                      setResult({
                        botId: s.botId,
                        prepared: (await prepare.run({ data: { botId: s.botId } })) as Prepared,
                      })
                    }
                  >
                    Подготовить
                  </button>
                )}
                {view.switchOn && (
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={doSwitch.busy}
                    onClick={async () =>
                      setResult({
                        botId: s.botId,
                        switched: (await doSwitch.run({
                          data: {
                            botId: s.botId,
                            action: s.lane === "v2" ? "switch" : "rollback",
                          },
                        })) as Switched,
                      })
                    }
                  >
                    {s.lane === "v2" ? "Переключить на v4" : "Вернуть на v3"}
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
        {prepare.error ? <ErrorBox error={prepare.error} /> : null}
        {doSwitch.error ? <ErrorBox error={doSwitch.error} /> : null}
      </div>
      {result?.prepared && <PreparedView prepared={result.prepared} switchOn={view.switchOn} />}
      {result?.switched && (
        <div className="mt-4">
          <Card title="Переключение">
            <p className="text-sm">
              {result.switched.ok
                ? `Магазин обслуживает ${result.switched.servedBy === "v4" ? "v4" : "v3"}.`
                : (REFUSAL[result.switched.reason] ?? result.switched.reason)}
            </p>
          </Card>
        </div>
      )}
    </>
  );
}

function PreparedView({ prepared, switchOn }: { prepared: Prepared; switchOn: boolean }) {
  if (!prepared.ok)
    return (
      <div className="mt-4">
        <Card title="Отчёт">
          <p className="text-sm">{REFUSAL[prepared.reason] ?? prepared.reason}</p>
        </Card>
      </div>
    );
  const r = prepared.report;
  return (
    <div className="mt-4">
      <Card
        title={
          switchOn
            ? r.ready
              ? "Отчёт: магазин готов к переключению"
              : "Отчёт: переключать рано"
            : "Отчёт: копия в v4"
        }
      >
        {!switchOn && (
          <p className="text-sm">
            «Подготовить» скопировало каталог и покупателей в схему v4. Флаг обслуживания не
            написан. Кнопок переключения нет.
          </p>
        )}
        {r.blockers.length > 0 && (
          <>
            <p className="mt-2 text-sm font-medium">
              {switchOn
                ? "Мешает"
                : "Замечено при копировании. Переключение выключено, флаг не написан."}
            </p>
            <ul className="text-sm">
              {r.blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </>
        )}
        <p className="mt-2 text-sm font-medium">Скопировано</p>
        <ul className="text-sm">
          {Object.entries(r.copied).map(([k, n]) => (
            <li key={k}>
              {k}: {n}
            </li>
          ))}
          <li>
            продавец: знаний {r.seller.knowledge}, товаров {r.seller.products}, историй{" "}
            {r.seller.histories}, блоков {r.seller.blocked}
          </li>
          <li>вторая опись: {r.carried}</li>
          {r.currency && <li>валюта: {r.currency}</li>}
        </ul>
        {r.check.length > 0 && (
          <>
            <p className="mt-2 text-sm font-medium">Проверить руками</p>
            <ul className="text-sm">
              {r.check.map((c, i) => (
                <li key={`${c.area}-${c.item}-${i}`}>
                  {c.area}: {c.item} — {c.reason}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}
