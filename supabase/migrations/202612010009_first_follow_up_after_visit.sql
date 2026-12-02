begin;

create or replace function public.visitor_follow_up_due_at(p_person_id uuid, p_step integer)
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
  select coalesce(
    (select (contacted_at at time zone 'America/Sao_Paulo')::date + (p_step - step) * 7 from previous_message),
    (select min(visited_on) + case p_step when 1 then 1 when 2 then 3 else (p_step - 2) * 7 end
     from public.visitors where person_id = p_person_id)
  )::timestamp at time zone 'America/Sao_Paulo';
$$;

update public.visitor_follow_ups as f
set next_contact_at = public.visitor_follow_up_due_at(f.person_id, f.current_step), version = f.version + 1
where f.status = 'active' and f.current_step = 1
  and f.next_contact_at is distinct from public.visitor_follow_up_due_at(f.person_id, f.current_step);

commit;
