-- v4/145: «Похожие материалы», как в v3 (этап 5: пара крона v3
-- fulfillment-reminder:similar, cron-parity).
--
-- В v3 (core/similar, модуль winback) через N дней после покупки покупателю — текст
-- продавца ({name}) и до трёх товаров кнопками: из тех же категорий, которых он ещё
-- не брал и что есть в наличии. Днём (10–20 ч), один раз на заказ, до 50 за проход,
-- заказы старше N + 3 дней не догоняются; у покупателя — только самый новый заказ.
-- В v4 категорий нет, поэтому «похожие» — связи «С этим берут» (064) товаров заказа.
-- Теперь:
--  * v4.similar_materials — настройка магазина (вкл., дней 1–60, текст);
--  * queue_similar — уведомление similar с товарами; «один раз» — ключ similar:<заказ>.
-- Денежные таблицы не меняются. Схема только v4.

create table if not exists v4.similar_materials (
  bot_id uuid primary key references v4.shops (bot_id),
  enabled boolean not null default false,
  days integer not null default 7 check (days between 1 and 60),
  text text not null check (length(btrim(text)) between 1 and 1000),
  updated_at timestamptz not null default now()
);
alter table v4.similar_materials enable row level security;
drop policy if exists tenant_isolation on v4.similar_materials;
create policy tenant_isolation on v4.similar_materials for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.similar_materials from public, anon, authenticated, tenant_bot;
grant select on v4.similar_materials to service_role, tenant_bot;

create or replace function v4.set_similar_materials(
  p_bot_id uuid, p_enabled boolean, p_days integer, p_text text
) returns jsonb language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  g v4.similar_materials;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if not exists (select 1 from v4.shops where bot_id = p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:shop_not_found';
  end if;
  if length(btrim(coalesce(p_text, ''))) not between 1 and 1000
     or p_days is null or p_days not between 1 and 60 then
    raise exception using errcode = 'P0001', message = 'v4:similar_bad';
  end if;
  insert into v4.similar_materials (bot_id, enabled, days, text)
    values (p_bot_id, coalesce(p_enabled, false), p_days, btrim(p_text))
  on conflict (bot_id) do update set enabled = excluded.enabled, days = excluded.days,
    text = excluded.text, updated_at = now()
  returning * into g;
  return to_jsonb(g) - 'bot_id';
end $$;

create or replace function v4.similar_materials_settings(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select to_jsonb(g) - 'bot_id' from v4.similar_materials g where g.bot_id = p_bot_id
$$;

create or replace function v4.queue_similar(p_bot_id uuid, p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  s v4.shops;
  g v4.similar_materials;
  h integer;
  r record;
  picks jsonb;
  body text;
  n integer := 0;
begin
  select * into g from v4.similar_materials where bot_id = p_bot_id;
  if g.bot_id is null or not g.enabled then return 0; end if;
  select * into s from v4.shops where bot_id = p_bot_id;
  if s.bot_id is null then return 0; end if;
  h := extract(hour from (p_now at time zone s.timezone))::integer;
  if h < 10 or h >= 20 then return 0; end if;
  for r in
    with done as (
      select o.id as order_id, o.buyer_id, max(e.created_at) as fulfilled_at
        from v4.orders o
        join v4.order_events e on e.bot_id = o.bot_id and e.order_id = o.id and e.kind = 'fulfilled'
       where o.bot_id = p_bot_id and o.status = 'fulfilled' and not o.is_test
       group by o.id, o.buyer_id
    ),
    due as (
      -- Самый новый выданный заказ покупателя в окне [N + 3; N] дней.
      select distinct on (d.buyer_id) d.order_id, d.buyer_id, d.fulfilled_at
        from done d
       where d.fulfilled_at <= p_now - make_interval(days => g.days)
         and d.fulfilled_at >= p_now - make_interval(days => g.days + 3)
       order by d.buyer_id, d.fulfilled_at desc, d.order_id desc
    )
    select due.*, b.name from due join v4.buyers b on b.bot_id = p_bot_id and b.id = due.buyer_id
     where v4.buyer_block(p_bot_id, due.buyer_id) is null
       -- Заказ новее (ещё не созревший) — напишем по нему, когда придёт срок.
       and not exists (select 1 from done d2 where d2.buyer_id = due.buyer_id
                         and d2.fulfilled_at > due.fulfilled_at)
       and not exists (select 1 from v4.notifications x where x.bot_id = p_bot_id
                         and x.dedupe_key = 'similar:' || due.order_id::text)
     order by due.fulfilled_at, due.order_id
  loop
    exit when n >= 50;
    select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'title', q.title) order by q.pos, q.id), '[]')
      into picks
      from (
        select distinct on (p.id) p.id, p.title, l.position as pos
          from v4.order_items oi
          join v4.product_links l on l.bot_id = oi.bot_id
               and l.product_id = coalesce((select pp.parent_id from v4.products pp
                                             where pp.bot_id = oi.bot_id and pp.id = oi.product_id), oi.product_id)
          join v4.products p on p.bot_id = l.bot_id and p.id = l.related_id
         where oi.bot_id = p_bot_id and oi.order_id = r.order_id
           and p.status = 'active' and p.parent_id is null
           and (not p.track_stock or v4.stock_on_hand(p_bot_id, p.id) > 0)
           and not exists (
             select 1 from v4.order_items bi
               join v4.orders bo on bo.bot_id = bi.bot_id and bo.id = bi.order_id
               join v4.products bp on bp.bot_id = bi.bot_id and bp.id = bi.product_id
              where bo.bot_id = p_bot_id and bo.buyer_id = r.buyer_id
                and bo.status not in ('cancelled', 'expired')
                and (bp.id = p.id or bp.parent_id = p.id))
         order by p.id, l.position
      ) q;
    -- Ничего не подобралось — не пишем (как в v3).
    continue when jsonb_array_length(picks) = 0;
    picks := (select jsonb_agg(x) from (select x from jsonb_array_elements(picks) x limit 3) t);
    body := btrim(replace(g.text, '{name}', coalesce(nullif(btrim(r.name), ''), '{hello}')));
    if v4.notify(p_bot_id, 'buyer', 'now', 'similar', 'similar:' || r.order_id::text, null, r.order_id,
         jsonb_build_object('buyer_id', r.buyer_id, 'text', body, 'products', picks)) then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

revoke all on function v4.set_similar_materials(uuid, boolean, integer, text) from public, anon, authenticated;
revoke all on function v4.similar_materials_settings(uuid) from public, anon, authenticated;
revoke all on function v4.queue_similar(uuid, timestamptz) from public, anon, authenticated;
grant execute on function v4.set_similar_materials(uuid, boolean, integer, text) to service_role, tenant_bot;
grant execute on function v4.similar_materials_settings(uuid) to service_role, tenant_bot;
grant execute on function v4.queue_similar(uuid, timestamptz) to service_role;

select v4.bump_schema(145);

-- Проверка (должно вернуть 145 и 3):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname in ('set_similar_materials', 'similar_materials_settings', 'queue_similar');
