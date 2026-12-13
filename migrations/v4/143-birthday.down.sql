-- Откат 143: поздравления с днём рождения. Поставленные уведомления остаются.
drop function if exists v4.carry_birthday(uuid, text, text, text);
drop function if exists v4.queue_birthdays(uuid, timestamptz);
drop function if exists v4.buyer_birthdays(uuid, uuid[]);
drop function if exists v4.set_buyer_birthday(uuid, uuid, text);
drop function if exists v4.birthday_greeting_settings(uuid);
drop function if exists v4.set_birthday_greeting(uuid, boolean, text, text);
drop table if exists v4.birthday_greeting;
alter table v4.buyers drop column if exists birthday;
update v4.schema_version set version = 142, updated_at = now() where id and version = 143;
