-- Стол оператора: шесть сигналов и две суммы книги. Только чтение.
-- Схема v4. public не трогаем. Файлы 001–033 не меняем.
-- Флаг обслуживания отсюда не пишется.

create or replace function v4.operator_desk(p_now timestamptz default now())
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'unbooked', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id, 'bot_id', c.bot_id, 'order_id', c.order_id, 'order_no', o.no)
        order by c.created_at, c.id)
      from v4.cases c
      left join v4.orders o on o.bot_id = c.bot_id and o.id = c.order_id
      where c.status = 'open' and c.kind = 'payment_on_closed'), '[]'::jsonb),
    'silence', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'bot_id', c.bot_id, 'buyer_id', c.buyer_id)
        order by c.created_at, c.id)
      from v4.cases c
      where c.status = 'open' and c.kind = 'handoff' and c.dedupe_key like 'unanswered:%'
        and c.created_at <= p_now), '[]'::jsonb),
    'wallet_empty', coalesce((
      select jsonb_agg(jsonb_build_object('bot_id', w.bot_id, 'balance_micro_usd', w.balance_micro_usd)
        order by w.bot_id)
      from v4.ai_wallet w
      where w.balance_micro_usd = 0), '[]'::jsonb),
    'channel', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'bot_id', c.bot_id)
        order by c.created_at, c.id)
      from v4.cases c
      where c.status = 'open' and c.kind = 'channel_down'), '[]'::jsonb),
    'preflight', coalesce((
      select jsonb_agg(jsonb_build_object(
          'bot_id', s.bot_id, 'blockers', v4.shop_preflight(s.bot_id)->'blockers')
        order by s.bot_id)
      from v4.shops s
      where jsonb_array_length(coalesce(v4.shop_preflight(s.bot_id)->'blockers', '[]'::jsonb)) > 0
    ), '[]'::jsonb),
    'delivery', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'bot_id', c.bot_id, 'order_no', o.no)
        order by c.created_at, c.id)
      from v4.cases c
      left join v4.orders o on o.bot_id = c.bot_id and o.id = c.order_id
      where c.status = 'open' and c.kind = 'delivery_failed'), '[]'::jsonb),
    'billing_minor', coalesce((
      select sum(l.amount_minor) from v4.ledger l where l.book = 'billing' and l.kind = 'payment'), 0),
    'sales_minor', coalesce((
      select sum(l.amount_minor) from v4.ledger l where l.book = 'sales' and l.kind = 'payment'), 0),
    'confirmed_invoices', (select count(*) from v4.invoices where status = 'confirmed'),
    'unpaid_invoices', (
      select count(*) from v4.invoices i
      where i.status = 'confirmed'
        and not exists (
          select 1 from v4.ledger l
          where l.invoice_id = i.id and l.book = 'billing' and l.kind = 'payment')))
$$;

revoke all on function v4.operator_desk(timestamptz) from public, anon, authenticated, tenant_bot;
grant execute on function v4.operator_desk(timestamptz) to service_role;

-- Проверка (должна вернуть функцию):
-- select count(*) from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'operator_desk';
