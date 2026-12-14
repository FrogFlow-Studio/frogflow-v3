-- Откат 165. Заказы, где «Все языки» уже включены, сохраняют цену строк (её
-- нельзя молча уменьшить после оплаты); множитель и отметка уходят вместе с колонками.

drop trigger if exists access_all_langs on v4.access;
drop function if exists v4.access_all_langs();
drop function if exists v4.carry_all_langs_from_public(uuid);
drop function if exists v4.all_langs_offer(uuid);
drop function if exists v4.set_all_langs_offer(uuid, boolean);
drop function if exists v4.set_all_langs(uuid, uuid, boolean, text);
drop function if exists v4.order_all_langs(uuid, uuid);
drop function if exists v4.material_langs(uuid, uuid);

-- cabinet_files — как в 079.
create or replace function v4.cabinet_files(p_bot_id uuid, p_token_sha256 text, p_now timestamptz default now())
returns table (access_id uuid, title text, kind text, ends_at timestamptz, language text,
               file_id uuid, file_name text)
language plpgsql as $$
declare
  l v4.cabinet_links;
  lang text;
begin
  update v4.cabinet_links cl set last_used_at = p_now
  where cl.token_sha256 = lower(p_token_sha256) and cl.bot_id = p_bot_id and cl.expires_at > p_now
  returning * into l;
  if not found then return; end if;
  select coalesce(b.language, 'ru') into lang from v4.buyers b where b.bot_id = p_bot_id and b.id = l.buyer_id;
  return query
  select a.id, coalesce(par.title, p.title) || coalesce(' · ' || p.variant_label, ''), a.kind, a.ends_at, lang,
         f.id, f.file_name
  from v4.access a
  join v4.products p on p.id = a.product_id
  left join v4.products par on par.id = p.parent_id
  left join lateral (
    select * from v4.files_for(p_bot_id, a.product_id, lang)
    union all
    select * from v4.files_for(p_bot_id, p.parent_id, lang)
    where p.parent_id is not null
      and not exists (select 1 from v4.product_files x
                      where x.bot_id = p_bot_id and x.product_id = a.product_id and x.removed_at is null)
  ) f on true
  where a.bot_id = p_bot_id and a.buyer_id = l.buyer_id and a.status = 'active'
    and (a.ends_at is null or a.ends_at > p_now)
  order by a.created_at desc, a.id, f.sort, f.id;
end $$;

-- Вид события «all_langs» в проверке остаётся: история заказа только дописывается.

alter table v4.access drop column if exists all_langs;
alter table v4.order_items drop column if exists langs_factor;
alter table v4.orders drop column if exists all_langs;
alter table v4.shops drop column if exists all_langs_offer;

update v4.schema_version set version = 164, updated_at = now() where id and version = 165;
