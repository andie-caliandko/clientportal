-- Notes on a scorecard for a month, from admins and from the person themselves.
--   by_admin: posted by an admin, rather than by the person whose scorecard it is
--   private:  only for people who see every scorecard; never the person
create table if not exists team_scorecard_notes (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies on delete cascade,
  user_id uuid not null references auth.users on delete cascade,     -- whose scorecard
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  author_id uuid not null references auth.users on delete cascade,
  by_admin boolean not null,
  private boolean not null default false,
  body text not null check (length(body) between 1 and 8000),
  created_at timestamptz not null default now()
);
create index if not exists team_scorecard_notes_person on team_scorecard_notes (agency_id, user_id, month);
alter table team_scorecard_notes enable row level security;
-- Posted notes show wherever the scorecard is shared; private ones only to those who see every scorecard.
drop policy if exists team_scorecard_notes_read on team_scorecard_notes;
create policy team_scorecard_notes_read on team_scorecard_notes for select using (
  can_see_scorecards(agency_id)
  or (not private and is_agency_member(agency_id) and exists (
    select 1 from team_scorecard_shares s where s.agency_id = team_scorecard_notes.agency_id and s.user_id = team_scorecard_notes.user_id and s.viewer_id = auth.uid()))
);
-- Always in your own name. The person can add to their own scorecard once it's shared with them.
drop policy if exists team_scorecard_notes_add on team_scorecard_notes;
create policy team_scorecard_notes_add on team_scorecard_notes for insert with check (
  author_id = auth.uid() and (
    (can_see_scorecards(agency_id) and by_admin)
    or (user_id = auth.uid() and not by_admin and not private and is_agency_member(agency_id) and exists (
      select 1 from team_scorecard_shares s where s.agency_id = team_scorecard_notes.agency_id and s.user_id = auth.uid() and s.viewer_id = auth.uid()))
  )
);
drop policy if exists team_scorecard_notes_remove on team_scorecard_notes;
create policy team_scorecard_notes_remove on team_scorecard_notes for delete using (author_id = auth.uid() and is_agency_member(agency_id));
