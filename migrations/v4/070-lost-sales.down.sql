drop function if exists v4.lost_report_last(uuid);
drop function if exists v4.drop_lost_report(uuid, date);
drop function if exists v4.finish_lost_report(uuid, date, text, integer, jsonb, bigint, timestamptz);
drop function if exists v4.claim_lost_report(uuid, date, text, timestamptz);
drop function if exists v4.lost_talks(uuid, timestamptz, timestamptz, integer);
drop table if exists v4.lost_reports;
