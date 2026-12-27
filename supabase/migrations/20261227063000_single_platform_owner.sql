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

revoke all on function public.is_platform_owner() from public;
grant execute on function public.is_platform_owner() to authenticated;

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
    and exists (
      select 1 from public.events e
      where e.id = event_id and e.owner_id = (select auth.uid())
    )
  );

drop policy if exists "Owners moderate their event messages" on public.messages;
drop policy if exists "Owners delete their event messages" on public.messages;
create policy "Platform owner deletes event messages"
  on public.messages for delete to authenticated
  using (
    public.is_platform_owner()
    and exists (
      select 1 from public.events e
      where e.id = event_id and e.owner_id = (select auth.uid())
    )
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
