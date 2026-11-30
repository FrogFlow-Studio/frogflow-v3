-- Тихие часы и отпуск продавца (план, неделя 2 «Чт», идея 6). В тихие часы
-- (quiet_from..quiet_to по поясу магазина, через полночь можно) и до away_until
-- включительно уведомления продавцу не берутся в отправку: остаются в очереди и
-- уходят, когда тишина кончилась. Покупателю и оператору — как прежде. Утренняя
-- сводка в отпуск и в тихие часы ждёт (проверка в кроне, seller_quiet).
-- Ставит администратор (set_seller_quiet, роль арендатора по своему магазину).
alter table v4.shops add column if not exists quiet_from smallint;
alter table v4.shops add column if not exists quiet_to smallint;
alter table v4.shops add column if not exists away_until date;
alter table v4.shops drop constraint if exists shops_quiet_check;
alter table v4.shops add constraint shops_quiet_check check (
  (quiet_from is null and quiet_to is null)
  or (quiet_from between 0 and 23 and quiet_to between 0 and 23 and quiet_from <> quiet_to));
grant update (quiet_from, quiet_to, away_until) on v4.shops to tenant_bot;

create or replace function v4.seller_quiet(p_bot_id uuid, p_now timestamptz default now())
returns boolean language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce((
    select (s.away_until is not null and (p_now at time zone s.timezone)::date <= s.away_until)
        or (s.quiet_from is not null and (
              case when s.quiet_from < s.quiet_to
                   then extract(hour from p_now at time zone s.timezone) >= s.quiet_from
                    and extract(hour from p_now at time zone s.timezone) < s.quiet_to
                   else extract(hour from p_now at time zone s.timezone) >= s.quiet_from
                     or extract(hour from p_now at time zone s.timezone) < s.quiet_to end))
    from v4.shops s where s.bot_id = p_bot_id), false)
$$;

create or replace function v4.set_seller_quiet(
  p_bot_id uuid, p_from smallint, p_to smallint, p_away_until date
) returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  with u as (update v4.shops set quiet_from = p_from, quiet_to = p_to, away_until = p_away_until
             where bot_id = p_bot_id returning 1)
  select exists (select 1 from u)
$$;

create or replace function v4.seller_quiet_settings(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object('quiet_from', s.quiet_from, 'quiet_to', s.quiet_to,
                            'away_until', s.away_until, 'timezone', s.timezone)
  from v4.shops s where s.bot_id = p_bot_id
$$;

create or replace function v4.claim_notifications(
  p_urgency text, p_limit integer default 50, p_now timestamptz default now(),
  p_bot_ids uuid[] default null
) returns setof v4.notifications language sql as $$
  update v4.notifications n set status = 'sending', lease_until = p_now + interval '2 minutes'
  where n.id in (
    select x.id from v4.notifications x
    where x.status = 'queued' and x.urgency = p_urgency
      and (p_bot_ids is null or x.bot_id = any (p_bot_ids))
      and not (x.audience = 'seller' and v4.seller_quiet(x.bot_id, p_now))
    order by x.created_at, x.id
    limit p_limit
    for update skip locked
  )
  returning n.*
$$;

revoke all on function v4.seller_quiet(uuid, timestamptz), v4.seller_quiet_settings(uuid),
  v4.set_seller_quiet(uuid, smallint, smallint, date) from public, anon, authenticated;
grant execute on function v4.seller_quiet(uuid, timestamptz), v4.seller_quiet_settings(uuid),
  v4.set_seller_quiet(uuid, smallint, smallint, date) to service_role, tenant_bot;

-- Проверка (должна вернуть 3 и 3):
-- select (select count(*) from information_schema.columns where table_schema = 'v4'
--          and table_name = 'shops' and column_name in ('quiet_from', 'quiet_to', 'away_until')) as cols,
--        (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--          where n.nspname = 'v4' and p.proname in ('seller_quiet', 'seller_quiet_settings', 'set_seller_quiet')) as fns;
