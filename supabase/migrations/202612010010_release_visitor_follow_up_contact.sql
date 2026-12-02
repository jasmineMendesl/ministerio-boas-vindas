begin;

alter table public.visitor_follow_ups add column contact_released boolean not null default false;

create function public.clear_visitor_follow_up_release()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.contact_released := false;
  return new;
end;
$$;

revoke all on function public.clear_visitor_follow_up_release() from public, anon, authenticated;

create trigger clear_visitor_follow_up_release_on_progress
  before update of current_step, status, last_contact_at on public.visitor_follow_ups
  for each row
  when (old.contact_released and (
    old.current_step is distinct from new.current_step or
    old.status is distinct from new.status or
    old.last_contact_at is distinct from new.last_contact_at
  ))
  execute function public.clear_visitor_follow_up_release();

create or replace function public.manage_visitor_follow_up(p_person_id uuid, p_version integer, p_action text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  follow_up public.visitor_follow_ups%rowtype;
  last_contact public.visitor_follow_up_contacts%rowtype;
  previous_contact_at timestamptz;
  contact_allowed boolean;
  is_admin boolean;
  visitor_name text;
  visitor_phone text;
  contact_at timestamptz;
begin
  if actor is null or not public.has_any_role(array['admin', 'team']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'Not authorized';
  end if;
  if p_action is null or p_action not in ('contact', 'undo', 'stop', 'release', 'preview_contact') then
    raise exception using errcode = '22023', message = 'Invalid follow-up action';
  end if;

  select * into follow_up from public.visitor_follow_ups where person_id = p_person_id for update;
  if not found or follow_up.version is distinct from p_version then
    raise exception using errcode = 'P0409', message = 'Follow-up changed';
  end if;
  contact_at := pg_catalog.clock_timestamp();
  is_admin := public.has_any_role(array['admin']::public.app_role[]);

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

  if p_action in ('release', 'preview_contact') and not is_admin then
    raise exception using errcode = '42501', message = 'Not authorized';
  end if;

  if p_action = 'release' then
    if follow_up.status <> 'active' or follow_up.next_contact_at <= contact_at or follow_up.contact_released then
      raise exception using errcode = 'P0409', message = 'Contact is already available';
    end if;
    update public.visitor_follow_ups set contact_released = true, version = version + 1
    where person_id = p_person_id returning * into follow_up;
    return pg_catalog.to_jsonb(follow_up);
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

  if follow_up.status <> 'active' or (follow_up.next_contact_at > contact_at and not (is_admin and follow_up.contact_released))
     or (p_action = 'preview_contact' and not follow_up.contact_released) then
    raise exception using errcode = 'P0409', message = 'Contact is not due';
  end if;
  if visitor_phone is null or visitor_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception using errcode = '22023', message = 'Invalid visitor phone';
  end if;

  if p_action = 'preview_contact' then
    return pg_catalog.to_jsonb(follow_up) || pg_catalog.jsonb_build_object('full_name', visitor_name, 'phone_normalized', visitor_phone);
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

commit;
