-- =====================================================================
-- SVC Buildathon 2026 — Project Submission Portal
-- Run once in Supabase: Dashboard → SQL Editor → New query → paste → Run.
-- Safe to re-run (idempotent).
--
-- Security model
--   * Every table has Row Level Security ON and NO policies, so the public
--     anon/authenticated roles can neither read nor write anything.
--   * Only the website's server functions (using the service-role key, which
--     bypasses RLS and lives only in Vercel env vars) touch this data.
--   * The storage bucket is PRIVATE with no storage policies: files can only
--     be uploaded through one-time signed upload URLs issued by the server and
--     read through short-lived signed URLs issued to logged-in admins.
-- =====================================================================

-- ---------- Submissions -------------------------------------------------
create table if not exists public.buildathon_submissions (
  id                 uuid primary key default gen_random_uuid(),
  reference_id       text not null unique,
  team_id            text not null unique,           -- normalised UPPERCASE; one submission per team
  team_name          text not null,
  leader_name        text not null,
  leader_email       text not null,
  leader_phone       text not null,
  organization       text not null default '',
  member_count       integer check (member_count between 1 and 10),
  members            text not null default '',
  problem_statement  text not null check (problem_statement in ('PS01', 'PS02')),
  focus_area         text not null default '',
  project_title      text not null,
  description        text not null,
  technologies       text not null default '',
  ai_models          text not null default '',
  github_url         text not null,
  live_url           text not null default '',
  demo_video_url     text not null default '',
  files              jsonb not null default '[]'::jsonb, -- [{kind, path, name, size, mime}]
  status             text not null default 'submitted'
                       check (status in ('submitted', 'under_review', 'shortlisted', 'rejected')),
  admin_notes        text not null default '',
  update_count       integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists buildathon_submissions_ps_idx      on public.buildathon_submissions (problem_statement);
create index if not exists buildathon_submissions_status_idx  on public.buildathon_submissions (status);
create index if not exists buildathon_submissions_created_idx on public.buildathon_submissions (created_at desc);

-- ---------- Upload sessions (ties signed upload URLs to one team) --------
create table if not exists public.buildathon_upload_sessions (
  id          uuid primary key,
  team_id     text not null,
  mode        text not null check (mode in ('new', 'update')),
  files       jsonb not null default '[]'::jsonb,  -- paths the server signed for this session
  used        boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists buildathon_upload_sessions_team_idx on public.buildathon_upload_sessions (team_id);

-- ---------- Settings (single row, editable from the admin dashboard) -----
create table if not exists public.buildathon_settings (
  id                 integer primary key default 1 check (id = 1),
  submissions_open   boolean not null default true,
  deadline           timestamptz,                  -- null = no deadline
  allow_updates      boolean not null default true,
  updated_at         timestamptz not null default now(),
  updated_by         text not null default ''
);
insert into public.buildathon_settings (id) values (1) on conflict (id) do nothing;

-- ---------- Admin allow-list ---------------------------------------------
-- Admins sign in with a Supabase Auth account (Authentication → Users → Add user)
-- AND their email must be listed here.
create table if not exists public.buildathon_admins (
  email       text primary key check (email = lower(email)),
  created_at  timestamptz not null default now()
);
-- Example (replace with real admin emails, lowercase):
-- insert into public.buildathon_admins (email) values ('admin@svctechai.com') on conflict do nothing;

-- ---------- Keep updated_at fresh ----------------------------------------
create or replace function public.buildathon_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists buildathon_submissions_touch on public.buildathon_submissions;
create trigger buildathon_submissions_touch
  before update on public.buildathon_submissions
  for each row execute function public.buildathon_touch_updated_at();

-- ---------- Row Level Security: ON, no policies = server-only access ------
alter table public.buildathon_submissions     enable row level security;
alter table public.buildathon_upload_sessions enable row level security;
alter table public.buildathon_settings        enable row level security;
alter table public.buildathon_admins          enable row level security;

revoke all on public.buildathon_submissions, public.buildathon_upload_sessions,
              public.buildathon_settings, public.buildathon_admins
  from anon, authenticated;

-- ---------- Private storage bucket --------------------------------------
-- 50 MB per file (Supabase Free plan maximum). Types match what the website
-- sends; the server additionally checks each file's real content (magic bytes).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'buildathon-submissions',
  'buildathon-submissions',
  false,
  52428800,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/zip',
    'image/png',
    'image/jpeg'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
-- No storage.objects policies are created for this bucket on purpose.
