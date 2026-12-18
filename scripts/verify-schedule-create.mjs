import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const db = new PGlite()
try {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    grant usage on schema auth to authenticated;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, raw_app_meta_data jsonb, deleted_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
  `)
  for (const file of [
    '202611050001_initial_schema.sql', '202611050002_visitor_service_details.sql',
    '202611050003_two_role_access_model.sql', '202611060002_ministry_schedules_and_auth_profiles.sql',
    '202611050007_pertencer_agenda_and_volunteers.sql', '202611070002_pertencer_volunteers_use_profiles.sql',
    '202611080002_close_pertencer_editions.sql', '202611090001_pertencer_event_admin_controls.sql',
    '202611060003_background_web_push.sql', '202611090002_schedule_role_catalog.sql',
    '202611090003_schedule_portaria_limit.sql', '202611090004_schedule_observations.sql',
    '202611090005_schedule_attendance.sql',
    '202611100001_extra_schedules.sql', '202611100003_extra_schedule_members_and_time.sql',
    '202611120003_fix_schedule_cascade_delete.sql', '202611120004_create_schedule_with_assignments.sql',
    // Production already had flexible Portaria teams before assignment removal was deployed.
    '202611250001_allow_flexible_portaria_teams.sql', '202611240001_remove_schedule_assignment.sql',
    '202612010003_schedule_volunteer_unavailability.sql',
    '202612010004_schedule_read_confirmations.sql',
    '202612010011_pertencer_schedule_reading.sql',
    '202612170001_unavailability_by_service.sql',
    '202611230003_team_member_details.sql', '202611300001_decouple_birthday_from_service_start.sql',
    '202611300002_remove_team_birth_years.sql', '202612170002_delete_team_user.sql',
  ]) await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'))
  const ids = Array.from({ length: 7 }, (_, index) => `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`)
  for (const id of ids) await db.query('insert into auth.users(id) values ($1)', [id])
  const [admin, team] = ids
  await db.query("update public.profiles set role = 'admin' where id = $1", [admin])
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${admin}', false)`)
  const call = (date, assignments) => db.query("select public.create_ministry_schedule_with_assignments($1, 'Domingo às 10h', 'Chegar antes', $2::jsonb) as id", [date, JSON.stringify(assignments)])
  // Reverse order tests that the function inserts primary roles first.
  const assignments = [{ volunteer_profile_id: team, ministry_role: 'leader' }, { volunteer_profile_id: team, ministry_role: 'portaria' }]
  const schedule = (await call('2026-11-15', assignments)).rows[0].id
  assert.equal((await db.query('select * from public.ministry_schedule_assignments where schedule_id = $1', [schedule])).rows.length, 2)
  assert.equal((await db.query('select * from public.ministry_schedule_attendance where schedule_id = $1', [schedule])).rows.length, 1)
  assert.equal((await db.query('select special_observation, published_at, created_by from public.ministry_schedules where id = $1', [schedule])).rows[0].published_at, null)
  const assertNoPartialSave = async (date, selection, error) => {
    await assert.rejects(() => call(date, selection), error)
    assert.equal((await db.query('select * from public.ministry_schedules where service_date = $1', [date])).rows.length, 0)
  }
  await assertNoPartialSave('2026-11-22', [], /Select volunteers/)
  await assertNoPartialSave('2026-11-22', [assignments[0]], /requires a primary role/)
  await assertNoPartialSave('2026-11-22', [...assignments, assignments[0]], /unique constraint/)
  await assertNoPartialSave('2026-11-22', [{ volunteer_profile_id: team, ministry_role: 'invalid' }], /check constraint/)
  await assert.rejects(() => call('2026-11-15', assignments), /unique constraint/)
  const portariaVolunteers = ids.slice(1, 6).map(id => ({ volunteer_profile_id: id, ministry_role: 'portaria' }))
  const largerSchedule = (await call('2026-11-29', portariaVolunteers)).rows[0].id
  const getPortariaTeam = () => db.query("select volunteer_profile_id from public.ministry_schedule_assignments where schedule_id = $1 and ministry_role = 'portaria' order by volunteer_profile_id", [largerSchedule])
  assert.deepEqual((await getPortariaTeam()).rows.map(row => row.volunteer_profile_id), ids.slice(1, 6))
  await db.query("insert into public.ministry_schedule_assignments (schedule_id, volunteer_profile_id, ministry_role) values ($1, $2, 'portaria')", [largerSchedule, ids[6]])
  assert.deepEqual((await getPortariaTeam()).rows.map(row => row.volunteer_profile_id), ids.slice(1))
  await db.exec(`select set_config('request.jwt.claim.sub', '${team}', false)`)
  await assert.rejects(() => call('2026-11-22', assignments), /Not authorized/)
  await db.exec('reset role')
  await db.query('update public.profiles set active = false where id = $1', [team])
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${admin}', false)`)
  await assertNoPartialSave('2026-11-22', assignments, /active volunteers/)

  const otherVolunteer = ids[2]
  await db.query("insert into public.ministry_schedule_assignments (schedule_id, volunteer_profile_id, ministry_role) values ($1, $2, 'seat_direction')", [schedule, otherVolunteer])
  const support = (await db.query("insert into public.ministry_schedule_assignments (schedule_id, volunteer_profile_id, ministry_role) values ($1, $2, 'support') returning id", [schedule, otherVolunteer])).rows[0].id
  const assigned = await db.query('select id, ministry_role from public.ministry_schedule_assignments where schedule_id = $1 and volunteer_profile_id = $2', [schedule, team])
  const primary = assigned.rows.find(row => row.ministry_role === 'portaria').id
  const remove = id => db.query('select public.remove_ministry_schedule_assignment($1) as id', [id])
  await db.exec(`select set_config('request.jwt.claim.sub', '${otherVolunteer}', false)`)
  await assert.rejects(() => remove(primary), /Not authorized/)
  await db.exec(`select set_config('request.jwt.claim.sub', '${admin}', false)`)
  assert.equal((await remove(support)).rows[0].id, support)
  assert.deepEqual((await db.query('select ministry_role from public.ministry_schedule_assignments where schedule_id = $1 and volunteer_profile_id = $2', [schedule, otherVolunteer])).rows, [{ ministry_role: 'seat_direction' }])
  assert.equal((await remove(primary)).rows[0].id, primary)
  assert.deepEqual((await db.query('select volunteer_profile_id from public.ministry_schedule_assignments where schedule_id = $1', [schedule])).rows, [{ volunteer_profile_id: otherVolunteer }])
  assert.deepEqual((await db.query('select volunteer_profile_id from public.ministry_schedule_attendance where schedule_id = $1', [schedule])).rows, [{ volunteer_profile_id: otherVolunteer }])
  await assert.rejects(() => remove(primary), /Schedule assignment not found/)

  const sunday = '2099-12-20'
  const sundayTeam = [{ volunteer_profile_id: otherVolunteer, ministry_role: 'portaria' }]
  await db.query("insert into public.ministry_schedule_unavailability (unavailable_on, volunteer_profile_id, service_label) values ($1, $2, 'Domingo às 10h')", [sunday, otherVolunteer])
  await assertNoPartialSave(sunday, sundayTeam, error => error.code === 'P0409')
  await db.query("select public.create_ministry_schedule_with_assignments($1, 'Domingo às 18h', null, $2::jsonb)", [sunday, JSON.stringify(sundayTeam)])
  await db.query("delete from public.ministry_schedule_unavailability where unavailable_on = $1", [sunday])

  const blockedDate = '2099-12-12'
  const existingDate = '2099-12-13'
  const existingSchedule = (await call(existingDate, [{ volunteer_profile_id: otherVolunteer, ministry_role: 'portaria' }])).rows[0].id
  const markUnavailable = date => db.query(`
    insert into public.ministry_schedule_unavailability (unavailable_on, volunteer_profile_id) values ($1, $2)
    on conflict (unavailable_on, volunteer_profile_id, service_label) do nothing
  `, [date, otherVolunteer])
  await markUnavailable(blockedDate)
  await markUnavailable(blockedDate)
  await markUnavailable(existingDate)
  assert.equal((await db.query('select count(*)::int as count from public.ministry_schedule_unavailability')).rows[0].count, 2)
  assert.equal((await db.query('select count(*)::int as count from public.ministry_schedule_assignments where schedule_id = $1', [existingSchedule])).rows[0].count, 1)
  await assertNoPartialSave(blockedDate, [{ volunteer_profile_id: otherVolunteer, ministry_role: 'portaria' }], error => error.code === 'P0409')
  const otherSchedule = (await call(blockedDate, [{ volunteer_profile_id: ids[3], ministry_role: 'portaria' }])).rows[0].id
  await assert.rejects(() => db.query("insert into public.ministry_schedule_assignments (schedule_id, volunteer_profile_id, ministry_role) values ($1, $2, 'portaria')", [otherSchedule, otherVolunteer]), error => error.code === 'P0409')
  const saveExtra = date => db.query("select public.save_extra_schedule('Encontro', $1, '10:00', 1, array[$2::uuid])", [date, otherVolunteer])
  await assert.rejects(() => saveExtra(blockedDate), error => error.code === 'P0409')
  await saveExtra('2099-12-14')

  await db.exec(`select set_config('request.jwt.claim.sub', '${otherVolunteer}', false)`)
  assert.equal((await db.query('select * from public.ministry_schedule_unavailability')).rows.length, 0)
  await assert.rejects(() => markUnavailable('2099-12-15'), error => error.code === '42501')
  assert.equal((await db.query('delete from public.ministry_schedule_unavailability returning volunteer_profile_id')).rows.length, 0)
  await db.exec(`select set_config('request.jwt.claim.sub', '${admin}', false)`)
  await db.query('delete from public.ministry_schedule_unavailability where unavailable_on = $1 and volunteer_profile_id = $2', [blockedDate, otherVolunteer])
  await db.query("insert into public.ministry_schedule_assignments (schedule_id, volunteer_profile_id, ministry_role) values ($1, $2, 'portaria')", [otherSchedule, otherVolunteer])
  await saveExtra(blockedDate)
  await markUnavailable('2020-02-10')
  await call('2020-02-10', [{ volunteer_profile_id: otherVolunteer, ministry_role: 'portaria' }])

  const extra = (await db.query('select id from public.ministry_extra_schedules where event_date = $1', [blockedDate])).rows[0].id
  const edition = (await db.query("insert into public.pertencer_events (event_date, title) values ('2099-12-06', 'Café de teste') returning id")).rows[0].id
  await db.query("select public.admin_update_pertencer_event($1, '2099-12-06', 'Café de teste', '09:00'::time)", [edition])
  assert.equal((await db.query('select event_time::text as time from public.pertencer_events where id = $1', [edition])).rows[0].time, '09:00:00')
  await db.query("insert into public.pertencer_agenda_items (event_id, sequence, title, volunteer_profile_id) values ($1, 1, 'Recepção', $2), ($1, 2, 'Mídia', $2)", [edition, otherVolunteer])
  const confirmRead = async (id, kind = 'service') => (await db.query(
    'select public.confirm_ministry_schedule_reading($1, $2) as confirmed_at', kind === 'service' ? [id, null] : [null, id],
  )).rows[0].confirmed_at
  const readConfirmations = () => db.query('select schedule_id, extra_schedule_id, volunteer_profile_id from public.ministry_schedule_read_confirmations')
  const confirmEdition = async () => (await db.query(
    'select public.confirm_ministry_schedule_reading(null, null, $1) as confirmed_at', [edition],
  )).rows[0].confirmed_at
  await db.exec(`select set_config('request.jwt.claim.sub', '${otherVolunteer}', false)`)
  await assert.rejects(() => confirmRead(otherSchedule), error => error.code === '42501')
  await db.exec(`select set_config('request.jwt.claim.sub', '${admin}', false)`)
  await assert.rejects(() => confirmEdition(), error => error.code === '42501')
  await db.query('update public.ministry_schedules set published_at = now() where id = $1', [otherSchedule])
  await assert.rejects(() => confirmRead(otherSchedule), error => error.code === '42501')
  await db.exec(`select set_config('request.jwt.claim.sub', '${otherVolunteer}', false)`)
  const confirmedAt = await confirmRead(otherSchedule)
  assert.ok(confirmedAt instanceof Date)
  assert.deepEqual(await confirmRead(otherSchedule), confirmedAt)
  assert.ok(await confirmRead(extra, 'extra') instanceof Date)
  const editionReadAt = await confirmEdition()
  assert.ok(editionReadAt instanceof Date)
  assert.deepEqual(await confirmEdition(), editionReadAt)
  await assert.rejects(() => db.query("select public.admin_update_pertencer_event($1, '2099-12-06', 'Café de teste', '10:00'::time)", [edition]), error => error.code === '42501')
  await assert.rejects(() => db.query('insert into public.ministry_schedule_read_confirmations (schedule_id, volunteer_profile_id) values ($1, $2)', [otherSchedule, ids[3]]), error => error.code === '42501')
  await db.exec(`select set_config('request.jwt.claim.sub', '${ids[3]}', false)`)
  await assert.rejects(() => confirmEdition(), error => error.code === '42501')
  await assert.rejects(() => confirmRead(extra, 'extra'), error => error.code === '42501')
  await confirmRead(otherSchedule)
  assert.deepEqual((await readConfirmations()).rows.map(row => row.volunteer_profile_id), [ids[3]])
  await db.exec(`select set_config('request.jwt.claim.sub', '${admin}', false)`)
  assert.equal((await readConfirmations()).rows.length, 4)
  await db.query('select public.admin_close_pertencer_event($1)', [edition])
  await db.exec(`select set_config('request.jwt.claim.sub', '${otherVolunteer}', false)`)
  await assert.rejects(() => confirmEdition(), error => error.code === '42501')
  await db.exec(`select set_config('request.jwt.claim.sub', '${admin}', false)`)
  await db.query('select public.admin_delete_pertencer_event($1)', [edition])
  assert.equal((await readConfirmations()).rows.length, 3)

  await db.exec('reset role')
  const listed = async () => (await db.query('select id from public.admin_list_team_members() where id = $1', [otherVolunteer])).rows.length
  assert.equal(await listed(), 1)
  await db.query('insert into public.team_member_details (profile_id) values ($1)', [otherVolunteer])
  await db.query("insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'example', 'key', 'secret')", [otherVolunteer])
  await db.query('update auth.users set deleted_at = now() where id = $1', [otherVolunteer])
  assert.equal(await listed(), 0)
  assert.equal((await db.query('select active from public.profiles where id = $1', [otherVolunteer])).rows[0].active, false)
  assert.equal((await db.query('select * from public.push_subscriptions where user_id = $1', [otherVolunteer])).rows.length, 0)
  assert.equal((await db.query('select * from public.team_member_details where profile_id = $1', [otherVolunteer])).rows.length, 0)
  assert.equal((await db.query('select * from public.ministry_schedule_assignments where schedule_id = $1 and volunteer_profile_id = $2', [existingSchedule, otherVolunteer])).rows.length, 1)

  console.log('Schedule creation verified: atomic save, flexible Portaria teams, roles and attendance, rollback on validation failures, active profiles and admin authorization.')
  console.log('Assignment removal verified: dependent roles and attendance, other volunteers, missing assignments and admin authorization.')
  console.log('Unavailability verified: admin-only access, day-specific restrictions, existing assignments preserved, and exclusions reversible.')
  console.log('Reading confirmations verified: assigned volunteers, weekly and extra schedules, Pertencer editions, no duplicate confirmation, and admin-only team visibility.')
} finally {
  await db.close()
}
