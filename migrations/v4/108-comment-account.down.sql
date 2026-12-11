-- Откат 108: комментарий снова без аккаунта, отправщик берёт единственный аккаунт магазина.
drop function if exists v4.claim_comment_sends(integer, timestamptz);
create or replace function v4.claim_comment_sends(p_limit integer default 20, p_now timestamptz default now())
returns table (comment_id uuid, bot_id uuid, channel text, kind text, external_id text, post_id text,
               commenter_external_id text, text text)
language plpgsql as $$
#variable_conflict use_column
begin
  update v4.comments set public_status = 'unknown'
  where public_status = 'sending' and public_lease_at < p_now - v4.comment_lease_interval();
  update v4.comments set dm_status = 'unknown'
  where dm_status = 'sending' and dm_lease_at < p_now - v4.comment_lease_interval();
  update v4.comments set card_status = 'unknown'
  where card_status = 'sending' and card_lease_at < p_now - v4.comment_lease_interval();
  update v4.comments set dm_status = 'expired'
  where dm_status = 'pending' and commented_at < p_now - interval '6 days 12 hours';

  return query
  with pub as (
    select c.id from v4.comments c where c.public_status = 'pending'
    order by c.received_at, c.id limit greatest(1, p_limit) for update skip locked
  ), pu as (
    update v4.comments c set public_status = 'sending', public_lease_at = p_now
    from pub where c.id = pub.id
    returning c.id, c.bot_id, c.channel, 'public'::text as kind, c.external_id, c.post_id, c.commenter_external_id, c.rule_id
  )
  select pu.id, pu.bot_id, pu.channel, pu.kind, pu.external_id, pu.post_id, pu.commenter_external_id, cr.public_reply
  from pu join v4.comment_rules cr on cr.id = pu.rule_id;

  return query
  with dm as (
    select c.id from v4.comments c where c.dm_status = 'pending' and c.dm_not_before <= p_now
    order by c.dm_not_before, c.id limit greatest(1, p_limit) for update skip locked
  ), du as (
    update v4.comments c set dm_status = 'sending', dm_lease_at = p_now
    from dm where c.id = dm.id
    returning c.id, c.bot_id, c.channel, 'dm'::text as kind, c.external_id, c.post_id, c.commenter_external_id, c.rule_id
  )
  select du.id, du.bot_id, du.channel, du.kind, du.external_id, du.post_id, du.commenter_external_id, cr.dm_first
  from du join v4.comment_rules cr on cr.id = du.rule_id;
end $$;
revoke all on function v4.claim_comment_sends(integer, timestamptz) from public, anon, authenticated, tenant_bot;
grant execute on function v4.claim_comment_sends(integer, timestamptz) to service_role;

drop function if exists v4.accept_comment(uuid, text, text, text, text, text, timestamptz, boolean, timestamptz, text);
create or replace function v4.accept_comment(
  p_bot_id uuid, p_channel text, p_external_id text, p_post_id text,
  p_commenter text, p_text text, p_commented_at timestamptz,
  p_nested boolean default false, p_now timestamptz default now()
) returns table (comment_id uuid, created boolean, verdict text, buyer_id uuid)
language plpgsql as $$
#variable_conflict use_column
declare
  b uuid;
  r v4.comment_rules;
  v text;
  t text := lower(btrim(coalesce(p_text, '')));
  cid uuid;
begin
  select c.id, c.verdict, c.buyer_id into cid, v, b from v4.comments c
  where c.bot_id = p_bot_id and c.channel = p_channel and c.external_id = p_external_id;
  if cid is not null then
    return query select cid, false, v, b;
    return;
  end if;

  -- Покупатель по аккаунту в канале: тот же человек из комментария и из Direct.
  -- Замок на аккаунт: два вебхука одного человека не заведут двух покупателей.
  perform pg_advisory_xact_lock(hashtext('v4.buyer:' || p_bot_id || ':' || p_channel || ':' || p_commenter));
  select bc.buyer_id into b from v4.buyer_channels bc
  where bc.bot_id = p_bot_id and bc.channel = p_channel and bc.external_id = p_commenter;
  if b is null then
    insert into v4.buyers (bot_id) values (p_bot_id) returning id into b;
    insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id)
    values (p_bot_id, p_channel, p_commenter, b)
    ;
  end if;

  if v4.is_spam(p_bot_id, p_text) then
    v := 'spam';
  else
    select * into r from v4.comment_rules cr
    where cr.bot_id = p_bot_id and cr.active and (cr.post_id = p_post_id or cr.post_id is null)
      and (cr.match_mode = 'any'
           or (cr.match_mode = 'exact' and exists (select 1 from unnest(cr.keywords) k where lower(btrim(k)) = t))
           or (cr.match_mode = 'contains' and exists (select 1 from unnest(cr.keywords) k
                                                      where btrim(k) <> '' and strpos(t, lower(btrim(k))) > 0)))
    order by cr.post_id nulls last, cr.created_at, cr.id
    limit 1;
    v := case when r.id is null then 'no_rule' when p_nested then 'nested' else 'rule' end;
  end if;

  insert into v4.comments (bot_id, channel, external_id, post_id, commenter_external_id, buyer_id, text,
                           commented_at, received_at, verdict, rule_id, public_status, dm_status, dm_not_before)
  values (p_bot_id, p_channel, p_external_id, p_post_id, p_commenter, b, coalesce(p_text, ''),
          p_commented_at, p_now, v, case when v in ('rule', 'nested') then r.id end,
          case when v in ('rule', 'nested') then 'pending' else 'none' end,
          -- На ответ в ветке Instagram в Direct ответить не даёт: только публичный ответ.
          case when v = 'rule' then 'pending' else 'none' end,
          case when v = 'rule' then greatest(p_commented_at, p_now - interval '1 day') + interval '60 seconds' end)
  on conflict (bot_id, channel, external_id) do nothing
  returning id into cid;
  if cid is null then
    select c.id, c.verdict, c.buyer_id into cid, v, b from v4.comments c
    where c.bot_id = p_bot_id and c.channel = p_channel and c.external_id = p_external_id;
    return query select cid, false, v, b;
    return;
  end if;
  return query select cid, true, v, b;
end $$;

revoke all on function v4.accept_comment(uuid, text, text, text, text, text, timestamptz, boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function v4.accept_comment(uuid, text, text, text, text, text, timestamptz, boolean, timestamptz)
  to service_role, tenant_bot;

alter table v4.comments drop column if exists account_id;

update v4.schema_version set version = 107, updated_at = now() where id and version = 108;
