-- Pay & commission (CEO view): pay rates, commission rules, the calculator's numbers,
-- shoot package margins, and a payout log. The owner chooses who else can open it.
alter table agencies add column if not exists pay_shared_with uuid[] not null default '{}';
-- People who see everyone's payouts and can mark them paid (otherwise only their own).
alter table agencies add column if not exists pay_managers uuid[] not null default '{}';

-- One row per agency: rates, rules, calculator numbers and shoot packages, as the owner sets them.
create table if not exists pay_settings (
  agency_id uuid primary key references agencies on delete cascade,
  rates jsonb not null default '[]',
  rules jsonb not null default '[]',
  calculator jsonb not null default '{}',
  shoot jsonb not null default '{}',
  updated_by uuid references auth.users,
  updated_at timestamptz not null default now()
);
alter table pay_settings enable row level security;

-- Every payout owed or paid to someone on the team (or the owner).
create table if not exists payouts (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies on delete cascade,
  day date not null,
  member_id uuid references auth.users,
  member_name text not null,
  kind text not null,
  client_id uuid references clients on delete set null,
  client_name text,
  amount numeric(12,2) not null default 0,
  paid boolean not null default false,
  paid_on date,
  note text,
  created_by uuid references auth.users,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists payouts_agency_day on payouts (agency_id, day desc);
create index if not exists payouts_member on payouts (member_id);
alter table payouts enable row level security;
-- No policies: everything goes through the portal's server, which checks who's allowed.
