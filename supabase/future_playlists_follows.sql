-- Optional Future Draft: Playlists & Mutual Follow Tables
-- Note: In current NOCTY Android & NOCTY Windows v1, playlists and follow/unfollow
-- are persisted locally in storage until this schema is deployed simultaneously
-- to both Supabase projects.

create extension if not exists "pgcrypto";

create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  description text default '',
  source_platform text,
  source_playlist_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.playlist_tracks (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  track_id text not null,
  video_id text,
  title text not null,
  artist text not null,
  album text,
  cover_url text,
  duration_sec integer not null default 0,
  source_platform text default 'stream',
  position integer not null default 0,
  added_at timestamptz not null default now(),
  constraint uq_playlist_track unique (playlist_id, track_id)
);

create table if not exists public.user_follows (
  id uuid primary key default gen_random_uuid(),
  follower_id uuid not null,
  following_id uuid not null,
  created_at timestamptz not null default now(),
  constraint uq_user_follow unique (follower_id, following_id),
  constraint chk_no_self_follow check (follower_id <> following_id)
);

alter table public.playlists enable row level security;
alter table public.playlist_tracks enable row level security;
alter table public.user_follows enable row level security;

create policy "playlists_own_all"
  on public.playlists for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "playlist_tracks_own_all"
  on public.playlist_tracks for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "user_follows_read_auth"
  on public.user_follows for select
  to authenticated
  using (true);

create policy "user_follows_insert_own"
  on public.user_follows for insert
  to authenticated
  with check (auth.uid() = follower_id);

create policy "user_follows_delete_own"
  on public.user_follows for delete
  to authenticated
  using (auth.uid() = follower_id);
