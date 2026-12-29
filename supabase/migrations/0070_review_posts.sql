-- Posting a quarterly review: a copy of the review (with its notes) as it stood when it was posted.
-- The person sees only this copy, so drafts and later edits stay hidden until it's posted again.
create table if not exists team_review_posts (
  agency_id uuid not null references agencies on delete cascade,
  user_id uuid not null references auth.users on delete cascade,   -- whose review
  quarter text not null check (quarter ~ '^[0-9]{4}-Q[1-4]$'),
  content jsonb not null,   -- { held_on, topics, wins, improve, next_steps, note, scores }
  posted_at timestamptz not null default now(),
  primary key (agency_id, user_id, quarter)
);
alter table team_review_posts enable row level security;
drop policy if exists team_review_posts_read on team_review_posts;
create policy team_review_posts_read on team_review_posts for select using (
  can_see_scorecards(agency_id)
  or (is_agency_member(agency_id) and (
    user_id = auth.uid()
    or exists (select 1 from team_scorecard_shares s where s.agency_id = team_review_posts.agency_id and s.user_id = team_review_posts.user_id and s.viewer_id = auth.uid())
  ))
);
drop policy if exists team_review_posts_write on team_review_posts;
create policy team_review_posts_write on team_review_posts for all
  using (can_see_scorecards(agency_id)) with check (can_see_scorecards(agency_id));
