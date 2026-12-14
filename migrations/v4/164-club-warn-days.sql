-- v4/164: напоминания о продлении клуба по дням продавца, как VIP v3.
--
-- В v3 подписчику VIP два напоминания: за vip_warn_days (по умолчанию 3) и за
-- vip_warn_days_2 (по умолчанию 1, всегда меньше первого) дней до конца срока. У
-- живых магазинов 14.12: 3 и 1, 6 и 2. В v4 было одно напоминание за 3 дня. Теперь:
--  * v4.shops.club_warn_days — первое, 1–30 (по умолчанию 3);
--  * v4.shops.club_warn_days_2 — второе, меньше первого; null — второго нет;
--  * expire_access: первое, пока до конца больше второго срока (ключ renew:<доступ>,
--    как раньше), второе — в последние club_warn_days_2 дней (ключ renew2:<доступ>).
--    Кто вошёл в клуб уже внутри второго срока, получает только второе;
--  * set_club_warn_days / club_warn_days — из панели, помощника и переноса.
-- Деньги не трогаются. Схема только v4. Файлы 001–163 не меняем.

alter table v4.shops add column if not exists club_warn_days integer not null default 3
  check (club_warn_days between 1 and 30);
alter table v4.shops add column if not exists club_warn_days_2 integer default 1;
alter table v4.shops drop constraint if exists shops_club_warn_days_2;
alter table v4.shops add constraint shops_club_warn_days_2
  check (club_warn_days_2 is null or (club_warn_days_2 >= 1 and club_warn_days_2 < club_warn_days));

create or replace function v4.expire_access(p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare
  a record;
  expired integer := 0;
  reminded integer := 0;
begin
  for a in
    select * from v4.access
    where status = 'active' and kind = 'club' and ends_at <= p_now
    order by ends_at, id limit 1000
  loop
    update v4.access set status = 'expired', closed_at = p_now, close_reason = 'Срок закончился'
    where id = a.id and status = 'active';
    if found then
      expired := expired + 1;
      if not exists (select 1 from v4.access n
                     where n.bot_id = a.bot_id and n.buyer_id = a.buyer_id and n.status = 'active'
                       and n.kind = 'club' and n.id <> a.id
                       and v4.club_root(n.product_id) = v4.club_root(a.product_id)
                       and n.starts_at <= p_now and n.ends_at > p_now) then
        perform v4.enqueue_job('club_remove', 'club_remove:' || a.id, a.bot_id,
                               jsonb_build_object('access_id', a.id, 'club_id', v4.club_root(a.product_id)));
      end if;
    end if;
  end loop;
  for a in
    select x.*,
           case when s.club_warn_days_2 is not null
                 and x.ends_at <= p_now + make_interval(days => s.club_warn_days_2)
                then 'renew2:' else 'renew:' end as dedupe
    from v4.access x
    join v4.shops s on s.bot_id = x.bot_id
    where x.status = 'active' and x.kind = 'club' and x.ends_at > p_now
      and x.ends_at <= p_now + make_interval(days => coalesce(s.club_warn_days, 3))
      and not exists (select 1 from v4.access n
                      where n.bot_id = x.bot_id and n.buyer_id = x.buyer_id and n.status = 'active'
                        and n.kind = 'club' and n.id <> x.id and n.starts_at >= x.ends_at
                        and v4.club_root(n.product_id) = v4.club_root(x.product_id))
    order by x.ends_at, x.id limit 1000
  loop
    if v4.notify(a.bot_id, 'buyer', 'now', 'club_renew_reminder', a.dedupe || a.id, null, a.order_id,
                 jsonb_build_object('access_id', a.id, 'buyer_id', a.buyer_id, 'ends_at', a.ends_at)) then
      reminded := reminded + 1;
    end if;
  end loop;
  return jsonb_build_object('expired', expired, 'reminded', reminded);
end $$;

create or replace function v4.set_club_warn_days(p_bot_id uuid, p_first integer, p_second integer)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_first is null or p_first < 1 or p_first > 30
     or (p_second is not null and (p_second < 1 or p_second >= p_first)) then
    return false;
  end if;
  update v4.shops set club_warn_days = p_first, club_warn_days_2 = p_second where bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  return true;
end $$;

create or replace function v4.club_warn_days(p_bot_id uuid)
returns table (first_days integer, second_days integer)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select club_warn_days, club_warn_days_2 from v4.shops where bot_id = p_bot_id
$$;

revoke all on function v4.set_club_warn_days(uuid, integer, integer) from public, anon, authenticated;
revoke all on function v4.club_warn_days(uuid) from public, anon, authenticated;
grant execute on function v4.set_club_warn_days(uuid, integer, integer) to service_role, tenant_bot;
grant execute on function v4.club_warn_days(uuid) to service_role, tenant_bot;

select v4.bump_schema(164);

-- Проверка (должно вернуть 164, 2 и 3, 1 у любого магазина):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('set_club_warn_days', 'club_warn_days');
-- select club_warn_days, club_warn_days_2 from v4.shops limit 1;
