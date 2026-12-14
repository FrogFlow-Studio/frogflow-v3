-- Откат 161: функции возврата и учёта промокода как в 002 и 047.
create or replace function v4.refund(
  p_bot_id uuid, p_order_id uuid, p_amount_minor bigint, p_reason text,
  p_external_ref text, p_created_by text
) returns bigint language plpgsql as $$
declare
  o v4.orders;
  paid bigint;
  eid bigint;
  earned integer;
  bal integer;
begin
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  if coalesce(p_reason, '') = '' then raise exception using errcode = 'P0001', message = 'v4:reason_required'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception using errcode = 'P0001', message = 'v4:amount_not_positive';
  end if;
  select l.id into eid from v4.ledger l
  where l.bot_id = p_bot_id and l.method = 'manual' and l.external_ref = p_external_ref;
  if eid is not null then return eid; end if;

  paid := v4.order_paid_minor(o.id, o.currency);
  if p_amount_minor > paid then raise exception using errcode = 'P0001', message = 'v4:refund_exceeds_paid'; end if;

  insert into v4.ledger (bot_id, order_id, kind, amount_minor, currency, method, external_ref, note, created_by)
  values (p_bot_id, o.id, 'refund', -p_amount_minor, o.currency, 'manual', p_external_ref, p_reason, p_created_by)
  returning id into eid;
  insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
  values (p_bot_id, o.id, 'refund', jsonb_build_object('entry_id', eid, 'amount_minor', p_amount_minor,
          'currency', o.currency, 'reason', p_reason), p_created_by);

  if paid - p_amount_minor < o.total_minor then
    perform 1 from v4.buyers where id = o.buyer_id and bot_id = p_bot_id for update;
    select delta into earned from v4.points where order_id = o.id and kind = 'earn';
    bal := v4.points_balance(p_bot_id, o.buyer_id);
    if earned is not null and least(earned, bal) > 0 then
      insert into v4.points (bot_id, buyer_id, order_id, kind, delta, note, created_by)
      values (p_bot_id, o.buyer_id, o.id, 'earn_reversal', -least(earned, bal), p_reason, p_created_by)
      on conflict do nothing;
    end if;
  end if;
  return eid;
end $$;


create or replace function v4.promo_used(p_promo_id bigint, p_buyer_id uuid default null)
returns integer language sql stable security invoker set search_path = v4, pg_temp as $$
  select count(*)::int from v4.promo_uses u join v4.orders o on o.id = u.order_id
  where u.promo_id = p_promo_id and o.status not in ('cancelled', 'expired')
    and (p_buyer_id is null or u.buyer_id = p_buyer_id)
$$;

update v4.schema_version set version = 160, updated_at = now() where id and version = 161;
