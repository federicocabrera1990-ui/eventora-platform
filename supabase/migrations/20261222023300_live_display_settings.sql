alter table public.events
  add column live_theme text not null default 'neon',
  add column slideshow_interval integer not null default 8,
  add constraint events_live_theme_check
    check (live_theme in ('neon', 'elegant', 'fiesta')),
  add constraint events_slideshow_interval_check
    check (slideshow_interval in (5, 8, 12, 15));

drop function public.get_public_event(uuid);

create function public.get_public_event(p_public_id uuid)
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

revoke all on function public.get_public_event(uuid) from public;
grant execute on function public.get_public_event(uuid) to anon, authenticated;
