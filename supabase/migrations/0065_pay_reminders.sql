-- Who earns on which client (setter, closer, both, or a team referral), so the owner
-- gets reminded to pay: each month the client pays, the referral bonus, and month 7.
create table if not exists pay_commissions (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies on delete cascade,
  client_id uuid not null references clients on delete cascade,
  member_id uuid not null references auth.users on delete cascade,
  member_name text not null,
  role text not null check (role in ('setter', 'closer', 'setter_closer', 'referral')),
  signed_on date not null,
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);
create index if not exists pay_commissions_agency on pay_commissions (agency_id);
alter table pay_commissions enable row level security;

-- Reminders already handled (logged as a payout or dismissed), or already announced.
create table if not exists pay_reminder_marks (
  agency_id uuid not null references agencies on delete cascade,
  key text not null,
  status text not null check (status in ('notified', 'logged', 'dismissed')),
  payout_id uuid references payouts on delete set null,
  updated_at timestamptz not null default now(),
  primary key (agency_id, key)
);
alter table pay_reminder_marks enable row level security;
-- No policies: everything goes through the portal's server, which checks who's allowed.
