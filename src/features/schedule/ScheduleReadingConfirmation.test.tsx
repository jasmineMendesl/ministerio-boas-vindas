import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { SchedulePage } from './SchedulePage'

const mocks = vi.hoisted(() => ({ role: 'team', userId: 'person-1', from: vi.fn(), rpc: vi.fn(), invoke: vi.fn() }))
vi.mock('../../app/AuthProvider', () => ({ useAuth: () => ({ role: mocks.role, session: { user: { id: mocks.userId } } }) }))
vi.mock('../../lib/supabase', () => ({ supabase: { from: mocks.from, rpc: mocks.rpc, functions: { invoke: mocks.invoke } } }))

afterEach(() => { cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals() })

function showSchedule({ admin = false, assigned = true, published = true, extra = false, mobile = false, fromList = false } = {}) {
  if (mobile) vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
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
  const entry = extra ? '/escala?tab=extra' : fromList ? '/escala' : '/escala?schedule=schedule-1'
  return render(<MemoryRouter initialEntries={[entry]}><SchedulePage /></MemoryRouter>)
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

it('abre o detalhe móvel pela lista com as funções por pessoa, progresso, aviso e edição', async () => {
  showSchedule({ admin: true, assigned: false, mobile: true, fromList: true })
  mocks.invoke.mockResolvedValue({ data: { configured: true, sent: 2 }, error: null })
  const viewTeam = await screen.findByRole('button', { name: 'Ver equipe de Domingo às 18h' })
  expect(screen.getByRole('heading', { name: 'Cultos Programados' })).toBeTruthy()
  expect(screen.getByText('1 celebração')).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Domingo às 18h00' })).toBeTruthy()
  expect(screen.getByRole('button', { name: /Excluir escala de Domingo às 18h/ })).toBeTruthy()
  fireEvent.click(viewTeam)
  expect(await screen.findByText('1/2 voluntários confirmados')).toBeTruthy()
  expect(screen.getByRole<HTMLProgressElement>('progressbar').value).toBe(1)
  expect(screen.getByText('Líder: Ana')).toBeTruthy()
  const team = within(screen.getByRole('list', { name: 'Equipe escalada' }))
  expect(team.getAllByRole('listitem')).toHaveLength(2)
  const ana = within(team.getByText('Ana').closest('li')!)
  expect(ana.getByText('Portaria')).toBeTruthy()
  expect(ana.getByText('Líder')).toBeTruthy()
  expect(screen.getByText('Confirmado').closest('li')?.textContent).toContain('Bruna')
  expect(screen.getAllByText('Leitura pendente')).toHaveLength(1)
  expect(mocks.invoke).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Notificar toda a equipe do culto' }))
  expect(await screen.findByText('Aviso enviado para 2 dispositivo(s).')).toBeTruthy()
  expect(mocks.invoke).toHaveBeenCalledWith('notify-schedule-published', { body: { scheduleId: 'schedule-1' } })

  fireEvent.click(screen.getByRole('button', { name: 'Editar escala deste culto' }))
  expect(screen.getByRole('combobox', { name: 'Selecionar voluntário para Portaria' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Voltar aos detalhes' }))
  expect(screen.getByRole('heading', { name: 'Domingo às 18h' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Voltar para Escala' }))
  expect(screen.getByRole('button', { name: 'Ver equipe de Domingo às 18h' })).toBeTruthy()
})

it('exibe edição, publicação e exclusão no card móvel em rascunho', async () => {
  showSchedule({ admin: true, published: false, mobile: true, fromList: true })
  const edit = await screen.findByRole('button', { name: 'Editar escala de Domingo às 18h' })
  expect(screen.getByText('Em rascunho')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Publicar escala de Domingo às 18h' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Excluir escala de Domingo às 18h/ }))
  const dialog = within(screen.getByRole('alertdialog'))
  expect(dialog.getByText(/Excluir a escala Domingo às 18h/)).toBeTruthy()
  fireEvent.click(dialog.getByRole('button', { name: 'Cancelar' }))
  fireEvent.click(edit)
  expect(screen.getByRole('combobox', { name: 'Selecionar voluntário para Portaria' })).toBeTruthy()
})

it('abre o link de detalhes no celular e mostra ao voluntário só a própria confirmação', async () => {
  showSchedule({ mobile: true })
  const confirm = await screen.findByRole<HTMLButtonElement>('button', { name: 'Confirmar leitura' })
  await waitFor(() => expect(confirm.disabled).toBe(false))
  expect(screen.getByText('2 voluntários escalados')).toBeTruthy()
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.queryByText('Confirmado')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Notificar toda a equipe do culto' })).toBeNull()
  fireEvent.click(confirm)
  expect(await screen.findByText('Leitura confirmada')).toBeTruthy()
  expect(screen.getByText('Confirmado').closest('li')?.textContent).toContain('Ana')
})
