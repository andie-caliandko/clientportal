-- Events clients put on their portal calendar so the team knows what's coming up
-- (a launch, a trip, an open house). Either side can add, move or remove them.
create table if not exists client_events (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies on delete cascade,
  client_id uuid not null references clients on delete cascade,
  title text not null,
  event_date date not null,
  event_time time,
  note text,
  created_by uuid references auth.users,
  updated_by uuid references auth.users,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists client_events_client_date on client_events (client_id, event_date);
alter table client_events enable row level security;
-- The client and the team on the account can see them.
drop policy if exists client_events_read on client_events;
create policy client_events_read on client_events for select using (is_client_user(client_id) or is_client_staff(client_id));
-- All changes go through the portal's server, which checks who's allowed.
