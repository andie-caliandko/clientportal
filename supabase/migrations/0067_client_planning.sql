-- Look-ahead planning: a planning board inside each client.
-- Plans sit in a month (Final / Lock / Shape / Ideas as the month gets closer),
-- each quarter has a theme and big ideas, and tasks can belong to a plan.
-- Turned on one client at a time while it's being tested.

alter table clients add column if not exists planning_enabled boolean not null default false;

create table if not exists client_plans (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies on delete cascade,
  client_id uuid not null references clients on delete cascade,
  -- The month it belongs to, always the 1st (2027-02-01).
  month date not null,
  title text not null,
  kind text not null default 'campaign' check (kind in ('campaign', 'content', 'launch', 'shoot', 'other')),
  status text not null default 'idea' check (status in ('idea', 'planning', 'confirmed')),
  owner_id uuid references auth.users on delete set null,
  -- Shown to the client on their Planning page.
  shared boolean not null default true,
  big_idea boolean not null default false,
  -- "Feb 1–14", "Shoot Wed, Mar 4"
  dates text,
  note text,
  -- How it went, once the month is over.
  result text,
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists client_plans_client_month on client_plans (client_id, month);
alter table client_plans enable row level security;
-- The team on the account sees every plan; the client sees only shared ones.
drop policy if exists client_plans_read on client_plans;
create policy client_plans_read on client_plans for select
  using (is_client_staff(client_id) or (shared and is_client_user(client_id)));

create table if not exists client_quarters (
  client_id uuid not null references clients on delete cascade,
  agency_id uuid not null references agencies on delete cascade,
  -- "2027-Q1"
  quarter text not null check (quarter ~ '^\d{4}-Q[1-4]$'),
  theme text,
  summary text,
  -- [{ "title": "Valentine's pre-orders", "when": "February" }]
  big_ideas jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  primary key (client_id, quarter)
);
alter table client_quarters enable row level security;
drop policy if exists client_quarters_read on client_quarters;
create policy client_quarters_read on client_quarters for select using (is_client_staff(client_id) or is_client_user(client_id));

-- Tasks made from a plan. Deleting the plan keeps the task.
alter table tasks add column if not exists plan_id uuid references client_plans on delete set null;
create index if not exists tasks_plan on tasks (plan_id) where plan_id is not null;

-- All changes go through the portal's server, which checks who's allowed.
