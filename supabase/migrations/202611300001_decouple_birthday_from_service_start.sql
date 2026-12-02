-- A birthday without a birth year cannot be compared to the service start date.
alter table public.team_member_details
  drop constraint if exists team_member_details_check;
