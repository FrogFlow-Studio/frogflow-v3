-- Откат 092: розыгрыши v4 обратно к виду 073/024.

drop function if exists v4.giveaway_public(uuid, uuid);
drop function if exists v4.giveaway_list(uuid);
drop function if exists v4.giveaway_reroll(uuid, uuid, uuid, text, text[], text, timestamptz);
drop function if exists v4.giveaway_draw(uuid, uuid, text, text[], timestamptz);
drop function if exists v4.giveaway_award(v4.giveaways, uuid, timestamptz);
drop function if exists v4.giveaway_rank(text, text[]);
drop function if exists v4.giveaway_eligible(uuid, uuid, text[]);
drop function if exists v4.giveaway_enter(uuid, uuid, uuid, text, timestamptz);
drop function if exists v4.giveaway_close(uuid, uuid, timestamptz);
drop function if exists v4.giveaway_save(uuid, uuid, integer, text, text, text, timestamptz, integer,
  boolean, boolean, boolean, integer, integer, text, timestamptz);

alter table v4.giveaway_entries drop constraint if exists giveaway_entries_giveaway;
alter table v4.giveaway_entries drop column if exists channel;
drop table if exists v4.giveaways;

-- 024
create or replace function v4.enter_giveaway(p_bot_id uuid, p_giveaway_id uuid, p_buyer_id uuid)
returns boolean language plpgsql as $$
declare wrote integer;
begin
  insert into v4.giveaway_entries (giveaway_id, bot_id, buyer_id)
  values (p_giveaway_id, p_bot_id, p_buyer_id)
  on conflict do nothing;
  get diagnostics wrote = row_count;
  if wrote = 1 then
    perform v4.open_case(p_bot_id, 'giveaway', 'giveaway:' || p_giveaway_id::text, 'buyer', p_buyer_id, null, '{}'::jsonb);
  end if;
  return wrote = 1;
end $$;
revoke all on function v4.enter_giveaway(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function v4.enter_giveaway(uuid, uuid, uuid) to service_role, tenant_bot;

-- 073
create table if not exists v4.raffles (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references v4.shops (bot_id),
  title text not null check (title <> ''),
  require_paid boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists v4.raffle_wins (
  raffle_id uuid primary key references v4.raffles (id),
  bot_id uuid not null,
  buyer_id uuid not null,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['raffles', 'raffle_wins'] loop
    execute format('alter table v4.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on v4.%I', t);
    execute format(
      'create policy tenant_isolation on v4.%I for all to tenant_bot using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id())',
      t
    );
    execute format('revoke all on v4.%I from public, anon, authenticated, tenant_bot', t);
    execute format('grant select, insert, update, delete on v4.%I to service_role, tenant_bot', t);
  end loop;
end $$;

create or replace function v4.draw_raffle(p_bot_id uuid, p_raffle_id uuid)
returns uuid language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  r v4.raffles;
  winner uuid;
begin
  if not exists (select 1 from v4.shops where bot_id = p_bot_id) then return null; end if;
  select * into r from v4.raffles where id = p_raffle_id and bot_id = p_bot_id;
  if not found then return null; end if;
  if exists (select 1 from v4.raffle_wins where raffle_id = r.id) then return null; end if;
  select o.buyer_id into winner
  from v4.orders o
  where o.bot_id = p_bot_id
    and o.status not in ('cancelled', 'expired')
    and (not r.require_paid or v4.order_paid_minor(o.id, o.currency) >= o.total_minor)
  order by o.created_at, o.id
  limit 1;
  if winner is null then return null; end if;
  insert into v4.raffle_wins (raffle_id, bot_id, buyer_id) values (r.id, p_bot_id, winner);
  return winner;
end $$;
revoke all on function v4.draw_raffle(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.draw_raffle(uuid, uuid) to service_role, tenant_bot;

update v4.schema_version set version = 91, updated_at = now() where id and version = 92;
