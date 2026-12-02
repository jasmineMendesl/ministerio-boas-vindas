begin;

create table public.visitor_follow_up_messages (
  step smallint primary key check (step between 1 and 6),
  body text not null check (body ~ '[^[:space:]]')
);

alter table public.visitor_follow_up_messages enable row level security;
revoke all on public.visitor_follow_up_messages from public, anon, authenticated;
grant select on public.visitor_follow_up_messages to authenticated;

create policy visitor_follow_up_messages_staff_read
  on public.visitor_follow_up_messages for select to authenticated
  using ((select public.has_any_role(array['admin', 'team']::public.app_role[])));

create function public.save_visitor_follow_up_message(p_step integer, p_body text, p_expected_body text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  saved_body text;
begin
  if not public.has_any_role(array['admin']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'Not authorized';
  end if;
  if p_step is null or p_step not between 1 and 6 or p_body is null or p_body !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Invalid follow-up message';
  end if;

  if p_expected_body is null then
    insert into public.visitor_follow_up_messages (step, body) values (p_step, p_body)
    on conflict (step) do nothing returning body into saved_body;
  else
    update public.visitor_follow_up_messages set body = p_body
    where step = p_step and body = p_expected_body returning body into saved_body;
  end if;

  if not found then
    raise exception using errcode = 'P0409', message = 'Follow-up message changed';
  end if;
  return saved_body;
end;
$$;

revoke all on function public.save_visitor_follow_up_message(integer, text, text) from public, anon, authenticated;
grant execute on function public.save_visitor_follow_up_message(integer, text, text) to authenticated;

commit;
