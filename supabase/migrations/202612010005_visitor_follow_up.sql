begin;

create table public.visitor_follow_ups (
  person_id uuid primary key references public.people(id) on delete cascade,
  visit_id uuid not null references public.visitors(id) on delete cascade,
  current_step smallint not null default 1 check (current_step between 1 and 6),
  status text not null default 'active' check (status in ('active', 'completed', 'stopped')),
  last_contact_at timestamptz,
  next_contact_at timestamptz,
  version integer not null default 1,
  check ((status = 'active') = (next_contact_at is not null))
);

create table public.visitor_follow_up_contacts (
  id bigint generated always as identity primary key,
  person_id uuid not null references public.visitor_follow_ups(person_id) on delete cascade,
  step smallint not null check (step between 1 and 6),
  contacted_at timestamptz not null,
  contacted_by uuid references public.profiles(id) on delete set null,
  undone_at timestamptz,
  undone_by uuid references public.profiles(id) on delete set null
);

create unique index visitor_follow_up_one_contact_per_step
  on public.visitor_follow_up_contacts (person_id, step) where undone_at is null;
create index visitor_follow_ups_visit_idx on public.visitor_follow_ups (visit_id);

alter table public.visitor_follow_ups enable row level security;
alter table public.visitor_follow_up_contacts enable row level security;
revoke all on public.visitor_follow_ups, public.visitor_follow_up_contacts from public, anon, authenticated;
grant select on public.visitor_follow_ups, public.visitor_follow_up_contacts to authenticated;

create policy visitor_follow_ups_staff_read on public.visitor_follow_ups for select to authenticated
  using ((select public.has_any_role(array['admin', 'team']::public.app_role[])));
create policy visitor_follow_up_contacts_staff_read on public.visitor_follow_up_contacts for select to authenticated
  using ((select public.has_any_role(array['admin', 'team']::public.app_role[])));

create function public.visitor_follow_up_contact_interval()
returns interval language sql immutable set search_path = ''
as $$ select interval '7 days' $$;

create function public.sync_visitor_follow_up()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  latest_visit public.visitors%rowtype;
begin
  select v.* into latest_visit from public.visitors v where v.person_id = new.person_id
  order by v.registered_at desc, v.id desc limit 1;
  if latest_visit.id <> new.id then return new; end if;

  if latest_visit.contact_consent then
    insert into public.visitor_follow_ups as f (person_id, visit_id, next_contact_at)
    values (latest_visit.person_id, latest_visit.id, pg_catalog.now())
    on conflict (person_id) do update set visit_id = excluded.visit_id, version = f.version + 1
    where f.visit_id is distinct from excluded.visit_id;
  else
    update public.visitor_follow_ups
    set visit_id = latest_visit.id, status = 'stopped', next_contact_at = null, version = version + 1
    where person_id = latest_visit.person_id and status <> 'stopped';
  end if;
  return new;
end;
$$;

create trigger sync_visitor_follow_up_on_consent
  after insert or update of contact_consent on public.visitors
  for each row execute function public.sync_visitor_follow_up();

insert into public.visitor_follow_ups (person_id, visit_id, next_contact_at)
select latest.person_id, latest.id, latest.registered_at
from (
  select distinct on (v.person_id) v.person_id, v.id, v.contact_consent, v.registered_at
  from public.visitors v order by v.person_id, v.registered_at desc, v.id desc
) latest
where latest.contact_consent;

create function public.manage_visitor_follow_up(p_person_id uuid, p_version integer, p_action text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  follow_up public.visitor_follow_ups%rowtype;
  last_contact public.visitor_follow_up_contacts%rowtype;
  previous_contact_at timestamptz;
  contact_allowed boolean;
  visitor_name text;
  visitor_phone text;
  contact_at timestamptz;
begin
  if actor is null or not public.has_any_role(array['admin', 'team']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'Not authorized';
  end if;
  if p_action is null or p_action not in ('contact', 'undo', 'stop') then
    raise exception using errcode = '22023', message = 'Invalid follow-up action';
  end if;

  select * into follow_up from public.visitor_follow_ups where person_id = p_person_id for update;
  if not found or follow_up.version is distinct from p_version then
    raise exception using errcode = 'P0409', message = 'Follow-up changed';
  end if;
  contact_at := pg_catalog.clock_timestamp();

  if p_action = 'stop' then
    if follow_up.status = 'stopped' then
      raise exception using errcode = 'P0409', message = 'Follow-up is already stopped';
    end if;
    update public.visitor_follow_ups set status = 'stopped', next_contact_at = null, version = version + 1
    where person_id = p_person_id returning * into follow_up;
    return pg_catalog.to_jsonb(follow_up);
  end if;

  select v.contact_consent, p.full_name, p.phone_normalized into contact_allowed, visitor_name, visitor_phone
  from public.visitors v join public.people p on p.id = v.person_id
  where v.person_id = p_person_id order by v.registered_at desc, v.id desc limit 1;
  if contact_allowed is distinct from true or follow_up.status = 'stopped' then
    raise exception using errcode = '42501', message = 'Contact consent is required';
  end if;

  if p_action = 'undo' then
    select * into last_contact from public.visitor_follow_up_contacts
    where person_id = p_person_id and undone_at is null order by step desc limit 1;
    if not found then raise exception using errcode = 'P0409', message = 'No contact to undo'; end if;

    update public.visitor_follow_up_contacts set undone_at = contact_at, undone_by = actor where id = last_contact.id;
    select max(contacted_at) into previous_contact_at from public.visitor_follow_up_contacts
    where person_id = p_person_id and undone_at is null;

    update public.visitor_follow_ups
    set status = 'active', current_step = last_contact.step, last_contact_at = previous_contact_at,
        next_contact_at = coalesce(previous_contact_at + public.visitor_follow_up_contact_interval(), contact_at), version = version + 1
    where person_id = p_person_id returning * into follow_up;
    return pg_catalog.to_jsonb(follow_up);
  end if;

  if follow_up.status <> 'active' or follow_up.next_contact_at > contact_at then
    raise exception using errcode = 'P0409', message = 'Contact is not due';
  end if;
  if visitor_phone is null or visitor_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception using errcode = '22023', message = 'Invalid visitor phone';
  end if;

  insert into public.visitor_follow_up_contacts (person_id, step, contacted_at, contacted_by)
  values (p_person_id, follow_up.current_step, contact_at, actor);

  update public.visitor_follow_ups
  set current_step = least(current_step + 1, 6), last_contact_at = contact_at,
      status = case when current_step = 6 then 'completed' else 'active' end,
      next_contact_at = case when current_step < 6 then contact_at + public.visitor_follow_up_contact_interval() end,
      version = version + 1
  where person_id = p_person_id returning * into follow_up;

  return pg_catalog.to_jsonb(follow_up) || pg_catalog.jsonb_build_object('full_name', visitor_name, 'phone_normalized', visitor_phone);
end;
$$;

revoke all on function public.visitor_follow_up_contact_interval(), public.sync_visitor_follow_up(), public.manage_visitor_follow_up(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.manage_visitor_follow_up(uuid, integer, text) to authenticated;

commit;
