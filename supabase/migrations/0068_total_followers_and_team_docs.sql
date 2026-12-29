-- 1. "Total followers" on every social client's weekly scorecard, so follower growth on the team
--    scorecards is measured from each account's full count. It never changes a client's color.
-- 2. Documents for a teammate (say, their focus areas): added on their scorecard page by whoever can
--    see team scorecards, and shown to that teammate on their own dashboard.
-- 3. Sharing one person's scorecard, view only, with that person or with chosen admins.

-- Adds any template KPIs a client doesn't have yet. Ones already there (or edited) are left alone.
create or replace function seed_health_template(c uuid) returns void
language sql security definer set search_path = public as $$
  insert into kpis (agency_id, client_id, name, unit, higher_is_better, good, better, best, benchmark, position, template_key, category, choices, cadence)
  select cl.agency_id, cl.id, t.name, 'number', true, t.good, t.better, t.best, t.benchmark, t.pos, t.key, t.category, t.choices, case when t.key in ('updates', 'followers_total') then 'weekly' else 'monthly' end
  from clients cl,
  (values
    ('updates',      'Communication', 'Mon/Fri updates sent',                         1, 2, 2,  null::text, array['All sent', '1 missed', '2+ missed'], -100),
    ('followers_total', 'Social',     'Total followers',                              0, 0, 0,  'The full follower count on their main account, not new followers this week. Not part of their color.', null, -99),
    ('response',     'Communication', 'Client response time',                         1, 2, 2,  null, array['Within 2 business days', '3–5 days', '5+ days or no reply'], -99),
    ('checkin',      'Relationship',  'Monthly check-in held',                        1, 2, 2,  null, array['Held', 'Rescheduled', 'Missed'], -98),
    ('satisfaction', 'Relationship',  'Satisfaction score (1–10)',                    6, 8, 10, 'Asked on the monthly call.', null, -97),
    ('contact',      'Relationship',  'Point of contact',                             1, 2, 2,  null, array['Stable', 'New contact (under 60 days)', 'Contact left, no replacement'], -96),
    ('deadlines',    'Delivery',      'Our deadlines met',                            1, 2, 2,  null, array['All met', '1 missed', '2+ missed'], -95),
    ('assets',       'Delivery',      'Client delivers assets and approvals on time', 1, 2, 2,  null, array['On time', 'Some delays', 'Blocking our work'], -94),
    ('invoices',     'Financial',     'Invoices paid on time',                        1, 2, 2,  null, array['On time', 'Under 30 days late', '30+ days late'], -93),
    ('renewal',      'Gut check',     'Account lead''s renewal confidence (1–5)',     3, 4, 5,  null, null, -92)
  ) as t(key, category, name, good, better, best, benchmark, choices, pos)
  where cl.id = c
  on conflict (client_id, template_key) where template_key is not null do nothing;
$$;
revoke execute on function seed_health_template(uuid) from public, anon, authenticated;

select seed_health_template(id) from clients where 'social' = any(services);

create table if not exists team_documents (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies on delete cascade,
  user_id uuid not null references auth.users on delete cascade,   -- who it's for
  title text not null,
  file_path text not null,
  file_name text not null,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists team_documents_user on team_documents (agency_id, user_id);
alter table team_documents enable row level security;
drop policy if exists team_documents_read on team_documents;
create policy team_documents_read on team_documents for select
  using ((user_id = auth.uid() and is_agency_member(agency_id)) or can_see_scorecards(agency_id));
drop policy if exists team_documents_add on team_documents;
create policy team_documents_add on team_documents for insert with check (can_see_scorecards(agency_id));
drop policy if exists team_documents_remove on team_documents;
create policy team_documents_remove on team_documents for delete using (can_see_scorecards(agency_id));

-- Files live at <agency>/<file>. One file can be for several people.
insert into storage.buckets (id, name, public) values ('team-docs', 'team-docs', false) on conflict (id) do nothing;
drop policy if exists "team docs readable" on storage.objects;
create policy "team docs readable" on storage.objects for select using (
  bucket_id = 'team-docs' and (
    can_see_scorecards(((storage.foldername(name))[1])::uuid)
    or exists (select 1 from team_documents d where d.file_path = storage.objects.name and d.user_id = auth.uid())
  )
);
drop policy if exists "team docs upload" on storage.objects;
create policy "team docs upload" on storage.objects for insert with check (
  bucket_id = 'team-docs' and can_see_scorecards(((storage.foldername(name))[1])::uuid)
);
drop policy if exists "team docs remove" on storage.objects;
create policy "team docs remove" on storage.objects for delete using (
  bucket_id = 'team-docs' and can_see_scorecards(((storage.foldername(name))[1])::uuid)
);

-- Who else can view one person's scorecard. Only the owner changes this.
create table if not exists team_scorecard_shares (
  agency_id uuid not null references agencies on delete cascade,
  user_id uuid not null references auth.users on delete cascade,     -- whose scorecard
  viewer_id uuid not null references auth.users on delete cascade,   -- who can view it
  created_at timestamptz not null default now(),
  primary key (agency_id, user_id, viewer_id)
);
alter table team_scorecard_shares enable row level security;
drop policy if exists team_scorecard_shares_read on team_scorecard_shares;
create policy team_scorecard_shares_read on team_scorecard_shares for select
  using ((viewer_id = auth.uid() and is_agency_member(agency_id)) or can_see_scorecards(agency_id));
drop policy if exists team_scorecard_shares_owner on team_scorecard_shares;
create policy team_scorecard_shares_owner on team_scorecard_shares for all
  using (exists (select 1 from agencies g where g.id = agency_id and g.owner_id = auth.uid()))
  with check (exists (select 1 from agencies g where g.id = agency_id and g.owner_id = auth.uid()));
