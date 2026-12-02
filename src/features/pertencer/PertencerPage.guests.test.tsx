import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { PertencerPage } from './PertencerPage'

const mocks = vi.hoisted(() => ({ role: 'admin', from: vi.fn(), rpc: vi.fn() }))
vi.mock('../../app/AuthProvider', () => ({ useAuth: () => ({ role: mocks.role, session: { user: { id: 'staff' } } }) }))
vi.mock('../../lib/supabase', () => ({ supabase: { from: mocks.from, rpc: mocks.rpc } }))

afterEach(() => { cleanup(); vi.resetAllMocks() })

function showGuest(role: 'admin' | 'team') {
  mocks.role = role
  const invitation = { id: 'invite-1', follow_up_id: 'follow-up-1', attendance: 'pending', attended: false, person: { full_name: 'Pessoa Teste', phone_normalized: '+5511999990000' } }
  const rows: Record<string, unknown[]> = {
    pertencer_events: [{ id: 'cafe', event_date: '2099-10-10', title: 'Próximo Café', closed_at: null }],
    event_invitations: [invitation],
    follow_ups: [{ id: 'follow-up-1', decision_id: 'decision-1' }],
    decisions: [{ id: 'decision-1', decision_type: 'acceptance', decided_on: '2026-11-15' }],
  }
  mocks.from.mockImplementation((table: string) => {
    const query = {
      select: () => query, in: () => query, gte: () => query, is: () => query,
      order: () => query, limit: () => query, eq: () => query,
      then: (resolve: (result: unknown) => unknown) => Promise.resolve({ data: rows[table], error: null }).then(resolve),
    }
    return query
  })
  mocks.rpc.mockImplementation(async (name: string, args: { p_status?: string; p_attended?: boolean }) => {
    if (name === 'admin_delete_staff_decision') rows.event_invitations = []
    if (name === 'set_pertencer_invitation_status' && args.p_status) invitation.attendance = args.p_status
    if (name === 'set_pertencer_invitation_attendance' && args.p_attended !== undefined) invitation.attended = args.p_attended
    return { error: null }
  })
  render(<MemoryRouter><PertencerPage /></MemoryRouter>)
  return screen.findByText('Pessoa Teste')
}

it('exclui a decisão pelo ID da decisão após confirmar e atualiza a lista', async () => {
  await showGuest('admin')
  const deleteButton = screen.getByRole('button', { name: 'Excluir decisão de Pessoa Teste' })
  fireEvent.click(deleteButton)
  const dialog = within(screen.getByRole('alertdialog', { name: 'Excluir esta decisão?' }))
  expect(dialog.getByText(/Pessoa Teste · Aceitação/)).toBeTruthy()
  fireEvent.click(dialog.getByRole('button', { name: 'Cancelar' }))
  expect(mocks.rpc).not.toHaveBeenCalled()

  fireEvent.click(deleteButton)
  mocks.rpc.mockResolvedValueOnce({ error: { code: '42501' } })
  const confirm = screen.getByRole('button', { name: 'Confirmar exclusão' })
  fireEvent.click(confirm)
  expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível excluir a decisão')
  expect(screen.getByText('Pessoa Teste')).toBeTruthy()

  fireEvent.click(confirm)
  await screen.findByText('Nenhum convite encontrado para esta edição.')
  expect(mocks.rpc).toHaveBeenLastCalledWith('admin_delete_staff_decision', { p_decision_id: 'decision-1' })
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.queryByText('Pessoa Teste')).toBeNull()
  expect(screen.getByRole('status').textContent).toContain('Decisão excluída')
})

it('oculta o botão de exclusão para a equipe sem perfil de administração', async () => {
  await showGuest('team')
  expect(screen.queryByRole('button', { name: /Excluir decisão/ })).toBeNull()
  expect(screen.getByText('1 convidado listado')).toBeTruthy()
  expect(screen.getByText('(11) 99999-0000')).toBeTruthy()
  const search = screen.getByRole('searchbox', { name: 'Buscar por nome ou contato' })
  fireEvent.change(search, { target: { value: '(11) 99999-0000' } })
  expect(screen.getByText('Pessoa Teste')).toBeTruthy()
  fireEvent.change(search, { target: { value: '2222' } })
  expect(screen.queryByText('Pessoa Teste')).toBeNull()
})

it('registra o check-in pelo controle na lista de convidados', async () => {
  await showGuest('admin')
  const checkin = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Check-in de Pessoa Teste' })
  expect(checkin.selectedOptions[0].text).toBe('Não compareceu')
  fireEvent.change(checkin, { target: { value: 'true' } })
  expect(await screen.findByText('Presença da edição atualizada.')).toBeTruthy()
  expect(mocks.rpc).toHaveBeenCalledWith('set_pertencer_invitation_attendance', { p_invitation_id: 'invite-1', p_attended: true })
  expect(checkin.selectedOptions[0].text).toBe('Compareceu')
})

it('mostra convites arquivados apenas no filtro Arquivado e permite reativá-los', async () => {
  await showGuest('admin')
  const status = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'Status do convite de Pessoa Teste' })
  fireEvent.change(status(), { target: { value: 'archived' } })
  const archived = await screen.findByRole('button', { name: 'Arquivado (1)' })
  expect(screen.getByRole('button', { name: 'Todos (0)' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.queryByText('Pessoa Teste')).toBeNull()
  expect(mocks.rpc).toHaveBeenCalledWith('set_pertencer_invitation_status', { p_follow_up_id: 'follow-up-1', p_event_id: 'cafe', p_status: 'archived' })
  fireEvent.click(archived)
  expect(screen.getByText('Pessoa Teste')).toBeTruthy()
  expect(status().value).toBe('archived')

  fireEvent.change(status(), { target: { value: 'pending' } })
  await screen.findByRole('button', { name: 'Arquivado (0)' })
  expect(screen.queryByText('Pessoa Teste')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Todos (1)' }))
  expect(screen.getByText('Pessoa Teste')).toBeTruthy()
})
