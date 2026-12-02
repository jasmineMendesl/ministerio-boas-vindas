begin;

alter table public.pertencer_events add column event_time time;

create function public.admin_update_pertencer_event(
  p_event_id uuid, p_event_date date, p_title text, p_event_time time
)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.admin_update_pertencer_event(p_event_id, p_event_date, p_title);
  update public.pertencer_events set event_time = p_event_time where id = p_event_id;
end;
$$;

revoke all on function public.admin_update_pertencer_event(uuid, date, text, time) from public, anon, authenticated;
grant execute on function public.admin_update_pertencer_event(uuid, date, text, time) to authenticated;

alter table public.ministry_schedule_read_confirmations
  drop constraint ministry_schedule_read_confirmations_check,
  add column pertencer_event_id uuid references public.pertencer_events(id) on delete cascade,
  add check (num_nonnulls(schedule_id, extra_schedule_id, pertencer_event_id) = 1),
  add unique (pertencer_event_id, volunteer_profile_id);

-- Keep the two-argument RPC for existing weekly and extra schedule clients.
create function public.confirm_ministry_schedule_reading(
  p_schedule_id uuid, p_extra_schedule_id uuid, p_pertencer_event_id uuid
)
returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare
  viewer_id uuid := (select auth.uid());
  reading_time timestamptz;
begin
  if p_pertencer_event_id is null then
    return public.confirm_ministry_schedule_reading(p_schedule_id, p_extra_schedule_id);
  end if;
  if viewer_id is null or not public.has_any_role(array['admin', 'team']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'Not authorized';
  end if;
  if p_schedule_id is not null or p_extra_schedule_id is not null then
    raise exception using errcode = '22023', message = 'Select one schedule';
  end if;

  perform 1 from public.pertencer_events e
  join public.pertencer_agenda_items a on a.event_id = e.id
  where e.id = p_pertencer_event_id and e.closed_at is null and a.volunteer_profile_id = viewer_id
  limit 1 for share of e, a;
  if not found then
    raise exception using errcode = '42501', message = 'Open Pertencer assignment required';
  end if;

  insert into public.ministry_schedule_read_confirmations (pertencer_event_id, volunteer_profile_id)
  values (p_pertencer_event_id, viewer_id)
  on conflict (pertencer_event_id, volunteer_profile_id) do nothing;
  select confirmed_at into reading_time from public.ministry_schedule_read_confirmations
  where pertencer_event_id = p_pertencer_event_id and volunteer_profile_id = viewer_id;
  return reading_time;
end;
$$;

revoke all on function public.confirm_ministry_schedule_reading(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.confirm_ministry_schedule_reading(uuid, uuid, uuid) to authenticated;

commit;
