-- Quarterly scorecard reviews: one per person per quarter, with topics to discuss (added any time
-- before the meeting), what was covered, next steps, and the scores on the day it was held.
create table if not exists team_reviews (
  agency_id uuid not null references agencies on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  quarter text not null check (quarter ~ '^[0-9]{4}-Q[1-4]$'),
  held_on date,
  topics jsonb not null default '[]',       -- [{ id, text, done }]
  wins text not null default '',
  improve text not null default '',
  next_steps text not null default '',
  private_note text not null default '',    -- never shown to the person
  shared boolean not null default false,    -- shown wherever their scorecard is shared
  scores jsonb,                             -- { scorecard, accountsHealth, overall } when it was held
  updated_at timestamptz not null default now(),
  primary key (agency_id, user_id, quarter)
);
alter table team_reviews enable row level security;
-- The person never reads this table directly (it holds the private note); the portal's server
-- shows them a shared review without it.
drop policy if exists team_reviews_viewers on team_reviews;
create policy team_reviews_viewers on team_reviews for all
  using (can_see_scorecards(agency_id)) with check (can_see_scorecards(agency_id));
