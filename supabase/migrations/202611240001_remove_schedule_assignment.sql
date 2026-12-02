begin;

-- Remove dependent assignments first so the existing guard remains in effect.
create function public.remove_ministry_schedule_assignment(p_assignment_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target public.ministry_schedule_assignments;
begin
  if (select auth.uid()) is null or not public.has_any_role(array['admin']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'Not authorized';
  end if;

  select * into target
  from public.ministry_schedule_assignments
  where id = p_assignment_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'Schedule assignment not found';
  end if;

  if target.ministry_role in ('portaria', 'seat_direction') then
    delete from public.ministry_schedule_assignments
    where schedule_id = target.schedule_id
      and volunteer_profile_id = target.volunteer_profile_id
      and ministry_role in ('leader', 'support', 'media', 'opening_prayer', 'male_welcoming', 'female_welcoming', 'equipment_check', 'app_closing');
  end if;

  delete from public.ministry_schedule_assignments where id = target.id;
  return target.id;
end;
$$;

revoke all on function public.remove_ministry_schedule_assignment(uuid) from public, anon;
grant execute on function public.remove_ministry_schedule_assignment(uuid) to authenticated;

commit;
