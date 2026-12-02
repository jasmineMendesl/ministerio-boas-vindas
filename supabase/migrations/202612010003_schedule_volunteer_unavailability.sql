begin;

create table public.ministry_schedule_unavailability (
  unavailable_on date not null,
  volunteer_profile_id uuid not null references public.profiles(id) on delete cascade,
  primary key (unavailable_on, volunteer_profile_id)
);

alter table public.ministry_schedule_unavailability enable row level security;
revoke all on public.ministry_schedule_unavailability from public, anon, authenticated;
grant select, insert, delete on public.ministry_schedule_unavailability to authenticated;

create policy ministry_schedule_unavailability_admin_manage on public.ministry_schedule_unavailability
  for all to authenticated
  using ((select public.has_any_role(array['admin']::public.app_role[])))
  with check ((select public.has_any_role(array['admin']::public.app_role[])));

create function public.check_ministry_schedule_unavailability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  scheduled_on date;
  volunteer_ids uuid[];
begin
  if tg_table_name = 'ministry_schedule_assignments' then
    select s.service_date into scheduled_on from public.ministry_schedules s where s.id = new.schedule_id;
    volunteer_ids := array[new.volunteer_profile_id];
  else
    if tg_op = 'UPDATE' and new.event_date = old.event_date and new.member_ids = old.member_ids then
      return new;
    end if;
    scheduled_on := new.event_date;
    volunteer_ids := new.member_ids;
  end if;

  if scheduled_on >= (pg_catalog.now() at time zone 'America/Sao_Paulo')::date and exists (
    select 1 from public.ministry_schedule_unavailability u
    where u.unavailable_on = scheduled_on and u.volunteer_profile_id = any(volunteer_ids)
  ) then
    raise exception using errcode = 'P0409', message = 'A volunteer is unavailable on the schedule date';
  end if;
  return new;
end;
$$;

revoke all on function public.check_ministry_schedule_unavailability() from public, anon, authenticated;

create trigger ministry_schedule_assignments_check_unavailability
  before insert or update of schedule_id, volunteer_profile_id on public.ministry_schedule_assignments
  for each row execute function public.check_ministry_schedule_unavailability();

create trigger ministry_extra_schedules_check_unavailability
  before insert or update of event_date, member_ids on public.ministry_extra_schedules
  for each row execute function public.check_ministry_schedule_unavailability();

commit;
