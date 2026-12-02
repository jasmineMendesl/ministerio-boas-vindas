begin;

create table public.ministry_schedule_read_confirmations (
  schedule_id uuid references public.ministry_schedules(id) on delete cascade,
  extra_schedule_id uuid references public.ministry_extra_schedules(id) on delete cascade,
  volunteer_profile_id uuid not null references public.profiles(id) on delete cascade,
  confirmed_at timestamptz not null default now(),
  check (num_nonnulls(schedule_id, extra_schedule_id) = 1),
  unique (schedule_id, volunteer_profile_id),
  unique (extra_schedule_id, volunteer_profile_id)
);

alter table public.ministry_schedule_read_confirmations enable row level security;
revoke all on public.ministry_schedule_read_confirmations from public, anon, authenticated;
grant select on public.ministry_schedule_read_confirmations to authenticated;

create policy ministry_schedule_read_confirmations_select
  on public.ministry_schedule_read_confirmations for select to authenticated
  using (
    (select public.has_any_role(array['admin']::public.app_role[]))
    or (volunteer_profile_id = (select auth.uid()) and (select public.has_any_role(array['team']::public.app_role[])))
  );

create function public.confirm_ministry_schedule_reading(
  p_schedule_id uuid default null,
  p_extra_schedule_id uuid default null
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer_id uuid := (select auth.uid());
  reading_time timestamptz;
begin
  if viewer_id is null or not public.has_any_role(array['admin', 'team']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'Not authorized';
  end if;
  if num_nonnulls(p_schedule_id, p_extra_schedule_id) <> 1 then
    raise exception using errcode = '22023', message = 'Select one schedule';
  end if;

  if p_schedule_id is not null then
    perform 1 from public.ministry_schedules s
    join public.ministry_schedule_assignments a on a.schedule_id = s.id
    where s.id = p_schedule_id and s.published_at is not null and a.volunteer_profile_id = viewer_id
    limit 1 for share of s, a;
    if not found then
      raise exception using errcode = '42501', message = 'Published schedule assignment required';
    end if;
    insert into public.ministry_schedule_read_confirmations (schedule_id, volunteer_profile_id)
    values (p_schedule_id, viewer_id)
    on conflict (schedule_id, volunteer_profile_id) do nothing;
    select confirmed_at into reading_time from public.ministry_schedule_read_confirmations
    where schedule_id = p_schedule_id and volunteer_profile_id = viewer_id;
  else
    perform 1 from public.ministry_extra_schedules s
    where s.id = p_extra_schedule_id and viewer_id = any(s.member_ids)
    for share of s;
    if not found then
      raise exception using errcode = '42501', message = 'Extra schedule assignment required';
    end if;
    insert into public.ministry_schedule_read_confirmations (extra_schedule_id, volunteer_profile_id)
    values (p_extra_schedule_id, viewer_id)
    on conflict (extra_schedule_id, volunteer_profile_id) do nothing;
    select confirmed_at into reading_time from public.ministry_schedule_read_confirmations
    where extra_schedule_id = p_extra_schedule_id and volunteer_profile_id = viewer_id;
  end if;
  return reading_time;
end;
$$;

revoke all on function public.confirm_ministry_schedule_reading(uuid, uuid) from public, anon, authenticated;
grant execute on function public.confirm_ministry_schedule_reading(uuid, uuid) to authenticated;

commit;
