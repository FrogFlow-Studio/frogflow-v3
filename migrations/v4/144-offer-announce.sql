-- v4/144: «Позвать покупателей» и «Акция кончается завтра», как в v3 (этап 5: пара
-- крона v3 fulfillment-reminder:saleEnding, cron-parity; остаток 9.13).
--
-- В v3 (core/offers/announce, remind) продавец кнопкой рассылает акцию покупателям,
-- а за 36 ч до конца тем, кому рассылка дошла, уходит одно напоминание — днём
-- (10–20 ч) по поясу магазина и только если звали раньше, чем за 36 ч до конца.
-- В v4 акции были (132), а рассылки и напоминания — нет. Теперь:
--  * announce_limited_offer — «один раз» условием на announced_at, затем уведомление
--    offer_announce каждому не заблокированному покупателю (ключ
--    offer_announce:<акция>:<покупатель>). Звать можно только действующую акцию;
--  * queue_offer_reminders — в окне и днём, «один раз» условием на reminded_at,
--    уведомление offer_remind тем, кому offer_announce ушло (status sent).
-- Текст и кнопки — в notify.ts (4 языка). Денежные таблицы не меняются. Схема только v4.

alter table v4.limited_offers add column if not exists announced_at timestamptz;
alter table v4.limited_offers add column if not exists announced_count integer;
alter table v4.limited_offers add column if not exists reminded_at timestamptz;

-- Что сказать покупателю об акции: товар, скидка, конец, пояс магазина.
create or replace function v4.limited_offer_params(p_bot_id uuid, lo v4.limited_offers)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object('offer_id', lo.id, 'product_id', lo.product_id,
    'title', coalesce(lo.title, p.title), 'percent', lo.percent,
    'new_price_minor', lo.new_price_minor, 'currency', s.base_currency,
    'ends_at', lo.ends_at, 'tz', s.timezone)
    from v4.products p join v4.shops s on s.bot_id = p.bot_id
   where p.bot_id = p_bot_id and p.id = lo.product_id
$$;

-- Позвать покупателей: один раз на акцию. Возвращает, скольким поставлено.
create or replace function v4.announce_limited_offer(p_bot_id uuid, p_id uuid,
  p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  lo v4.limited_offers;
  params jsonb;
  r record;
  n integer := 0;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select * into lo from v4.limited_offers where bot_id = p_bot_id and id = p_id;
  if lo.id is null then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  if lo.stopped_at is not null or p_now < lo.starts_at or p_now >= lo.ends_at
     or (lo.qty_limit is not null and v4.limited_offer_sold(p_bot_id, lo.id) >= lo.qty_limit) then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  update v4.limited_offers set announced_at = p_now
   where bot_id = p_bot_id and id = p_id and announced_at is null;
  if not found then raise exception using errcode = 'P0001', message = 'v4:offer_announced'; end if;
  params := v4.limited_offer_params(p_bot_id, lo);
  for r in
    select b.id from v4.buyers b
     where b.bot_id = p_bot_id and v4.buyer_block(p_bot_id, b.id) is null
       and exists (select 1 from v4.buyer_channels c where c.bot_id = b.bot_id and c.buyer_id = b.id)
     order by b.created_at, b.id
  loop
    if v4.notify(p_bot_id, 'buyer', 'now', 'offer_announce',
         'offer_announce:' || lo.id::text || ':' || r.id::text, null, null,
         params || jsonb_build_object('buyer_id', r.id)) then
      n := n + 1;
    end if;
  end loop;
  update v4.limited_offers set announced_count = n where bot_id = p_bot_id and id = p_id;
  return n;
end $$;

-- «Кончается сегодня/завтра»: окно 36 ч до конца, днём по поясу магазина, одно на акцию.
create or replace function v4.queue_offer_reminders(p_bot_id uuid, p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  s v4.shops;
  local timestamp;
  lo v4.limited_offers;
  params jsonb;
  r record;
  n integer := 0;
begin
  select * into s from v4.shops where bot_id = p_bot_id;
  if s.bot_id is null then return 0; end if;
  local := p_now at time zone s.timezone;
  if extract(hour from local) < 10 or extract(hour from local) >= 20 then return 0; end if;
  for lo in
    select * from v4.limited_offers
     where bot_id = p_bot_id and stopped_at is null and reminded_at is null
       and announced_at is not null and announced_at <= ends_at - interval '36 hours'
       and p_now >= ends_at - interval '36 hours' and p_now < ends_at
     order by ends_at, id
  loop
    continue when lo.qty_limit is not null and v4.limited_offer_sold(p_bot_id, lo.id) >= lo.qty_limit;
    update v4.limited_offers set reminded_at = p_now
     where bot_id = p_bot_id and id = lo.id and reminded_at is null;
    continue when not found;
    params := v4.limited_offer_params(p_bot_id, lo) || jsonb_build_object('day',
      case when (lo.ends_at at time zone s.timezone)::date = local::date then 'today' else 'tomorrow' end);
    for r in
      select (x.params->>'buyer_id')::uuid as buyer_id from v4.notifications x
       where x.bot_id = p_bot_id and x.kind = 'offer_announce' and x.status = 'sent'
         and x.dedupe_key like 'offer_announce:' || lo.id::text || ':%'
       order by x.id
    loop
      continue when v4.buyer_block(p_bot_id, r.buyer_id) is not null;
      if v4.notify(p_bot_id, 'buyer', 'now', 'offer_remind',
           'offer_remind:' || lo.id::text || ':' || r.buyer_id::text, null, null,
           params || jsonb_build_object('buyer_id', r.buyer_id)) then
        n := n + 1;
      end if;
    end loop;
  end loop;
  return n;
end $$;

-- Список для панели (как в 132) + когда и скольких позвали.
create or replace function v4.limited_offers_list(p_bot_id uuid, p_now timestamptz default now())
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', lo.id, 'product_id', lo.product_id, 'product_title', p.title,
      'percent', lo.percent, 'new_price_minor', lo.new_price_minor,
      'base_price_minor', p.base_price_minor, 'currency', s.base_currency,
      'starts_at', lo.starts_at, 'ends_at', lo.ends_at, 'limit', lo.qty_limit,
      'sold', v4.limited_offer_sold(p_bot_id, lo.id), 'title', lo.title,
      'stopped_at', lo.stopped_at,
      'announced_at', lo.announced_at, 'announced_count', lo.announced_count,
      'reminded_at', lo.reminded_at,
      'live', lo.stopped_at is null and p_now >= lo.starts_at and p_now < lo.ends_at
              and (lo.qty_limit is null or v4.limited_offer_sold(p_bot_id, lo.id) < lo.qty_limit))
      order by lo.ends_at desc, lo.id), '[]'::jsonb)
    from v4.limited_offers lo
    join v4.products p on p.bot_id = lo.bot_id and p.id = lo.product_id
    join v4.shops s on s.bot_id = lo.bot_id
   where lo.bot_id = p_bot_id
     and coalesce(lo.stopped_at, lo.ends_at) >= p_now - interval '30 days'
$$;

revoke all on function v4.limited_offer_params(uuid, v4.limited_offers) from public, anon, authenticated;
revoke all on function v4.announce_limited_offer(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function v4.queue_offer_reminders(uuid, timestamptz) from public, anon, authenticated;
grant execute on function v4.limited_offer_params(uuid, v4.limited_offers) to service_role, tenant_bot;
grant execute on function v4.announce_limited_offer(uuid, uuid, timestamptz) to service_role, tenant_bot;
grant execute on function v4.queue_offer_reminders(uuid, timestamptz) to service_role;

select v4.bump_schema(144);

-- Проверка (должно вернуть 144 и 3):
-- select v4.schema_version();
-- select count(*) from information_schema.columns where table_schema = 'v4'
--   and table_name = 'limited_offers' and column_name in ('announced_at', 'announced_count', 'reminded_at');
