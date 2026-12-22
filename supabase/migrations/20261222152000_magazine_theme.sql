alter table public.events
  drop constraint if exists events_live_theme_check;

alter table public.events
  add constraint events_live_theme_check
  check (live_theme in ('neon', 'elegant', 'fiesta', 'purple', 'magazine'));
