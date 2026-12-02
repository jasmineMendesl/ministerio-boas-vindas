begin;

create function public.visitor_follow_up_due_at(p_person_id uuid, p_step integer)
returns timestamptz language sql stable set search_path = ''
as $$
  with previous_message as (
    -- Manual moves can skip steps. Use the nearest completed weekly step when available.
    select step, contacted_at
    from public.visitor_follow_up_contacts
    where person_id = p_person_id and undone_at is null and step between 3 and p_step - 1
    order by step desc, id desc
    limit 1
  )
  select (case when p_step = 1 then (
    select (min(registered_at) at time zone 'America/Sao_Paulo')::date + 1
    from public.visitors where person_id = p_person_id
  ) else coalesce(
    (select (contacted_at at time zone 'America/Sao_Paulo')::date + (p_step - step) * 7 from previous_message),
    (select min(visited_on) + case when p_step = 2 then 3 else (p_step - 2) * 7 end
     from public.visitors where person_id = p_person_id)
  ) end)::timestamp at time zone 'America/Sao_Paulo';
$$;

revoke all on function public.visitor_follow_up_due_at(uuid, integer) from public, anon, authenticated;

create or replace function public.sync_visitor_follow_up()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  latest_visit public.visitors%rowtype;
begin
  select v.* into latest_visit from public.visitors v where v.person_id = new.person_id
  order by v.registered_at desc, v.id desc limit 1;

  if latest_visit.contact_consent then
    insert into public.visitor_follow_ups as f (person_id, visit_id, next_contact_at)
    values (latest_visit.person_id, latest_visit.id, public.visitor_follow_up_due_at(latest_visit.person_id, 1))
    on conflict (person_id) do update
    set visit_id = excluded.visit_id,
        next_contact_at = case when f.status = 'active' then public.visitor_follow_up_due_at(f.person_id, f.current_step) end,
        version = f.version + 1
    where f.visit_id is distinct from excluded.visit_id
       or (f.status = 'active' and f.next_contact_at is distinct from public.visitor_follow_up_due_at(f.person_id, f.current_step));
  else
    update public.visitor_follow_ups
    set visit_id = latest_visit.id, status = 'stopped', next_contact_at = null, version = version + 1
    where person_id = latest_visit.person_id and status <> 'stopped';
  end if;
  return new;
end;
$$;

create or replace trigger sync_visitor_follow_up_on_consent
  after insert or update of contact_consent, visited_on, registered_at on public.visitors
  for each row execute function public.sync_visitor_follow_up();

create or replace function public.move_visitor_follow_up(p_person_id uuid, p_version integer, p_step integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  follow_up public.visitor_follow_ups%rowtype;
  contact_allowed boolean;
begin
  if actor is null or not public.has_any_role(array['admin', 'team']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'Not authorized';
  end if;
  if p_step is null or p_step not between 1 and 6 then
    raise exception using errcode = '22023', message = 'Invalid follow-up stage';
  end if;

  select * into follow_up from public.visitor_follow_ups where person_id = p_person_id for update;
  if not found or follow_up.version is distinct from p_version or follow_up.status <> 'active' then
    raise exception using errcode = 'P0409', message = 'Active follow-up changed';
  end if;

  select v.contact_consent into contact_allowed
  from public.visitors v where v.person_id = p_person_id
  order by v.registered_at desc, v.id desc limit 1;
  if contact_allowed is distinct from true then
    raise exception using errcode = '42501', message = 'Contact consent is required';
  end if;
  if follow_up.current_step = p_step then
    return pg_catalog.to_jsonb(follow_up);
  end if;

  insert into public.visitor_follow_up_stage_moves (person_id, from_step, to_step, moved_by)
  values (p_person_id, follow_up.current_step, p_step, actor);

  update public.visitor_follow_ups
  set current_step = p_step, next_contact_at = public.visitor_follow_up_due_at(p_person_id, p_step), version = version + 1
  where person_id = p_person_id returning * into follow_up;
  return pg_catalog.to_jsonb(follow_up);
end;
$$;

create or replace function public.manage_visitor_follow_up(p_person_id uuid, p_version integer, p_action text)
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
    where person_id = p_person_id and undone_at is null order by id desc limit 1;
    if not found then raise exception using errcode = 'P0409', message = 'No contact to undo'; end if;

    update public.visitor_follow_up_contacts set undone_at = contact_at, undone_by = actor where id = last_contact.id;
    select contacted_at into previous_contact_at from public.visitor_follow_up_contacts
    where person_id = p_person_id and undone_at is null order by id desc limit 1;

    update public.visitor_follow_ups
    set status = 'active', current_step = last_contact.step, last_contact_at = previous_contact_at,
        next_contact_at = public.visitor_follow_up_due_at(p_person_id, last_contact.step), version = version + 1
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
      next_contact_at = case when current_step < 6 then public.visitor_follow_up_due_at(p_person_id, current_step + 1) end,
      version = version + 1
  where person_id = p_person_id returning * into follow_up;

  return pg_catalog.to_jsonb(follow_up) || pg_catalog.jsonb_build_object('full_name', visitor_name, 'phone_normalized', visitor_phone);
end;
$$;

update public.visitor_follow_ups as f
set next_contact_at = public.visitor_follow_up_due_at(f.person_id, f.current_step), version = f.version + 1
where f.status = 'active'
  and f.next_contact_at is distinct from public.visitor_follow_up_due_at(f.person_id, f.current_step);

drop function public.visitor_follow_up_contact_interval();

commit;
