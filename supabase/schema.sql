create extension if not exists pgcrypto;

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  public_id uuid not null unique default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  description text check (description is null or char_length(description) <= 1000),
  event_date timestamptz,
  is_open boolean not null default true,
  live_theme text not null default 'neon' check (live_theme in ('neon', 'elegant', 'fiesta', 'purple', 'magazine')),
  slideshow_interval integer not null default 8 check (slideshow_interval in (5, 8, 12, 15)),
  created_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  guest_name text check (guest_name is null or char_length(guest_name) <= 80),
  content text check (content is null or char_length(content) <= 1000),
  photo_path text,
  status text not null default 'approved' check (status in ('pending', 'approved')),
  created_at timestamptz not null default now(),
  constraint messages_have_content_or_photo check (
    nullif(btrim(content), '') is not null or photo_path is not null
  )
);

alter table public.messages alter column status set default 'approved';
update public.messages set status = 'approved' where status = 'pending';

create index if not exists events_owner_created_idx on public.events (owner_id, created_at desc);
create index if not exists messages_event_status_created_idx on public.messages (event_id, status, created_at desc);

create table if not exists public.platform_owner (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null references auth.users (id) on delete cascade
);

alter table public.platform_owner enable row level security;
revoke all on table public.platform_owner from anon, authenticated;

insert into public.platform_owner (singleton, user_id)
select true, (array_agg(owner_id))[1]
from (select distinct owner_id from public.events) as existing_owners
having count(*) = 1
on conflict (singleton) do nothing;

create or replace function public.is_platform_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.platform_owner p
    where p.singleton and p.user_id = (select auth.uid())
  );
$$;

create or replace function public.get_public_event(p_public_id uuid)
returns table (
  id uuid,
  public_id uuid,
  title text,
  description text,
  event_date timestamptz,
  is_open boolean,
  live_theme text,
  slideshow_interval integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    e.id,
    e.public_id,
    e.title,
    e.description,
    e.event_date,
    e.is_open,
    e.live_theme,
    e.slideshow_interval
  from public.events e
  where e.public_id = p_public_id;
$$;

create or replace function public.get_approved_messages(p_public_id uuid)
returns table (
  id uuid,
  event_id uuid,
  guest_name text,
  content text,
  photo_path text,
  status text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.event_id, m.guest_name, m.content, m.photo_path, m.status, m.created_at
  from public.messages m
  join public.events e on e.id = m.event_id
  where e.public_id = p_public_id and m.status = 'approved'
  order by m.created_at desc;
$$;

create or replace function public.can_submit_message(p_event_id uuid, p_photo_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.events e
    where e.id = p_event_id
      and e.is_open
      and (p_photo_path is null or p_photo_path like e.public_id::text || '/%')
  );
$$;

create or replace function public.can_upload_event_photo(p_public_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.events e
    where e.public_id::text = p_public_id and e.is_open
  );
$$;

revoke all on function public.get_public_event(uuid) from public;
revoke all on function public.get_approved_messages(uuid) from public;
revoke all on function public.can_submit_message(uuid, text) from public;
revoke all on function public.can_upload_event_photo(text) from public;
revoke all on function public.is_platform_owner() from public;
grant execute on function public.get_public_event(uuid) to anon, authenticated;
grant execute on function public.get_approved_messages(uuid) to anon, authenticated;
grant execute on function public.can_submit_message(uuid, text) to anon, authenticated;
grant execute on function public.can_upload_event_photo(text) to anon, authenticated;
grant execute on function public.is_platform_owner() to authenticated;

alter table public.events enable row level security;
alter table public.messages enable row level security;

drop policy if exists "Owners and open events can be read" on public.events;
drop policy if exists "Owners read their events" on public.events;
create policy "Platform owner reads events"
  on public.events for select to authenticated
  using (public.is_platform_owner() and owner_id = (select auth.uid()));

drop policy if exists "Authenticated users create their own events" on public.events;
create policy "Platform owner creates events"
  on public.events for insert to authenticated
  with check (public.is_platform_owner() and owner_id = (select auth.uid()));

drop policy if exists "Owners update their events" on public.events;
create policy "Platform owner updates events"
  on public.events for update to authenticated
  using (public.is_platform_owner() and owner_id = (select auth.uid()))
  with check (public.is_platform_owner() and owner_id = (select auth.uid()));

drop policy if exists "Owners delete their events" on public.events;
create policy "Platform owner deletes events"
  on public.events for delete to authenticated
  using (public.is_platform_owner() and owner_id = (select auth.uid()));

drop policy if exists "Owners and approved messages can be read" on public.messages;
drop policy if exists "Owners read their event messages" on public.messages;
create policy "Platform owner reads event messages"
  on public.messages for select to authenticated
  using (
    public.is_platform_owner()
    and
    exists (
      select 1 from public.events e
      where e.id = event_id and e.owner_id = (select auth.uid())
    )
  );

drop policy if exists "Guests submit pending messages to open events" on public.messages;
drop policy if exists "Guests publish messages to open events" on public.messages;
create policy "Guests publish messages to open events"
  on public.messages for insert to anon, authenticated
  with check (
    status = 'approved'
    and public.can_submit_message(event_id, photo_path)
  );

drop policy if exists "Owners moderate their event messages" on public.messages;
drop policy if exists "Owners delete their event messages" on public.messages;
create policy "Platform owner deletes event messages"
  on public.messages for delete to authenticated
  using (
    public.is_platform_owner()
    and
    exists (select 1 from public.events e where e.id = event_id and e.owner_id = (select auth.uid()))
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-photos', 'event-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Guests upload photos to open events" on storage.objects;
create policy "Guests upload photos to open events"
  on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'event-photos'
    and public.can_upload_event_photo((storage.foldername(name))[1])
  );

drop policy if exists "Owners and approved messages read photos" on storage.objects;
drop policy if exists "Owners read photos from their events" on storage.objects;
create policy "Platform owner reads event photos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'event-photos'
    and public.is_platform_owner()
    and exists (
      select 1 from public.events e
      where e.public_id::text = (storage.foldername(name))[1]
        and e.owner_id = (select auth.uid())
    )
  );

drop policy if exists "Owners delete photos from their events" on storage.objects;
create policy "Platform owner deletes event photos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'event-photos'
    and public.is_platform_owner()
    and exists (
      select 1 from public.events e
      where e.public_id::text = (storage.foldername(name))[1]
        and e.owner_id = (select auth.uid())
    )
  );

alter table public.events replica identity full;
alter table public.messages replica identity full;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end
$$;
