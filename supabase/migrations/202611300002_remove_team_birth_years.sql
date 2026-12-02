begin;

alter table public.team_member_details
  add column birthday text,
  add constraint team_member_details_birthday_check check (
    birthday ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
    and substring(birthday from 4 for 2)::integer <= case substring(birthday from 1 for 2)
      when '02' then 29
      when '04' then 30
      when '06' then 30
      when '09' then 30
      when '11' then 30
      else 31
    end
  );

update public.team_member_details
set birthday = pg_catalog.to_char(birth_date, 'MM-DD')
where birth_date is not null;

-- Keep existing application versions working while storing only month and day.
create or replace function public.admin_list_team_members()
returns table (id uuid, display_name text, email text, phone text, birth_date date, service_start_date date, active boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.display_name, u.email::text, d.phone, ('2000-' || d.birthday)::date, d.service_start_date, p.active
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.team_member_details d on d.profile_id = p.id
  where public.has_any_role(array['admin']::public.app_role[])
  order by p.display_name, p.id;
$$;

create or replace function public.admin_update_team_member_details(
  p_id uuid, p_display_name text, p_phone text, p_birth_date date, p_service_start_date date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (pg_catalog.now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.has_any_role(array['admin']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'Not authorized';
  end if;
  if p_display_name is null or p_birth_date > today or p_service_start_date > today then
    raise exception using errcode = '22023', message = 'Invalid team member details';
  end if;

  update public.profiles set display_name = pg_catalog.btrim(p_display_name) where id = p_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Profile not found';
  end if;

  insert into public.team_member_details (profile_id, phone, birthday, service_start_date)
  values (p_id, p_phone, pg_catalog.to_char(p_birth_date, 'MM-DD'), p_service_start_date)
  on conflict (profile_id) do update set
    phone = excluded.phone,
    birthday = excluded.birthday,
    service_start_date = excluded.service_start_date;
end;
$$;

create or replace function public.sync_auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  registration jsonb := new.raw_user_meta_data -> 'team_registration';
begin
  insert into public.profiles (id, display_name, role, active)
  values (
    new.id,
    coalesce(nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'display_name'), ''), pg_catalog.split_part(coalesce(new.email, 'Voluntário'), '@', 1)),
    'team',
    true
  )
  on conflict (id) do nothing;

  if tg_op = 'INSERT' and new.raw_app_meta_data ->> 'team_registration' = 'true'
    and registration is not null then
    insert into public.team_member_details (profile_id, phone, birthday, service_start_date)
    values (
      new.id,
      registration ->> 'phone',
      pg_catalog.to_char((registration ->> 'birth_date')::date, 'MM-DD'),
      (registration ->> 'service_start_date')::date
    );

    update auth.users
    set raw_user_meta_data = raw_user_meta_data - 'team_registration',
        raw_app_meta_data = raw_app_meta_data - 'team_registration'
    where id = new.id;
  end if;

  return new;
end;
$$;

alter table public.team_member_details drop column birth_date;

-- Remove any full birth dates left in registration metadata.
update auth.users
set raw_user_meta_data = raw_user_meta_data #- '{team_registration,birth_date}'
where jsonb_typeof(raw_user_meta_data -> 'team_registration') = 'object'
  and (raw_user_meta_data -> 'team_registration') ? 'birth_date';

commit;
