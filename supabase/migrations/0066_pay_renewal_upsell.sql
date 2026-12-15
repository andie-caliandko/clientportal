-- Renewal and upsell commission: whoever manages a client earns a percentage each month
-- the client pays after renewing (on their package), or on what an upsell added.
alter table pay_commissions drop constraint if exists pay_commissions_role_check;
alter table pay_commissions add constraint pay_commissions_role_check
  check (role in ('setter', 'closer', 'setter_closer', 'referral', 'renewal', 'upsell'));
-- For an upsell: how much it added to the client's monthly fee.
alter table pay_commissions add column if not exists amount numeric(12,2);
