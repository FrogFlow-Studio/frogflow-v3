-- Откат 164: одно напоминание клуба за 3 дня (тело из 004).
drop function if exists v4.set_club_warn_days(uuid, integer, integer);
drop function if exists v4.club_warn_days(uuid);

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
    select x.* from v4.access x
    where x.status = 'active' and x.kind = 'club' and x.ends_at > p_now and x.ends_at <= p_now + interval '3 days'
      and not exists (select 1 from v4.access n
                      where n.bot_id = x.bot_id and n.buyer_id = x.buyer_id and n.status = 'active'
                        and n.kind = 'club' and n.id <> x.id and n.starts_at >= x.ends_at
                        and v4.club_root(n.product_id) = v4.club_root(x.product_id))
    order by x.ends_at, x.id limit 1000
  loop
    if v4.notify(a.bot_id, 'buyer', 'now', 'club_renew_reminder', 'renew:' || a.id, null, a.order_id,
                 jsonb_build_object('access_id', a.id, 'buyer_id', a.buyer_id, 'ends_at', a.ends_at)) then
      reminded := reminded + 1;
    end if;
  end loop;
  return jsonb_build_object('expired', expired, 'reminded', reminded);
end $$;

alter table v4.shops drop constraint if exists shops_club_warn_days_2;
alter table v4.shops drop column if exists club_warn_days_2;
alter table v4.shops drop column if exists club_warn_days;

update v4.schema_version set version = 163, updated_at = now() where id and version = 164;
