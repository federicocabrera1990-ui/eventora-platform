alter table public.messages alter column status set default 'approved';

update public.messages
set status = 'approved'
where status = 'pending';

drop policy if exists "Guests submit pending messages to open events" on public.messages;
drop policy if exists "Guests publish messages to open events" on public.messages;
create policy "Guests publish messages to open events"
  on public.messages for insert to anon, authenticated
  with check (
    status = 'approved'
    and public.can_submit_message(event_id, photo_path)
  );

drop policy if exists "Owners moderate their event messages" on public.messages;
