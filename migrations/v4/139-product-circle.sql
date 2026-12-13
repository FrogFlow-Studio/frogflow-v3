-- 139: карточка товара с видео-кружком в Telegram (этап 10.8). Продавец
-- загружает короткое квадратное видео (mp4) к товару; при открытии карточки в
-- Telegram под ней приходит кружок. Telegram не принимает кружок ссылкой —
-- первый раз файл загружается, его file_id запоминается и дальше шлётся он.

alter table v4.products add column if not exists video_note_path text;
alter table v4.products add column if not exists video_note_file_id text;

-- Кружок товара: путь под префиксом своего магазина; null или '' — убрать.
-- Новый путь сбрасывает запомненный file_id.
create or replace function v4.set_product_video_note(p_bot_id uuid, p_product_id uuid, p_path text)
returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  if coalesce(p_path, '') <> '' and (left(p_path, 37) <> p_bot_id::text || '/' or p_path like '%..%') then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  update v4.products
     set video_note_path = nullif(p_path, ''),
         video_note_file_id = case when video_note_path is not distinct from nullif(p_path, '')
                                   then video_note_file_id end
   where bot_id = p_bot_id and id = p_product_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  return true;
end $$;

create or replace function v4.product_video_note(p_bot_id uuid, p_product_id uuid)
returns table (path text, file_id text) language sql stable security invoker set search_path = v4, pg_temp as $$
  select video_note_path, video_note_file_id from v4.products
   where bot_id = p_bot_id and id = p_product_id and video_note_path is not null
$$;

-- Запомнить file_id после первой загрузки — только для того же пути (продавец
-- мог сменить кружок, пока файл шёл).
create or replace function v4.remember_video_note(
  p_bot_id uuid, p_product_id uuid, p_path text, p_file_id text
) returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  if coalesce(p_file_id, '') = '' then return false; end if;
  update v4.products set video_note_file_id = p_file_id
   where bot_id = p_bot_id and id = p_product_id and video_note_path = p_path;
  return found;
end $$;

revoke all on function
  v4.set_product_video_note(uuid, uuid, text),
  v4.product_video_note(uuid, uuid),
  v4.remember_video_note(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function
  v4.set_product_video_note(uuid, uuid, text),
  v4.product_video_note(uuid, uuid),
  v4.remember_video_note(uuid, uuid, text, text)
  to service_role, tenant_bot;

select v4.bump_schema(139);

-- Проверка (должно вернуть 139 и 2):
-- select v4.schema_version();
-- select count(*) from information_schema.columns where table_schema = 'v4'
--   and table_name = 'products' and column_name in ('video_note_path', 'video_note_file_id');
