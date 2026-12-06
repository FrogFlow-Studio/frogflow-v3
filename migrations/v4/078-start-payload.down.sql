drop function if exists v4.save_referral_by_channel(uuid, uuid, text, text);
drop function if exists v4.note_first_source(uuid, uuid, text);
alter table v4.buyers drop column if exists first_source;
