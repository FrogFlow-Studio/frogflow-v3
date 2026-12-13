drop function if exists v4.carry_marketing_off(uuid, text, text);
drop function if exists v4.set_marketing_off(uuid, uuid, boolean);
create or replace function v4.notify(
  p_bot_id uuid, p_audience text, p_urgency text, p_kind text, p_dedupe_key text,
  p_case_id uuid default null, p_order_id uuid default null, p_params jsonb default '{}'::jsonb
) returns boolean language plpgsql as $$
declare
  nid bigint;
begin
  insert into v4.notifications (bot_id, audience, urgency, kind, dedupe_key, case_id, order_id, params)
  values (p_bot_id, p_audience, p_urgency, p_kind, p_dedupe_key, p_case_id, p_order_id, p_params)
  on conflict (bot_id, dedupe_key) do nothing
  returning id into nid;
  return nid is not null;
end $$;

-- Аудитория рассылки: покупатели магазина в Telegram, страницами по external_id.
create or replace function v4.broadcast_audience(p_bot_id uuid, p_after text, p_limit integer)
returns table (external_id text, language text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select c.external_id, coalesce(b.language, 'ru')
  from v4.buyer_channels c
  join v4.buyers b on b.bot_id = c.bot_id and b.id = c.buyer_id
  where c.bot_id = p_bot_id and c.channel = 'telegram'
    and c.external_id > coalesce(p_after, '')
  order by c.external_id
  limit least(greatest(coalesce(p_limit, 200), 1), 500)
$$;

drop function if exists v4.marketing_kind(text);
delete from v4.notifications where status = 'skipped';
alter table v4.notifications drop constraint if exists notifications_status_check;
alter table v4.notifications add constraint notifications_status_check
  check (status in ('queued', 'sending', 'sent', 'failed', 'unknown'));
alter table v4.buyers drop column if exists marketing_off_at;
update v4.schema_version set version = 148, updated_at = now() where id and version = 149;
