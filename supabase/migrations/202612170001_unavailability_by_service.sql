begin;

alter table public.ministry_schedule_unavailability
  add column service_label text not null default 'all'
    check (service_label in ('all', 'Domingo às 10h', 'Domingo às 18h', 'Quinta às 19h15')),
  drop constraint ministry_schedule_unavailability_pkey,
  add primary key (unavailable_on, volunteer_profile_id, service_label);

create or replace function public.check_ministry_schedule_unavailability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  scheduled_on date;
  scheduled_service text;
  volunteer_ids uuid[];
begin
  if tg_table_name = 'ministry_schedule_assignments' then
    select s.service_date, s.service_label into scheduled_on, scheduled_service from public.ministry_schedules s where s.id = new.schedule_id;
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
    where u.unavailable_on = scheduled_on and (u.service_label = 'all' or u.service_label = scheduled_service)
      and u.volunteer_profile_id = any(volunteer_ids)
  ) then
    raise exception using errcode = 'P0409', message = 'A volunteer is unavailable on the schedule date';
  end if;
  return new;
end;
$$;

revoke all on function public.check_ministry_schedule_unavailability() from public, anon, authenticated;

commit;
