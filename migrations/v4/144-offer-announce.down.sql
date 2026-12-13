-- Откат 144: «Позвать покупателей» и напоминание об акции. Поставленные уведомления остаются.
drop function if exists v4.queue_offer_reminders(uuid, timestamptz);
drop function if exists v4.announce_limited_offer(uuid, uuid, timestamptz);
drop function if exists v4.limited_offer_params(uuid, v4.limited_offers);
-- Список для панели: действующие и будущие, плюс закончившиеся за 30 дней.
create or replace function v4.limited_offers_list(p_bot_id uuid, p_now timestamptz default now())
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', lo.id, 'product_id', lo.product_id, 'product_title', p.title,
      'percent', lo.percent, 'new_price_minor', lo.new_price_minor,
      'base_price_minor', p.base_price_minor, 'currency', s.base_currency,
      'starts_at', lo.starts_at, 'ends_at', lo.ends_at, 'limit', lo.qty_limit,
      'sold', v4.limited_offer_sold(p_bot_id, lo.id), 'title', lo.title,
      'stopped_at', lo.stopped_at,
      'live', lo.stopped_at is null and p_now >= lo.starts_at and p_now < lo.ends_at
              and (lo.qty_limit is null or v4.limited_offer_sold(p_bot_id, lo.id) < lo.qty_limit))
      order by lo.ends_at desc, lo.id), '[]'::jsonb)
    from v4.limited_offers lo
    join v4.products p on p.bot_id = lo.bot_id and p.id = lo.product_id
    join v4.shops s on s.bot_id = lo.bot_id
   where lo.bot_id = p_bot_id
     and coalesce(lo.stopped_at, lo.ends_at) >= p_now - interval '30 days'
$$;
alter table v4.limited_offers drop column if exists reminded_at;
alter table v4.limited_offers drop column if exists announced_count;
alter table v4.limited_offers drop column if exists announced_at;
update v4.schema_version set version = 143, updated_at = now() where id and version = 144;
