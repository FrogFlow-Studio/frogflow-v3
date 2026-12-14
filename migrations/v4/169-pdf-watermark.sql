-- v4/169: водяной знак на PDF, как v3 delivery.pdf_watermark (находка 14.12).
--
-- В v3 магазин может включить знак против перепродажи: на каждой странице PDF —
-- имя покупателя и номер заказа (src/core/delivery/watermark*.ts). У живых
-- магазинов 14.12 он включён у 1 из 11. В v4 кабинет отдавал исходный файл.
-- Теперь:
--  * v4.shops.pdf_watermark — включён ли знак (по умолчанию нет);
--  * set_pdf_watermark / pdf_watermark — запись и чтение (панель, помощник);
--    перенос из v3 — через set_pdf_watermark (src/v4/transfer/shop-carry.ts);
--  * cabinet_file_stamp — для скачивания из кабинета: включён ли знак, кто
--    покупатель (имя, Telegram ID) и номер последнего заказа на этот файл.
--    Права те же, что у cabinet_file: живая ссылка и действующий доступ.
-- Схема public не меняется. Файлы 001–168 не меняем.

alter table v4.shops add column if not exists pdf_watermark boolean not null default false;

create or replace function v4.set_pdf_watermark(p_bot_id uuid, p_on boolean)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  update v4.shops set pdf_watermark = coalesce(p_on, false) where bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  return coalesce(p_on, false);
end $$;

create or replace function v4.pdf_watermark(p_bot_id uuid)
returns boolean language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce((select pdf_watermark from v4.shops where bot_id = p_bot_id), false)
$$;

create or replace function v4.cabinet_file_stamp(p_bot_id uuid, p_token_sha256 text, p_file_id uuid,
                                                 p_now timestamptz default now())
returns table (watermark boolean, buyer_id uuid, buyer_name text, telegram_id text, order_no bigint)
language sql stable as $$
  select s.pdf_watermark, l.buyer_id, b.name,
         (select c.external_id from v4.buyer_channels c
          where c.bot_id = l.bot_id and c.buyer_id = l.buyer_id and c.channel = 'telegram'
          order by c.created_at, c.external_id limit 1),
         (select o.no from v4.access a
          join v4.products p on p.id = a.product_id
          join v4.orders o on o.bot_id = a.bot_id and o.id = a.order_id
          where a.bot_id = l.bot_id and a.buyer_id = l.buyer_id
            and (a.product_id = f.product_id or p.parent_id = f.product_id)
            and a.status = 'active' and (a.ends_at is null or a.ends_at > p_now)
          order by a.created_at desc, a.id limit 1)
  from v4.cabinet_links l
  join v4.product_files f on f.bot_id = l.bot_id and f.id = p_file_id and f.removed_at is null
  join v4.shops s on s.bot_id = l.bot_id
  join v4.buyers b on b.bot_id = l.bot_id and b.id = l.buyer_id
  where l.token_sha256 = lower(p_token_sha256) and l.bot_id = p_bot_id and l.expires_at > p_now
    and exists (select 1 from v4.access a join v4.products p on p.id = a.product_id
                where a.bot_id = l.bot_id and a.buyer_id = l.buyer_id
                  and (a.product_id = f.product_id or p.parent_id = f.product_id)
                  and a.status = 'active' and (a.ends_at is null or a.ends_at > p_now))
$$;

revoke all on function v4.set_pdf_watermark(uuid, boolean), v4.pdf_watermark(uuid)
  from public, anon, authenticated;
grant execute on function v4.set_pdf_watermark(uuid, boolean), v4.pdf_watermark(uuid)
  to service_role, tenant_bot;
revoke all on function v4.cabinet_file_stamp(uuid, text, uuid, timestamptz)
  from public, anon, authenticated, tenant_bot;
grant execute on function v4.cabinet_file_stamp(uuid, text, uuid, timestamptz) to service_role;

select v4.bump_schema(169);

-- Проверка (должно вернуть 169, 3 и false у любого магазина):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('set_pdf_watermark', 'pdf_watermark', 'cabinet_file_stamp');
-- select pdf_watermark from v4.shops limit 1;
