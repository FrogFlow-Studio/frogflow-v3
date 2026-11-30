-- v4/054: находки ночной проверки 30.11. Схема только v4.
--
-- 1. nudge_offers (048): окно ответа Instagram/WhatsApp проверялось в цикле после
--    limit 50. Предложения с закрытым окном (почти весь Direct после 24 ч) стояли
--    наверху выборки до истечения и вытесняли Telegram. Теперь окно — в where до limit.
-- 2. Происхождение предложения (offers.origin): buyer — выбрал сам покупатель
--    (бот, ИИ-продавец), funnel — карточка воронки или рассылки. Напоминание о
--    брошенной корзине — только о выборе самого покупателя: иначе через N часов
--    всем получателям рассылки ушло бы «Вы выбрали: …» без «да» продавца.
-- 3. claim_funnel_waits (037): помечал done все подошедшие паузы разом, а крон
--    шлёт по одной. Теперь пачка (limit), аренда как у claim_jobs и один раз:
--    max_attempts = attempts, поэтому истёкшая аренда (могло уйти) не повторяется.
--    finish_funnel_wait — отправлено/пропущено; release_funnel_wait — вернуть
--    невзятое в очередь, когда кончился бюджет времени.
-- 4. drop_pay_link: снять ссылку на оплату, если шлюз ссылку не дал. Иначе
--    строка pay_links сутки держала отмену заказа и промокод.

alter table v4.offers add column if not exists origin text not null default 'buyer'
  check (origin in ('buyer', 'funnel'));

drop function if exists v4.create_offer(uuid, uuid, uuid[], text, timestamptz);
create or replace function v4.create_offer(
  p_bot_id uuid, p_buyer_id uuid, p_product_ids uuid[], p_mode text default 'live',
  p_now timestamptz default now(), p_origin text default 'buyer'
) returns jsonb language plpgsql as $$
declare
  ctry text;
  cur text;
  prices bigint[];
  oid text;
  tries integer := 0;
begin
  if coalesce(cardinality(p_product_ids), 0) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:empty_order';
  end if;
  if cardinality(p_product_ids) > 10 then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  if p_origin is null or p_origin not in ('buyer', 'funnel') then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  if exists (select 1 from unnest(p_product_ids) u(id)
             where v4.product_details(p_bot_id, u.id, null) is null) then
    raise exception using errcode = 'P0001', message = 'v4:product_unavailable';
  end if;
  if exists (select 1 from unnest(p_product_ids) u(id)
             where exists (select 1 from v4.products c where c.parent_id = u.id and c.status = 'active')) then
    raise exception using errcode = 'P0001', message = 'v4:choose_variant';
  end if;
  select country into ctry from v4.buyers where bot_id = p_bot_id and id = p_buyer_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  select q.currency into cur from v4.quote(p_bot_id, p_product_ids, ctry) q;
  select array_agg(v4.price_minor(p_bot_id, u.id, cur) order by u.i) into prices
  from unnest(p_product_ids) with ordinality u(id, i);
  loop
    oid := v4.offer_code();
    begin
      insert into v4.offers (id, bot_id, buyer_id, product_ids, currency, prices_minor, total_minor, mode,
                             expires_at, created_at, origin)
      values (oid, p_bot_id, p_buyer_id, p_product_ids, cur, prices,
              (select sum(x) from unnest(prices) x), p_mode, p_now + interval '72 hours', p_now, p_origin);
      exit;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 5 then raise; end if;
    end;
  end loop;
  return jsonb_build_object(
    'offer_id', oid, 'currency', cur, 'total_minor', (select sum(x) from unnest(prices) x),
    'items', (select jsonb_agg(jsonb_build_object('product_id', u.id,
                'title', v4.product_details(p_bot_id, u.id, null) ->> 'title', 'amount_minor', prices[u.i])
              order by u.i)
              from unnest(p_product_ids) with ordinality u(id, i)));
end $$;

revoke all on function v4.create_offer(uuid, uuid, uuid[], text, timestamptz, text)
  from public, anon, authenticated;
grant execute on function v4.create_offer(uuid, uuid, uuid[], text, timestamptz, text)
  to service_role, tenant_bot;

create or replace function v4.nudge_offers(
  p_bot_id uuid, p_after_hours integer, p_now timestamptz default now()
) returns integer language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  f record;
  n integer := 0;
begin
  if coalesce(p_after_hours, 0) < 1 then return 0; end if;
  for f in
    select x.id, x.buyer_id, x.product_ids, x.prices_minor, x.total_minor, x.currency
    from (
      select distinct on (o.buyer_id) o.*
      from v4.offers o
      where o.bot_id = p_bot_id and o.mode = 'live'
      order by o.buyer_id, o.created_at desc, o.id desc
    ) x
    cross join lateral (select v4.buyer_address(p_bot_id, x.buyer_id) as addr) a
    where x.order_id is null and x.nudged_at is null
      and x.origin = 'buyer'
      and x.expires_at > p_now
      and x.created_at <= p_now - make_interval(hours => least(p_after_hours, 71))
      and a.addr is not null
      and v4.reply_window_open(p_bot_id, a.addr ->> 'channel', a.addr ->> 'external_id', p_now)
      and not exists (select 1 from v4.orders r
                      where r.bot_id = p_bot_id and r.buyer_id = x.buyer_id
                        and r.created_at >= x.created_at)
      and not exists (select 1 from v4.offers y
                      where y.bot_id = p_bot_id and y.buyer_id = x.buyer_id
                        and y.nudged_at > p_now - interval '7 days')
    order by x.created_at, x.id
    limit 50
  loop
    update v4.offers set nudged_at = p_now where id = f.id and nudged_at is null;
    continue when not found;
    if v4.notify(p_bot_id, 'buyer', 'now', 'cart_nudge', 'cart_nudge:' || f.id, null, null,
         jsonb_build_object(
           'buyer_id', f.buyer_id,
           'offer_id', f.id,
           'titles', (select jsonb_agg(p.title order by u.i)
                        from unnest(f.product_ids) with ordinality u(id, i)
                        join v4.products p on p.bot_id = p_bot_id and p.id = u.id),
           'total_minor', f.total_minor,
           'currency', f.currency)) then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

revoke all on function v4.nudge_offers(uuid, integer, timestamptz) from public, anon, authenticated, tenant_bot;
grant execute on function v4.nudge_offers(uuid, integer, timestamptz) to service_role;

drop function if exists v4.claim_funnel_waits(uuid[], timestamptz);
create or replace function v4.claim_funnel_waits(
  p_bot_ids uuid[], p_now timestamptz default now(), p_limit integer default 20
) returns table (id bigint, bot_id uuid, payload jsonb)
language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  -- Истёкшая аренда: карточка могла уйти — не повторяем.
  update v4.jobs j set status = 'failed', last_error = 'аренда истекла', lease_until = null, done_at = p_now
   where j.kind = 'funnel_wait' and j.status = 'running' and j.lease_until < p_now;
  return query
  update v4.jobs j
     set status = 'running', attempts = j.attempts + 1, max_attempts = least(j.attempts + 1, 10),
         lease_until = p_now + interval '2 minutes'
   where j.id in (
     select q.id from v4.jobs q
      where q.kind = 'funnel_wait' and q.status = 'queued' and q.run_at <= p_now
        and q.bot_id = any(p_bot_ids)
      order by q.run_at, q.id
      limit greatest(coalesce(p_limit, 20), 1)
      for update skip locked)
  returning j.id, j.bot_id, j.payload;
end $$;

create or replace function v4.finish_funnel_wait(p_id bigint, p_now timestamptz default now())
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  update v4.jobs set status = 'done', done_at = p_now, lease_until = null
   where id = p_id and kind = 'funnel_wait' and status = 'running';
  return found;
end $$;

create or replace function v4.release_funnel_wait(p_id bigint)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  update v4.jobs set status = 'queued', lease_until = null, attempts = greatest(attempts - 1, 0)
   where id = p_id and kind = 'funnel_wait' and status = 'running';
  return found;
end $$;

revoke all on function v4.claim_funnel_waits(uuid[], timestamptz, integer),
  v4.finish_funnel_wait(bigint, timestamptz), v4.release_funnel_wait(bigint)
  from public, anon, authenticated, tenant_bot;
grant execute on function v4.claim_funnel_waits(uuid[], timestamptz, integer),
  v4.finish_funnel_wait(bigint, timestamptz), v4.release_funnel_wait(bigint)
  to service_role;

create or replace function v4.drop_pay_link(p_bot_id uuid, p_link_id uuid)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  delete from v4.pay_links where id = p_link_id and bot_id = p_bot_id;
  return found;
end $$;

revoke all on function v4.drop_pay_link(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.drop_pay_link(uuid, uuid) to service_role, tenant_bot;

-- Проверка (должна вернуть 1 и 5):
-- select (select count(*) from information_schema.columns
--          where table_schema = 'v4' and table_name = 'offers' and column_name = 'origin') as origin,
--        (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--          where n.nspname = 'v4' and p.proname in ('create_offer', 'claim_funnel_waits',
--            'finish_funnel_wait', 'release_funnel_wait', 'drop_pay_link')) as fns;
