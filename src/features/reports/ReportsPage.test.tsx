import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReportsPage } from './ReportsPage'

const { from } = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('../../app/AuthProvider', () => ({ useAuth: () => ({ role: 'admin' }) }))
vi.mock('../../lib/supabase', () => ({ supabase: { from } }))

afterEach(() => { cleanup(); vi.useRealTimers() })

it('resume as presenças por convocação e conta cada turno uma vez', async () => {
  vi.setSystemTime(new Date('2026-12-20T12:00:00Z'))
  const tables: Record<string, Record<string, unknown>[]> = {
    ministry_schedules: [
      { id: 'shift-1', service_date: '2026-12-06' },
      { id: 'shift-2', service_date: '2026-12-13' },
      { id: 'shift-3', service_date: '2026-11-22' },
    ],
    ministry_schedule_assignments: [
      { schedule_id: 'shift-1', volunteer_profile_id: 'ana', ministry_role: 'portaria' },
      { schedule_id: 'shift-1', volunteer_profile_id: 'ana', ministry_role: 'leader' },
      { schedule_id: 'shift-1', volunteer_profile_id: 'bruna', ministry_role: 'seat_direction' },
      { schedule_id: 'shift-2', volunteer_profile_id: 'ana', ministry_role: 'portaria' },
      { schedule_id: 'shift-3', volunteer_profile_id: 'ana', ministry_role: 'portaria' },
    ],
    ministry_schedule_attendance: [{ schedule_id: 'shift-1', volunteer_profile_id: 'bruna', was_absent: true }],
    profiles: [{ id: 'ana', display_name: 'Ana' }, { id: 'bruna', display_name: 'Bruna' }],
  }
  from.mockImplementation((table: string) => {
    let rows = tables[table]
    const query = {
      select: () => query,
      gte: (column: string, value: string) => { rows = rows.filter(row => String(row[column]) >= value); return query },
      lte: (column: string, value: string) => { rows = rows.filter(row => String(row[column]) <= value); return query },
      in: (column: string, values: string[]) => { rows = rows.filter(row => values.includes(String(row[column]))); return query },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve),
    }
    return query
  })

  render(<ReportsPage/>)
  const summary = within(screen.getByRole('region', { name: 'Resumo mensal' }))
  const card = (label: string) => within(summary.getByRole('heading', { name: label }).closest('article')!)
  const progress = await summary.findByRole('progressbar', { name: 'Percentual de presença' })
  expect(progress.getAttribute('aria-valuetext')).toMatch(/66,7\s*%/)
  expect(summary.getByText('1 ausência registrada em 3 convocações.')).toBeTruthy()
  expect(card('Voluntários escalados').getByText('2')).toBeTruthy()
  expect(card('Presenças').getByText('2')).toBeTruthy()
  expect(card('Faltas').getByText('1')).toBeTruthy()
  expect(card('Escalas no mês').getByText('2')).toBeTruthy()

  const team = within(screen.getByRole('region', { name: 'Presenças e faltas por voluntário' }))
  const mobile = within(team.getByRole('list', { name: 'Presenças e faltas da equipe' }))
  expect(mobile.getByText('2/2 presenças')).toBeTruthy()
  expect(mobile.getByText('1 falta')).toBeTruthy()
  fireEvent.click(team.getByRole('button', { name: 'Faltas (1)' }))
  expect(mobile.getByText('Bruna')).toBeTruthy()
  expect(mobile.queryByText('Ana')).toBeNull()
  fireEvent.click(team.getByRole('button', { name: 'Presentes (1)' }))
  expect(mobile.getByText('Ana')).toBeTruthy()
  expect(mobile.queryByText('Bruna')).toBeNull()
  fireEvent.click(team.getByRole('button', { name: 'Todos (2)' }))
  const search = team.getByRole('searchbox', { name: 'Buscar por voluntário ou função' })
  fireEvent.change(search, { target: { value: 'lider' } })
  expect(mobile.getByText('Ana')).toBeTruthy()
  expect(mobile.queryByText('Bruna')).toBeNull()
  fireEvent.change(search, { target: { value: 'portaria' } })
  expect(mobile.getByText('Ana')).toBeTruthy()
  fireEvent.change(search, { target: { value: 'bruna' } })
  expect(mobile.getByText('Bruna')).toBeTruthy()
  expect(team.getByRole('table')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
  expect(await summary.findByText('Nenhuma ausência registrada em 1 convocação.')).toBeTruthy()
  expect(summary.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100')

  fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
  expect(await summary.findByText('Nenhuma convocação no período.')).toBeTruthy()
  expect(summary.queryByRole('progressbar')).toBeNull()
  expect(card('Escalas no mês').getByText('0')).toBeTruthy()
})
