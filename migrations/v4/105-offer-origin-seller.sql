-- v4/105: предложение из панели — своё происхождение (разбор 10.5). «Отправить
-- товар в чат» помечал предложение как 'funnel', чтобы его не напоминали «Вы
-- выбрали»; теперь 'seller' — его тоже не напоминают (напоминание только 'buyer').
-- Схема только v4.

alter table v4.offers drop constraint if exists offers_origin_check;
alter table v4.offers add constraint offers_origin_check
  check (origin in ('buyer', 'funnel', 'seller'));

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
  if p_origin is null or p_origin not in ('buyer', 'funnel', 'seller') then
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

select v4.bump_schema(105);

-- Проверка (должно вернуть 105):
-- select v4.schema_version();
