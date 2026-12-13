-- Откат 139: кружок товара. Колонки с путями удаляются, сами файлы остаются в хранилище.
drop function if exists v4.remember_video_note(uuid, uuid, text, text);
drop function if exists v4.product_video_note(uuid, uuid);
drop function if exists v4.set_product_video_note(uuid, uuid, text);
alter table v4.products drop column if exists video_note_file_id;
alter table v4.products drop column if exists video_note_path;
