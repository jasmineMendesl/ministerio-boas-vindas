begin;

create function public.deactivate_deleted_team_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles set active = false where id = new.id;
  delete from public.push_subscriptions where user_id = new.id;
  delete from public.team_member_details where profile_id = new.id;
  return new;
end;
$$;

revoke all on function public.deactivate_deleted_team_user() from public, anon, authenticated;
create trigger deactivate_deleted_team_user
  after update of deleted_at on auth.users
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function public.deactivate_deleted_team_user();

create or replace function public.admin_list_team_members()
returns table (id uuid, display_name text, email text, phone text, birth_date date, service_start_date date, active boolean)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.display_name, u.email::text, d.phone, ('2000-' || d.birthday)::date, d.service_start_date, p.active
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.team_member_details d on d.profile_id = p.id
  where u.deleted_at is null and public.has_any_role(array['admin']::public.app_role[])
  order by p.display_name, p.id;
$$;

commit;
