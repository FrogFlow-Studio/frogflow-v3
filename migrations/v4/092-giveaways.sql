-- Розыгрыши v4 (находка 06.12, вне разбора 334). До 092 розыгрыш в v4 не
-- работал: таблицу v4.raffles (073) нечем было заполнить, а draw_raffle
-- выбирал первого покупателя по дате заказа — всегда одного и того же. Участие
-- (enter_giveaway, 024) писало в таблицу без самого розыгрыша.
--
-- Теперь как в v3 (src/core/giveaways): продавец заводит розыгрыш (приз,
-- условия, срок, число победителей, исключения), покупатель участвует по ссылке
-- t.me/<бот>?start=gw_<id>, выбор честный и проверяемый: место участника —
-- sha256(зерно || ':' || id покупателя), победители — первые N; зерно и хеш
-- списка пишутся в итог. Итог пишется один раз (строка под замком). Победителю —
-- уведомление и, если задано, одноразовый промокод на приз. Замена победителя —
-- следующий по рангу того же зерна, причина в журнале итога.
--
-- raffles / raffle_wins / draw_raffle (073) и enter_giveaway (024) удалены: строк
-- в них не было (магазинов на v4 нет). Модуль тарифа — giveaways.

drop function if exists v4.draw_raffle(uuid, uuid);
drop table if exists v4.raffle_wins;
drop table if exists v4.raffles;
drop function if exists v4.enter_giveaway(uuid, uuid, uuid);

create table v4.giveaways (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references v4.shops (bot_id),
  title text not null check (title <> '' and length(title) <= 120),
  prize text not null check (prize <> '' and length(prize) <= 300),
  conditions text not null default '' check (length(conditions) <= 1000),
  ends_at timestamptz not null,
  winners integer not null check (winners between 1 and 50),
  -- Участвует только тот, у кого есть оплаченный заказ после старта розыгрыша.
  require_paid boolean not null default false,
  exclude_blocked boolean not null default true,
  exclude_staff boolean not null default true,
  -- Приз — одноразовый промокод на столько процентов; 0 — продавец свяжется сам.
  prize_promo_percent integer not null default 0 check (prize_promo_percent between 0 and 100),
  promo_days integer not null default 30 check (promo_days between 1 and 365),
  status text not null default 'open' check (status in ('open', 'closed', 'drawn')),
  result jsonb,
  rev integer not null default 1,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (bot_id, id),
  check ((status = 'drawn') = (result is not null))
);

alter table v4.giveaway_entries
  add column channel text not null default 'telegram'
    check (channel in ('telegram', 'instagram', 'whatsapp', 'web')),
  add constraint giveaway_entries_giveaway
    foreign key (bot_id, giveaway_id) references v4.giveaways (bot_id, id);

create index giveaways_bot on v4.giveaways (bot_id, created_at desc, id);

-- Создать (p_id null) или поправить открытый розыгрыш. Правка — только с той же
-- версией (rev): два окна панели не затирают друг друга.
create or replace function v4.giveaway_save(
  p_bot_id uuid, p_id uuid, p_rev integer, p_title text, p_prize text, p_conditions text,
  p_ends_at timestamptz, p_winners integer, p_require_paid boolean, p_exclude_blocked boolean,
  p_exclude_staff boolean, p_prize_percent integer, p_promo_days integer, p_by text,
  p_now timestamptz default now()
) returns jsonb language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  v_id uuid;
  v_rev integer;
begin
  if coalesce(btrim(p_title), '') = '' or length(p_title) > 120
     or coalesce(btrim(p_prize), '') = '' or length(p_prize) > 300
     or length(coalesce(p_conditions, '')) > 1000
     or p_winners is null or p_winners not between 1 and 50
     or coalesce(p_prize_percent, 0) not between 0 and 100
     or coalesce(p_promo_days, 30) not between 1 and 365
     or p_ends_at is null or p_ends_at <= p_now or p_ends_at > p_now + interval '365 days' then
    return jsonb_build_object('ok', false, 'reason', 'bad');
  end if;
  if p_id is null then
    insert into v4.giveaways (bot_id, title, prize, conditions, ends_at, winners, require_paid,
                              exclude_blocked, exclude_staff, prize_promo_percent, promo_days,
                              created_by, created_at, updated_at)
    values (p_bot_id, btrim(p_title), btrim(p_prize), coalesce(btrim(p_conditions), ''), p_ends_at,
            p_winners, coalesce(p_require_paid, false), coalesce(p_exclude_blocked, true),
            coalesce(p_exclude_staff, true), coalesce(p_prize_percent, 0), coalesce(p_promo_days, 30),
            p_by, p_now, p_now)
    returning id, rev into v_id, v_rev;
    return jsonb_build_object('ok', true, 'id', v_id, 'rev', v_rev);
  end if;
  update v4.giveaways
     set title = btrim(p_title), prize = btrim(p_prize), conditions = coalesce(btrim(p_conditions), ''),
         ends_at = p_ends_at, winners = p_winners, require_paid = coalesce(p_require_paid, false),
         exclude_blocked = coalesce(p_exclude_blocked, true),
         exclude_staff = coalesce(p_exclude_staff, true),
         prize_promo_percent = coalesce(p_prize_percent, 0), promo_days = coalesce(p_promo_days, 30),
         rev = rev + 1, updated_at = p_now
   where bot_id = p_bot_id and id = p_id and status = 'open' and rev = p_rev
  returning id, rev into v_id, v_rev;
  if v_id is null then return jsonb_build_object('ok', false, 'reason', 'stale'); end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'rev', v_rev);
end $$;

-- Закрыть приём досрочно. false — уже закрыт, выбран или не найден.
create or replace function v4.giveaway_close(p_bot_id uuid, p_id uuid, p_now timestamptz default now())
returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  with u as (
    update v4.giveaways set status = 'closed', rev = rev + 1, updated_at = p_now
    where bot_id = p_bot_id and id = p_id and status = 'open' returning 1)
  select exists (select 1 from u)
$$;

-- Участие покупателя: entered / already / closed / blocked / not_found. Повтор —
-- «уже участвуете» и после закрытия: участие остаётся в силе.
create or replace function v4.giveaway_enter(
  p_bot_id uuid, p_id uuid, p_buyer_id uuid, p_channel text, p_now timestamptz default now()
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  g v4.giveaways;
  wrote integer;
begin
  select * into g from v4.giveaways where bot_id = p_bot_id and id = p_id;
  if not found then return 'not_found'; end if;
  if exists (select 1 from v4.giveaway_entries
             where giveaway_id = p_id and buyer_id = p_buyer_id) then
    return 'already';
  end if;
  if g.status <> 'open' or g.ends_at <= p_now then return 'closed'; end if;
  if g.exclude_blocked and v4.buyer_block(p_bot_id, p_buyer_id) is not null then
    return 'blocked';
  end if;
  insert into v4.giveaway_entries (giveaway_id, bot_id, buyer_id, channel, created_at)
  values (p_id, p_bot_id, p_buyer_id, coalesce(p_channel, 'telegram'), p_now)
  on conflict do nothing;
  get diagnostics wrote = row_count;
  return case when wrote = 1 then 'entered' else 'already' end;
end $$;

-- Допущенные к выбору (ключ — id покупателя текстом). Заблокированные, сотрудники
-- (Telegram id из p_staff) и без оплаты (если условие — оплата) не допускаются.
create or replace function v4.giveaway_eligible(p_bot_id uuid, p_id uuid, p_staff text[])
returns table (buyer_key text) language sql stable security invoker set search_path = v4, pg_temp as $$
  select e.buyer_id::text
  from v4.giveaway_entries e
  join v4.giveaways g on g.bot_id = e.bot_id and g.id = e.giveaway_id
  where e.bot_id = p_bot_id and e.giveaway_id = p_id
    and not (g.exclude_blocked and v4.buyer_block(p_bot_id, e.buyer_id) is not null)
    and not (g.exclude_staff and exists (
      select 1 from v4.buyer_channels bc
      where bc.bot_id = e.bot_id and bc.buyer_id = e.buyer_id and bc.channel = 'telegram'
        and bc.external_id = any (coalesce(p_staff, '{}'::text[]))))
    and (not g.require_paid or exists (
      select 1 from v4.orders o
      where o.bot_id = e.bot_id and o.buyer_id = e.buyer_id and o.created_at >= g.created_at
        and o.status not in ('cancelled', 'expired')
        and v4.order_paid_minor(o.id, o.currency) >= o.total_minor))
$$;

-- Место ключа при этом зерне: тот же порядок, что rankKeys в core/giveaways/draw.ts.
create or replace function v4.giveaway_rank(p_seed text, p_keys text[])
returns table (buyer_key text, pos integer) language sql immutable as $$
  select k, (row_number() over (order by h collate "C", k collate "C"))::integer
  from (
    select k, encode(sha256(convert_to(p_seed || ':' || k, 'UTF8')), 'hex') as h
    from unnest(p_keys) as k
  ) x
$$;

-- Приз победителю: промокод (если задан) и уведомление. Один раз на пару
-- розыгрыш × покупатель (ключ уведомления); код — по тому же ключу.
create or replace function v4.giveaway_award(p_g v4.giveaways, p_buyer uuid, p_now timestamptz)
returns void language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  v_code text;
  v_until timestamptz;
  r jsonb;
begin
  if p_g.prize_promo_percent > 0 then
    v_code := 'GW' || upper(substr(md5(p_g.id::text || ':' || p_buyer::text), 1, 8));
    v_until := p_now + make_interval(days => p_g.promo_days);
    r := v4.create_promo(p_g.bot_id, v_code, 'percent', p_g.prize_promo_percent, null, 1, true,
                         v_until, 'giveaway:' || p_g.id::text);
    if r->>'ok' <> 'true' and r->>'reason' <> 'taken' then
      raise exception using errcode = 'P0001', message = 'v4:bad_status';
    end if;
  end if;
  perform v4.notify(p_g.bot_id, 'buyer', 'now', 'giveaway_won',
    'giveaway_won:' || p_g.id::text || ':' || p_buyer::text, null, null,
    jsonb_build_object('buyer_id', p_buyer, 'title', p_g.title, 'prize', p_g.prize,
                       'code', v_code, 'percent', nullif(p_g.prize_promo_percent, 0),
                       'until', v_until));
end $$;

-- Выбрать победителей. Приём должен быть закрыт (вручную или по сроку). Уже
-- выбранный — итог как есть, fresh = false: повтор победителей не меняет.
create or replace function v4.giveaway_draw(
  p_bot_id uuid, p_id uuid, p_seed text, p_staff text[], p_now timestamptz default now()
) returns jsonb language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  g v4.giveaways;
  keys text[];
  win uuid[];
  w uuid;
  res jsonb;
begin
  if coalesce(p_seed, '') !~ '^[0-9a-f]{32}$' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  select * into g from v4.giveaways where bot_id = p_bot_id and id = p_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:bad_status'; end if;
  if g.status = 'drawn' then return g.result || jsonb_build_object('fresh', false); end if;
  if g.status = 'open' and g.ends_at > p_now then
    raise exception using errcode = 'P0001', message = 'v4:giveaway_open';
  end if;
  select coalesce(array_agg(buyer_key order by buyer_key collate "C"), '{}')
    into keys from v4.giveaway_eligible(p_bot_id, p_id, p_staff);
  select coalesce(array_agg(buyer_key::uuid order by pos), '{}')
    into win from v4.giveaway_rank(p_seed, keys) where pos <= g.winners;
  res := jsonb_build_object(
    'seed', p_seed,
    'list_hash', encode(sha256(convert_to(array_to_string(keys, E'\n'), 'UTF8')), 'hex'),
    'entered', (select count(*) from v4.giveaway_entries where giveaway_id = p_id),
    'eligible', coalesce(array_length(keys, 1), 0),
    'drawn_at', p_now,
    'winners', to_jsonb(win),
    'rerolls', '[]'::jsonb);
  update v4.giveaways set status = 'drawn', result = res, rev = rev + 1, updated_at = p_now
  where id = g.id;
  foreach w in array win loop
    perform v4.giveaway_award(g, w, p_now);
  end loop;
  return res || jsonb_build_object('fresh', true);
end $$;

-- Заменить победителя следующим по рангу того же зерна, кто ещё не был ни
-- победителем, ни заменённым. Причина обязательна. Возвращает нового победителя
-- или null (замены нет: никого больше не осталось — место пустеет).
create or replace function v4.giveaway_reroll(
  p_bot_id uuid, p_id uuid, p_buyer_id uuid, p_reason text, p_staff text[], p_by text,
  p_now timestamptz default now()
) returns uuid language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  g v4.giveaways;
  keys text[];
  used text[];
  rep uuid;
  v_winners jsonb;
begin
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 200 then
    raise exception using errcode = 'P0001', message = 'v4:reason_required';
  end if;
  select * into g from v4.giveaways where bot_id = p_bot_id and id = p_id for update;
  if not found or g.status <> 'drawn'
     or not (g.result->'winners') ? p_buyer_id::text then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  select array_agg(buyer_key) into keys from v4.giveaway_eligible(p_bot_id, p_id, p_staff);
  select array_agg(x) into used from (
    select jsonb_array_elements_text(g.result->'winners') x
    union select r->>'replaced' from jsonb_array_elements(g.result->'rerolls') r) u;
  select buyer_key::uuid into rep
  from v4.giveaway_rank(g.result->>'seed', coalesce(keys, '{}'))
  where not (buyer_key = any (coalesce(used, '{}')))
  order by pos limit 1;
  select coalesce(jsonb_agg(case when x = p_buyer_id::text then to_jsonb(rep) else to_jsonb(x) end
                            order by n), '[]')
    into v_winners
  from jsonb_array_elements_text(g.result->'winners') with ordinality t(x, n)
  where x <> p_buyer_id::text or rep is not null;
  update v4.giveaways
     set result = jsonb_set(jsonb_set(result, '{winners}', v_winners), '{rerolls}',
                   (result->'rerolls') || jsonb_build_array(jsonb_build_object(
                     'at', p_now, 'replaced', p_buyer_id, 'by', rep, 'reason', btrim(p_reason),
                     'actor', p_by))),
         rev = rev + 1, updated_at = p_now
   where id = g.id;
  if rep is not null then perform v4.giveaway_award(g, rep, p_now); end if;
  return rep;
end $$;

-- Список для панели: розыгрыши с числом участников, новые сверху.
create or replace function v4.giveaway_list(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', g.id, 'rev', g.rev, 'title', g.title, 'prize', g.prize, 'conditions', g.conditions,
    'ends_at', g.ends_at, 'winners', g.winners, 'require_paid', g.require_paid,
    'exclude_blocked', g.exclude_blocked, 'exclude_staff', g.exclude_staff,
    'prize_promo_percent', g.prize_promo_percent, 'promo_days', g.promo_days,
    'status', g.status, 'result', g.result, 'created_at', g.created_at,
    'entries', (select count(*) from v4.giveaway_entries e where e.giveaway_id = g.id),
    'winner_names', (
      select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by t.n), '[]')
      from jsonb_array_elements_text(coalesce(g.result->'winners', '[]')) with ordinality t(x, n)
      join v4.buyers b on b.bot_id = g.bot_id and b.id = t.x::uuid)
  ) order by g.created_at desc, g.id), '[]'::jsonb)
  from v4.giveaways g where g.bot_id = p_bot_id
$$;

-- Карточка розыгрыша для покупателя (ответ на ссылку участия, страница итогов):
-- без настроек продавца. null — такого розыгрыша у магазина нет.
create or replace function v4.giveaway_public(p_bot_id uuid, p_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'id', g.id, 'title', g.title, 'prize', g.prize, 'conditions', g.conditions,
    'ends_at', g.ends_at, 'winners', g.winners, 'status', g.status,
    'entries', (select count(*) from v4.giveaway_entries e where e.giveaway_id = g.id),
    'result', case when g.result is null then null else jsonb_build_object(
      'seed', g.result->'seed', 'list_hash', g.result->'list_hash',
      'entered', g.result->'entered', 'eligible', g.result->'eligible',
      'drawn_at', g.result->'drawn_at') end,
    'winner_names', (
      select coalesce(jsonb_agg(b.name order by t.n), '[]')
      from jsonb_array_elements_text(coalesce(g.result->'winners', '[]')) with ordinality t(x, n)
      join v4.buyers b on b.bot_id = g.bot_id and b.id = t.x::uuid))
  from v4.giveaways g where g.bot_id = p_bot_id and g.id = p_id
$$;

alter table v4.giveaways enable row level security;
create policy tenant_isolation on v4.giveaways for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.giveaways from public, anon, authenticated, tenant_bot;
grant select, insert, update, delete on v4.giveaways to service_role, tenant_bot;

revoke all on function
  v4.giveaway_save(uuid, uuid, integer, text, text, text, timestamptz, integer, boolean, boolean,
                   boolean, integer, integer, text, timestamptz),
  v4.giveaway_close(uuid, uuid, timestamptz),
  v4.giveaway_enter(uuid, uuid, uuid, text, timestamptz),
  v4.giveaway_eligible(uuid, uuid, text[]),
  v4.giveaway_rank(text, text[]),
  v4.giveaway_award(v4.giveaways, uuid, timestamptz),
  v4.giveaway_draw(uuid, uuid, text, text[], timestamptz),
  v4.giveaway_reroll(uuid, uuid, uuid, text, text[], text, timestamptz),
  v4.giveaway_list(uuid),
  v4.giveaway_public(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  v4.giveaway_save(uuid, uuid, integer, text, text, text, timestamptz, integer, boolean, boolean,
                   boolean, integer, integer, text, timestamptz),
  v4.giveaway_close(uuid, uuid, timestamptz),
  v4.giveaway_enter(uuid, uuid, uuid, text, timestamptz),
  v4.giveaway_eligible(uuid, uuid, text[]),
  v4.giveaway_rank(text, text[]),
  v4.giveaway_award(v4.giveaways, uuid, timestamptz),
  v4.giveaway_draw(uuid, uuid, text, text[], timestamptz),
  v4.giveaway_reroll(uuid, uuid, uuid, text, text[], text, timestamptz),
  v4.giveaway_list(uuid),
  v4.giveaway_public(uuid, uuid)
  to service_role, tenant_bot;

select v4.bump_schema(92);

-- Проверка (должно вернуть 92, 1 и 0):
-- select v4.schema_version();
-- select count(*) from pg_class where relname = 'giveaways' and relnamespace = 'v4'::regnamespace;
-- select count(*) from pg_proc where proname in ('draw_raffle', 'enter_giveaway') and pronamespace = 'v4'::regnamespace;
