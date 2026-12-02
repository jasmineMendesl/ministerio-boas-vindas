import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }))
vi.mock('../../app/AuthProvider', () => ({ useAuth: () => ({ role: 'admin', session: { user: { id: 'admin-1' } } }) }))
vi.mock('../../lib/supabase', () => ({ supabase: mocks }))
import { SchedulePage } from './SchedulePage'

const services = ['Quinta às 19h15', 'Domingo às 10h', 'Domingo às 18h']
const schedules = services.map((service_label, index) => ({
  id: `schedule-${index}`, service_label, service_date: index === 0 ? '2099-12-10' : '2099-12-13',
  published_at: '2099-12-01T12:00:00Z', special_observation: null,
}))

describe('editing an existing schedule', () => {
  beforeEach(() => {
    let assignments = schedules.flatMap(schedule => [
      { id: `${schedule.id}-primary`, schedule_id: schedule.id, volunteer_profile_id: 'person-1', ministry_role: 'portaria' },
      { id: `${schedule.id}-leader`, schedule_id: schedule.id, volunteer_profile_id: 'person-1', ministry_role: 'leader' },
      { id: `${schedule.id}-other`, schedule_id: schedule.id, volunteer_profile_id: 'person-2', ministry_role: 'seat_direction' },
    ])
    const tables: Record<string, unknown[]> = {
      ministry_schedules: schedules,
      profiles: [{ id: 'person-1', display_name: 'Bruna' }, { id: 'person-2', display_name: 'Ana' }],
    }
    mocks.from.mockImplementation((table: string) => {
      const query = { select: () => query, order: () => query, eq: () => query, gte: () => query,
        then: (resolve: (result: unknown) => unknown) => Promise.resolve({
          data: table === 'ministry_schedule_assignments' ? assignments : tables[table] ?? [], error: null,
        }).then(resolve) }
      return query
    })
    mocks.rpc.mockImplementation(async (_name, { p_assignment_id }) => {
      const target = assignments.find(item => item.id === p_assignment_id)!
      assignments = assignments.filter(item => item.schedule_id !== target.schedule_id || item.volunteer_profile_id !== target.volunteer_profile_id)
      return { data: p_assignment_id, error: null }
    })
  })
  afterEach(cleanup)

  async function openEditor(service: string) {
    render(<MemoryRouter><SchedulePage /></MemoryRouter>)
    const card = (await screen.findByText(service)).closest('section')!
    const editor = within(card)
    fireEvent.click(editor.getByRole('button', { name: 'Editar escala' }))
    return editor
  }

  it.each(services)('saves a removal from %s without changing the other services', async service => {
    const editor = await openEditor(service)
    expect(editor.getByRole('button', { name: 'Remover Bruna da função Líder' })).toBeTruthy()
    fireEvent.click(editor.getByRole('button', { name: 'Remover Bruna da função Portaria' }))

    await screen.findByText('Atribuição removida da escala.')
    expect(mocks.rpc).toHaveBeenCalledWith('remove_ministry_schedule_assignment', { p_assignment_id: `${schedules[services.indexOf(service)].id}-primary` })
    expect(editor.queryByRole('button', { name: /Remover Bruna/ })).toBeNull()
    expect(editor.getByRole('button', { name: 'Remover Ana da função Direcionamento de assentos' })).toBeTruthy()
    fireEvent.click(editor.getByRole('button', { name: 'Concluir edição' }))
    expect(editor.getByText('1 voluntário escalado')).toBeTruthy()
    expect(screen.getAllByText('2 voluntários escalados')).toHaveLength(2)
  })

  it('keeps the assignments available for retry when the database does not confirm removal', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null })
    const editor = await openEditor(services[0])
    fireEvent.click(editor.getByRole('button', { name: 'Remover Bruna da função Portaria' }))
    await screen.findByRole('alert')
    expect(editor.getByRole('button', { name: 'Remover Bruna da função Portaria' })).toBeTruthy()
    expect(editor.getByRole('button', { name: 'Remover Bruna da função Líder' })).toBeTruthy()
    expect(screen.queryByText('Atribuição removida da escala.')).toBeNull()
  })

  it('keeps existing team members available for complementary roles and filters new primary assignments', async () => {
    const editor = await openEditor(services[1])
    const support = within(editor.getByRole('combobox', { name: 'Selecionar voluntário para Apoio' }))
    expect(support.getByRole('option', { name: /^Bruna/ })).toBeTruthy()

    fireEvent.click(editor.getByRole('button', { name: 'Remover Bruna da função Portaria' }))
    await screen.findByText('Atribuição removida da escala.')
    const portaria = editor.getByRole<HTMLSelectElement>('combobox', { name: 'Selecionar voluntário para Portaria' })
    expect(within(portaria).queryByRole('option', { name: /^Bruna/ })).toBeNull()
    expect(portaria.disabled).toBe(true)
  })
})
