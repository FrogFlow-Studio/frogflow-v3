-- Откат 095: награды за приглашение снова нет, delete у ролей возвращается как в 077.
drop trigger if exists fulfillment_steps_referral on v4.fulfillment_steps;
drop trigger if exists order_events_referral on v4.order_events;
drop function if exists v4.referral_on_handed();
drop function if exists v4.referral_on_order_event();
drop function if exists v4.referral_stats(uuid, uuid);
drop function if exists v4.referral_reward(uuid, uuid);
drop function if exists v4.referral_join(uuid, uuid, text, text, integer);
drop function if exists v4.referral_code(text, uuid, uuid);
alter table v4.referrals
  drop column if exists rewarded_at,
  drop column if exists created_at,
  drop column if exists reward_code,
  drop column if exists welcome_code,
  drop column if exists percent,
  drop column if exists status;
grant delete on v4.gift_codes, v4.gift_redemptions, v4.referrals, v4.referral_bonuses
  to service_role, tenant_bot;

update v4.schema_version set version = 94, updated_at = now() where id and version = 95;
