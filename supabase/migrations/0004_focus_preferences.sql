create table public.focus_preferences (
  block_id uuid not null references public.schedule_blocks(id) on delete cascade,
  run_started_at timestamptz not null,
  preferences jsonb not null check (jsonb_typeof(preferences) = 'object'),
  primary key (block_id, run_started_at)
);

alter table public.focus_preferences enable row level security;
create policy own_block on public.focus_preferences for all to authenticated
  using (
    exists (select 1 from public.schedule_blocks b
      where b.id = block_id and b.user_id = (select auth.uid()))
  )
  with check (
    exists (select 1 from public.schedule_blocks b
      where b.id = block_id and b.user_id = (select auth.uid()))
  );
grant select, insert, update on public.focus_preferences to authenticated;
