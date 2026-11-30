-- Перевод карточки на 4 языка (план, неделя 6, идея 25): название и описание
-- товара на ru/kk/en/uz. Черновик перевода пишет модель с баланса ИИ магазина,
-- продавец проверяет и сохраняет; без перевода покупатель видит исходный текст.
-- Карточка, список каталога и «С этим берут» берут название на языке покупателя.
-- Схема только v4.

create table if not exists v4.product_texts (
  bot_id uuid not null,
  product_id uuid not null,
  lang text not null check (lang in ('ru', 'kk', 'en', 'uz')),
  title text not null check (char_length(title) between 1 and 200),
  description text check (description is null or char_length(description) <= 4000),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (product_id, lang),
  foreign key (bot_id, product_id) references v4.products (bot_id, id) on delete cascade
);

alter table v4.product_texts enable row level security;
drop policy if exists tenant_isolation on v4.product_texts;
create policy tenant_isolation on v4.product_texts for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.product_texts from public, anon, authenticated, tenant_bot;
grant select, insert, update, delete on v4.product_texts to service_role, tenant_bot;

-- Переводы товара (для панели).
create or replace function v4.product_texts_of(p_bot_id uuid, p_product_id uuid)
returns table (lang text, title text, description text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select t.lang, t.title, t.description from v4.product_texts t
  where t.bot_id = p_bot_id and t.product_id = p_product_id
  order by array_position(array['ru', 'kk', 'en', 'uz'], t.lang)
$$;

-- Названия товаров на языке покупателя: перевод, иначе исходное название.
-- Порядок — как в p_ids; чужие и несуществующие id пропускаются.
create or replace function v4.local_titles(p_bot_id uuid, p_ids uuid[], p_lang text)
returns table (id uuid, title text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select p.id, coalesce(t.title, p.title)
  from unnest(coalesce(p_ids, '{}')) with ordinality u(id, i)
  join v4.products p on p.bot_id = p_bot_id and p.id = u.id
  left join v4.product_texts t on t.product_id = p.id and t.lang = p_lang
  order by u.i
$$;

-- Сохранить перевод на один язык; пустое название убирает перевод.
-- Итог: ok, no_product (нет такого живого товара), bad_lang, too_long.
create or replace function v4.set_product_text(
  p_bot_id uuid, p_product_id uuid, p_lang text, p_title text, p_description text, p_by text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  t text := btrim(coalesce(p_title, ''));
  d text := nullif(btrim(coalesce(p_description, '')), '');
begin
  if coalesce(length(btrim(p_by)), 0) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:reason_required';
  end if;
  if p_lang is null or p_lang not in ('ru', 'kk', 'en', 'uz') then return 'bad_lang'; end if;
  if char_length(t) > 200 or char_length(coalesce(d, '')) > 4000 then return 'too_long'; end if;
  perform 1 from v4.products p
   where p.bot_id = p_bot_id and p.id = p_product_id and p.status = 'active';
  if not found then return 'no_product'; end if;
  if t = '' then
    delete from v4.product_texts where bot_id = p_bot_id and product_id = p_product_id and lang = p_lang;
    return 'ok';
  end if;
  insert into v4.product_texts (bot_id, product_id, lang, title, description, updated_by)
  values (p_bot_id, p_product_id, p_lang, t, d, btrim(p_by))
  on conflict (product_id, lang) do update
    set title = excluded.title, description = excluded.description,
        updated_by = excluded.updated_by, updated_at = now();
  return 'ok';
end $$;

revoke all on function v4.product_texts_of(uuid, uuid), v4.local_titles(uuid, uuid[], text),
  v4.set_product_text(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function v4.product_texts_of(uuid, uuid), v4.local_titles(uuid, uuid[], text),
  v4.set_product_text(uuid, uuid, text, text, text, text) to service_role, tenant_bot;

-- Проверка (должна вернуть 1 и 3):
-- select (select count(*) from information_schema.tables
--          where table_schema = 'v4' and table_name = 'product_texts') as t,
--        (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--          where n.nspname = 'v4' and p.proname in ('product_texts_of', 'local_titles', 'set_product_text')) as fns;
