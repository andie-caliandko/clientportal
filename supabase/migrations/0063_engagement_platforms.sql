-- Which platforms each day's engagement was on (Instagram, Facebook, LinkedIn, TikTok, Pinterest).
alter table engagement_logs add column if not exists platforms text[] not null default '{}';
