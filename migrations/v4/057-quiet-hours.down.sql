create or replace function v4.claim_notifications(
  p_urgency text, p_limit integer default 50, p_now timestamptz default now(),
  p_bot_ids uuid[] default null
) returns setof v4.notifications language sql as $$
  update v4.notifications n set status = 'sending', lease_until = p_now + interval '2 minutes'
  where n.id in (
    select id from v4.notifications
    where status = 'queued' and urgency = p_urgency
      and (p_bot_ids is null or bot_id = any (p_bot_ids))
    order by created_at, id
    limit p_limit
    for update skip locked
  )
  returning n.*
$$;
drop function if exists v4.set_seller_quiet(uuid, smallint, smallint, date);
drop function if exists v4.seller_quiet(uuid, timestamptz);
drop function if exists v4.seller_quiet_settings(uuid);
alter table v4.shops drop constraint if exists shops_quiet_check;
alter table v4.shops drop column if exists away_until;
alter table v4.shops drop column if exists quiet_to;
alter table v4.shops drop column if exists quiet_from;
