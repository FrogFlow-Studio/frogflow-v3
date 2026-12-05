drop function if exists v4.grant_referral_bonus(uuid, uuid, bigint);
drop function if exists v4.save_referral(uuid, uuid, uuid);
drop function if exists v4.redeem_gift(uuid, text, uuid, uuid);
drop function if exists v4.issue_gift(uuid, text, bigint, text, uuid);
drop table if exists v4.referral_bonuses;
drop table if exists v4.referrals;
drop table if exists v4.gift_redemptions;
drop table if exists v4.gift_codes;
