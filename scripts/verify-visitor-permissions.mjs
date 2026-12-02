import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const db = new PGlite()
try {
  await db.exec(`
    set time zone 'America/Sao_Paulo';
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
  `)
  for (const file of [
    '202611050001_initial_schema.sql', '202611050002_visitor_service_details.sql',
    '202611050003_two_role_access_model.sql', '202611050005_ministry_data_integration.sql',
    '202611050006_staff_visitor_registration.sql', '202611060004_staff_visitor_edit_delete.sql',
    '202611120001_admin_only_visitor_edit_delete.sql',
  ]) await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'))

  await db.exec('set role service_role')
  await db.query("select public.register_public_visitor_details('Visitante antigo', '+5511999990002', current_date - 2, true, 'Pedido anterior')")
  await db.exec('reset role')
  const oldVisit = (await db.query("select v.id from public.visitors v join public.people p on p.id = v.person_id where p.phone_normalized = '+5511999990002'")).rows[0].id
  await db.exec(await readFile(new URL('../supabase/migrations/202612010002_disable_public_visitor_registration.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../supabase/migrations/202612010005_visitor_follow_up.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../supabase/migrations/202612010006_visitor_follow_up_stage_moves.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../supabase/migrations/202612010007_visitor_follow_up_due_dates.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../supabase/migrations/202612010008_visitor_follow_up_messages.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../supabase/migrations/202612010009_first_follow_up_after_visit.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../supabase/migrations/202612010010_release_visitor_follow_up_contact.sql', import.meta.url), 'utf8'))
  await db.exec('set role service_role')
  await assert.rejects(() => db.query("select public.register_public_visitor('Visitor', '+5511999990003')"), error => error.code === '42501')
  await assert.rejects(() => db.query("select public.register_public_visitor_details('Visitor', '+5511999990003', current_date, true, null)"), error => error.code === '42501')
  await assert.rejects(() => db.query("select public.consume_public_visitor_rate_limit(repeat('b', 64))"), error => error.code === '42501')
  await db.exec('reset role')

  const admin = '10000000-0000-4000-8000-000000000001'
  const team = '10000000-0000-4000-8000-000000000002'
  await db.query('insert into auth.users(id) values ($1), ($2)', [admin, team])
  await db.query("insert into public.profiles(id, display_name, role) values ($1, 'Admin', 'admin'), ($2, 'Equipe', 'team')", [admin, team])
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${team}', false)`)
  assert.equal((await db.query('select source from public.visitors where id = $1', [oldVisit])).rows[0].source, 'qr')
  assert.equal((await db.query('select request_text from public.visitor_prayer_requests where visitor_id = $1', [oldVisit])).rows[0].request_text, 'Pedido anterior')
  assert.equal((await db.query('select current_step from public.visitor_follow_ups where visit_id = $1', [oldVisit])).rows[0].current_step, 1)
  const midnight = async offset => (await db.query(
    "select (current_date + $1::int)::timestamp at time zone 'America/Sao_Paulo' as due_at", [offset],
  )).rows[0].due_at.getTime()
  const backfilled = (await db.query('select next_contact_at from public.visitor_follow_ups where visit_id = $1', [oldVisit])).rows[0]
  assert.equal(backfilled.next_contact_at.getTime(), await midnight(-1))
  const visit = (await db.query("select public.register_staff_visitor_details('Visitante original', '+5511999990001', current_date, false, 'Pedido') as id")).rows[0].id
  const person = (await db.query('select person_id from public.visitors where id = $1', [visit])).rows[0].person_id
  assert.equal((await db.query('select * from public.visitor_follow_ups where person_id = $1', [person])).rows.length, 0)
  await db.query("insert into public.visitor_staff_notes(person_id, note) values ($1, 'Observacao da equipe')", [person])
  assert.equal((await db.query('select note from public.visitor_staff_notes where person_id = $1', [person])).rows[0].note, 'Observacao da equipe')
  assert.equal((await db.query('select request_text from public.visitor_prayer_requests where visitor_id = $1', [visit])).rows[0].request_text, 'Pedido')

  const edit = "select public.update_staff_visitor_details($1, $2, 'Nome editado', '+5511999990001', current_date, true, 'Pedido editado')"
  await assert.rejects(() => db.query(edit, [person, visit]), /Not authorized/)
  await assert.rejects(() => db.query('select public.delete_staff_visitor($1)', [person]), /Not authorized/)
  assert.equal((await db.query("update public.people set full_name = 'Tentativa direta' where id = $1 returning id", [person])).rows.length, 0)
  assert.equal((await db.query('delete from public.people where id = $1 returning id', [person])).rows.length, 0)
  assert.equal((await db.query('update public.visitors set contact_consent = true where id = $1 returning id', [visit])).rows.length, 0)
  assert.equal((await db.query('delete from public.visitors where id = $1 returning id', [visit])).rows.length, 0)

  // Decision registration stays available without renaming the shared visitor.
  await db.query("select public.register_staff_decision('Outro nome', '+5511999990001', 'acceptance', false, false, false, current_date, null)")
  assert.equal((await db.query('select full_name from public.people where id = $1', [person])).rows[0].full_name, 'Visitante original')
  // Registering another visit must not replace the visitor name either.
  await db.query("select public.register_staff_visitor_details('Outro nome', '+5511999990001', current_date, false, null)")
  assert.equal((await db.query('select full_name from public.people where id = $1', [person])).rows[0].full_name, 'Visitante original')

  await db.exec(`select set_config('request.jwt.claim.sub', '${admin}', false)`)
  await db.query(edit, [person, visit])
  assert.equal((await db.query('select full_name from public.people where id = $1', [person])).rows[0].full_name, 'Nome editado')
  assert.equal((await db.query('select contact_consent from public.visitors where id = $1', [visit])).rows[0].contact_consent, true)
  assert.equal((await db.query('select request_text from public.visitor_prayer_requests where visitor_id = $1', [visit])).rows[0].request_text, 'Pedido editado')
  const deleted = (await db.query('select public.delete_staff_visitor($1) as result', [person])).rows[0].result
  assert.equal(deleted.deleted_visits, 2)
  assert.equal(deleted.person_removed, false)
  assert.equal((await db.query('select * from public.visitors where person_id = $1', [person])).rows.length, 0)
  assert.equal((await db.query('select * from public.people where id = $1', [person])).rows.length, 1)
  console.log('Visitor permissions verified: team registration, reading and notes; admin editing and deletion; direct API and RPC restrictions.')

  await db.exec(`select set_config('request.jwt.claim.sub', '${team}', false)`)
  const registerWithConsent = async (phone, consent = true, visitDaysAgo = 0) => (await db.query(
    "select public.register_staff_visitor_details('Visitante acompanhamento', $1, current_date - $3::int, $2) as id", [phone, consent, visitDaysAgo],
  )).rows[0].id
  const queue = async id => (await db.query('select * from public.visitor_follow_ups where person_id = $1', [id])).rows[0]
  const getPerson = async visitId => (await db.query('select person_id from public.visitors where id = $1', [visitId])).rows[0].person_id
  const followUpAction = async (id, version, action) => (await db.query('select public.manage_visitor_follow_up($1, $2, $3) as result', [id, version, action])).rows[0].result
  const firstVisitId = await registerWithConsent('+5511999990004', true, 2)
  const followUpPerson = await getPerson(firstVisitId)
  const initial = await queue(followUpPerson)
  assert.equal(initial.current_step, 1)
  assert.equal(initial.status, 'active')
  assert.equal(initial.next_contact_at.getTime(), await midnight(-1))
  await assert.rejects(() => db.query('update public.visitor_follow_ups set current_step = 6 where person_id = $1', [followUpPerson]), error => error.code === '42501')
  const first = await followUpAction(followUpPerson, initial.version, 'contact')
  assert.equal(first.current_step, 2)
  assert.equal(first.phone_normalized, '+5511999990004')
  assert.equal(Date.parse(first.next_contact_at), await midnight(1))
  await assert.rejects(() => followUpAction(followUpPerson, initial.version, 'contact'), error => error.code === 'P0409')
  await assert.rejects(() => followUpAction(followUpPerson, first.version, 'contact'), error => error.code === 'P0409')
  const repeatVisitId = await registerWithConsent('+5511999990004')
  const repeat = await queue(followUpPerson)
  assert.equal(repeat.visit_id, repeatVisitId)
  assert.equal(repeat.current_step, 2)
  assert.equal(repeat.next_contact_at.getTime(), await midnight(1))
  await db.exec('reset role')
  await db.query('update public.visitors set visited_on = current_date - 4 where id = $1', [firstVisitId])
  await db.exec('set role authenticated')
  const correctedVisit = await queue(followUpPerson)
  assert.equal(correctedVisit.next_contact_at.getTime(), await midnight(-1))
  const undone = await followUpAction(followUpPerson, correctedVisit.version, 'undo')
  assert.equal(undone.current_step, 1)
  assert.equal(undone.last_contact_at, null)
  assert.equal(Date.parse(undone.next_contact_at), await midnight(-3))
  assert.ok((await db.query('select undone_at from public.visitor_follow_up_contacts where person_id = $1', [followUpPerson])).rows[0].undone_at)

  let state = undone
  for (let step = 1; step <= 6; step++) {
    if (step >= 3) {
      await db.exec('reset role')
      await db.query("update public.visitor_follow_ups set next_contact_at = now() - interval '1 minute' where person_id = $1", [followUpPerson])
      await db.exec('set role authenticated')
    }
    state = await followUpAction(followUpPerson, state.version, 'contact')
    if (step === 1) assert.equal(Date.parse(state.next_contact_at), await midnight(-1))
    if (step === 2) assert.equal(Date.parse(state.next_contact_at), await midnight(3))
    if (step >= 3 && step <= 5) assert.equal(Date.parse(state.next_contact_at), await midnight(7))
  }
  assert.equal(state.status, 'completed')
  assert.equal(state.next_contact_at, null)
  const reopened = await followUpAction(followUpPerson, state.version, 'undo')
  assert.equal(reopened.status, 'active')
  assert.equal(reopened.current_step, 6)
  assert.equal(Date.parse(reopened.next_contact_at), await midnight(7))
  const stopped = await followUpAction(followUpPerson, reopened.version, 'stop')
  assert.equal(stopped.status, 'stopped')
  await registerWithConsent('+5511999990004')
  const afterStop = await queue(followUpPerson)
  assert.equal(afterStop.status, 'stopped')
  await assert.rejects(() => followUpAction(followUpPerson, afterStop.version, 'contact'), error => error.code === '42501')
  await assert.rejects(() => followUpAction(followUpPerson, afterStop.version, 'undo'), error => error.code === '42501')

  const withdrawn = await getPerson(await registerWithConsent('+5511999990005'))
  await registerWithConsent('+5511999990005', false)
  assert.equal((await queue(withdrawn)).status, 'stopped')

  const moveFollowUp = async (id, version, step) => (await db.query('select public.move_visitor_follow_up($1, $2, $3) as result', [id, version, step])).rows[0].result
  const movable = await getPerson(await registerWithConsent('+5511999990006'))
  const beforeMove = await queue(movable)
  assert.equal(beforeMove.next_contact_at.getTime(), await midnight(1))
  await assert.rejects(() => followUpAction(movable, beforeMove.version, 'contact'), error => error.code === 'P0409')
  const moved = await moveFollowUp(movable, beforeMove.version, 4)
  assert.equal(moved.current_step, 4)
  assert.equal(moved.last_contact_at, null)
  assert.equal(Date.parse(moved.next_contact_at), await midnight(14))
  await assert.rejects(() => moveFollowUp(movable, beforeMove.version, 6), error => error.code === 'P0409')
  await assert.rejects(() => moveFollowUp(movable, moved.version, 7), error => error.code === '22023')
  assert.equal((await db.query('select count(*)::int as count from public.visitor_follow_up_contacts where person_id = $1', [movable])).rows[0].count, 0)
  await assert.rejects(() => followUpAction(movable, moved.version, 'contact'), error => error.code === 'P0409')
  await assert.rejects(() => followUpAction(movable, moved.version, 'release'), error => error.code === '42501')
  await db.exec(`select set_config('request.jwt.claim.sub', '${admin}', false)`)
  const released = await followUpAction(movable, moved.version, 'release')
  assert.equal(released.contact_released, true)
  assert.equal(released.next_contact_at, moved.next_contact_at)
  const previewed = await followUpAction(movable, released.version, 'preview_contact')
  assert.equal(previewed.version, released.version)
  assert.equal(previewed.phone_normalized, '+5511999990006')
  assert.equal((await db.query('select count(*)::int as count from public.visitor_follow_up_contacts where person_id = $1', [movable])).rows[0].count, 0)
  await db.exec(`select set_config('request.jwt.claim.sub', '${team}', false)`)
  await assert.rejects(() => followUpAction(movable, released.version, 'contact'), error => error.code === 'P0409')
  await assert.rejects(() => followUpAction(movable, released.version, 'preview_contact'), error => error.code === '42501')
  await db.exec(`select set_config('request.jwt.claim.sub', '${admin}', false)`)
  const stageFourContact = await followUpAction(movable, released.version, 'contact')
  assert.equal(stageFourContact.current_step, 5)
  assert.equal(stageFourContact.contact_released, false)
  assert.equal(Date.parse(stageFourContact.next_contact_at), await midnight(7))
  const nextRelease = await followUpAction(movable, stageFourContact.version, 'release')
  const movedBack = await moveFollowUp(movable, nextRelease.version, 2)
  assert.equal(movedBack.contact_released, false)
  await db.exec(`select set_config('request.jwt.claim.sub', '${team}', false)`)
  assert.equal(movedBack.last_contact_at, stageFourContact.last_contact_at)
  assert.equal(Date.parse(movedBack.next_contact_at), await midnight(3))
  await assert.rejects(() => followUpAction(movable, movedBack.version, 'contact'), error => error.code === 'P0409')
  await db.exec('reset role')
  await db.query("update public.visitor_follow_ups set next_contact_at = now() - interval '1 minute' where person_id = $1", [movable])
  await db.exec('set role authenticated')
  const stageTwoContact = await followUpAction(movable, movedBack.version, 'contact')
  const undoStageTwo = await followUpAction(movable, stageTwoContact.version, 'undo')
  assert.equal(undoStageTwo.current_step, 2)
  assert.equal(undoStageTwo.last_contact_at, stageFourContact.last_contact_at)
  assert.equal(Date.parse(undoStageTwo.next_contact_at), await midnight(3))
  assert.deepEqual((await db.query('select from_step, to_step from public.visitor_follow_up_stage_moves where person_id = $1 order by id', [movable])).rows,
    [{ from_step: 1, to_step: 4 }, { from_step: 5, to_step: 2 }])
  await assert.rejects(() => moveFollowUp(withdrawn, 2, 3), error => error.code === 'P0409')
  const saveMessage = (step, body, expectedBody) => db.query(
    'select public.save_visitor_follow_up_message($1, $2, $3) as body', [step, body, expectedBody],
  )
  await assert.rejects(() => saveMessage(1, 'Mensagem não autorizada', null), error => error.code === '42501')
  await db.exec(`select set_config('request.jwt.claim.sub', '${admin}', false)`)
  await assert.rejects(() => saveMessage(1, ' \n\t ', null), error => error.code === '22023')
  await assert.rejects(() => saveMessage(7, 'Etapa inválida', null), error => error.code === '22023')
  assert.equal((await saveMessage(1, 'Texto inicial', null)).rows[0].body, 'Texto inicial')
  await assert.rejects(() => saveMessage(1, 'Edição concorrente', null), error => error.code === 'P0409')
  assert.equal((await saveMessage(1, 'Texto atualizado', 'Texto inicial')).rows[0].body, 'Texto atualizado')
  await assert.rejects(() => saveMessage(1, 'Edição desatualizada', 'Texto inicial'), error => error.code === 'P0409')
  await db.exec(`select set_config('request.jwt.claim.sub', '${team}', false)`)
  assert.deepEqual((await db.query('select step, body from public.visitor_follow_up_messages')).rows,
    [{ step: 1, body: 'Texto atualizado' }])
  await assert.rejects(() => db.query("update public.visitor_follow_up_messages set body = 'Tentativa direta'"), error => error.code === '42501')
  await db.exec('reset role; set role anon')
  await assert.rejects(() => queue(withdrawn), error => error.code === '42501')
  await assert.rejects(() => followUpAction(withdrawn, 1, 'contact'), error => error.code === '42501')
  await assert.rejects(() => moveFollowUp(movable, undoStageTwo.version, 5), error => error.code === '42501')
  await assert.rejects(() => db.query('select body from public.visitor_follow_up_messages'), error => error.code === '42501')
  console.log('Visitor follow-up verified: consent, message deadlines, backfill, moves, undo, early WhatsApp release, and template editing permissions.')
} finally {
  await db.close()
}
