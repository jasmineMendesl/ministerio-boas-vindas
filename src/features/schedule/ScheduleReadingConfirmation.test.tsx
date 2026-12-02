import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { SchedulePage } from './SchedulePage'

const mocks = vi.hoisted(() => ({ role: 'team', userId: 'person-1', from: vi.fn(), rpc: vi.fn() }))
vi.mock('../../app/AuthProvider', () => ({ useAuth: () => ({ role: mocks.role, session: { user: { id: mocks.userId } } }) }))
vi.mock('../../lib/supabase', () => ({ supabase: { from: mocks.from, rpc: mocks.rpc } }))

afterEach(() => { cleanup(); vi.resetAllMocks() })

function showSchedule({ admin = false, assigned = true, published = true, extra = false } = {}) {
  mocks.role = admin ? 'admin' : 'team'
  mocks.userId = assigned ? 'person-1' : 'person-3'
  const tables: Record<string, Record<string, unknown>[]> = {
    ministry_schedules: [{ id: 'schedule-1', service_date: '2099-12-13', service_label: 'Domingo às 18h', published_at: published ? '2099-12-10T12:00:00Z' : null, special_observation: null }],
    ministry_schedule_assignments: [
      { id: 'assignment-1', schedule_id: 'schedule-1', volunteer_profile_id: 'person-1', ministry_role: 'portaria' },
      { id: 'assignment-2', schedule_id: 'schedule-1', volunteer_profile_id: 'person-1', ministry_role: 'leader' },
      { id: 'assignment-3', schedule_id: 'schedule-1', volunteer_profile_id: 'person-2', ministry_role: 'seat_direction' },
    ],
    ministry_extra_schedules: [{ id: 'extra-1', title: 'Evento especial', event_date: '2099-12-14', members_needed: 2, member_ids: ['person-1', 'person-2'] }],
    profiles: [{ id: 'person-1', display_name: 'Ana', active: true }, { id: 'person-2', display_name: 'Bruna', active: true }],
    ministry_schedule_read_confirmations: [{ schedule_id: 'schedule-1', volunteer_profile_id: 'person-2', confirmed_at: '2099-12-11T12:00:00Z' }],
  }
  mocks.from.mockImplementation((table: string) => {
    let data = tables[table] ?? []
    const query = {
      select: () => query, order: () => query, gte: () => query,
      eq: (column: string, value: unknown) => { data = data.filter(row => row[column] === value); return query },
      then: (resolve: (result: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve),
    }
    return query
  })
  mocks.rpc.mockImplementation(async (_name, args) => {
    const timestamp = '2099-12-12T12:00:00Z'
    tables.ministry_schedule_read_confirmations.push({ schedule_id: args.p_schedule_id, extra_schedule_id: args.p_extra_schedule_id, volunteer_profile_id: mocks.userId, confirmed_at: timestamp })
    return { data: timestamp, error: null }
  })
  return render(<MemoryRouter initialEntries={[extra ? '/escala?tab=extra' : '/escala?schedule=schedule-1']}><SchedulePage /></MemoryRouter>)
}

it.each([false, true])('confirma a própria leitura e mantém o resultado ao reabrir uma escala (extra: %s)', async extra => {
  showSchedule({ extra })
  const panel = within(await screen.findByRole('region', { name: 'Confirmação de leitura' }))
  const confirm = panel.getByRole<HTMLButtonElement>('button', { name: 'Confirmar leitura' })
  await waitFor(() => expect(confirm.disabled).toBe(false))
  expect(panel.queryByText(/confirmaram a leitura/)).toBeNull()
  mocks.rpc.mockResolvedValueOnce({ error: { message: 'offline' } })
  fireEvent.click(confirm)
  expect((await panel.findByRole('alert')).textContent).toContain('Não foi possível confirmar')
  fireEvent.click(confirm)
  expect(await panel.findByText('Leitura confirmada')).toBeTruthy()
  expect(mocks.rpc).toHaveBeenLastCalledWith('confirm_ministry_schedule_reading', extra ? { p_extra_schedule_id: 'extra-1' } : { p_schedule_id: 'schedule-1' })

  if (!extra) {
    const toggle = screen.getByRole('button', { name: /Domingo às 18h.*Publicada/ })
    fireEvent.click(toggle)
    fireEvent.click(toggle)
    const reopened = within(await screen.findByRole('region', { name: 'Confirmação de leitura' }))
    expect(await reopened.findByText('Leitura confirmada')).toBeTruthy()
  }
})

it('mostra ao administrador quem leu e conta cada voluntário uma vez', async () => {
  showSchedule({ admin: true, assigned: false })
  fireEvent.click(await screen.findByText('1 de 2 confirmaram a leitura'))
  const panel = within(screen.getByRole('region', { name: 'Confirmação de leitura' }))
  const rows = panel.getAllByRole('listitem')
  expect(rows.map(row => row.textContent)).toEqual(['AnaPendente', 'BrunaConfirmada'])
  expect(panel.queryByRole('button', { name: 'Confirmar leitura' })).toBeNull()
})

it.each([{ assigned: false }, { admin: true, published: false }])('oculta a confirmação sem atribuição ou em rascunho (%o)', async options => {
  showSchedule(options)
  await screen.findByText('Observação desta escala')
  expect(screen.queryByRole('region', { name: 'Confirmação de leitura' })).toBeNull()
  expect(mocks.from).not.toHaveBeenCalledWith('ministry_schedule_read_confirmations')
})
