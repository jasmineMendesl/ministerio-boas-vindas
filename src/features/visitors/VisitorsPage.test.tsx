import { afterEach, describe, expect, it, vi } from 'vitest'
import { beforeEach } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { churchDate } from '../../lib/church-date'

const visitorAuth = vi.hoisted(() => ({ email: 'equipe@example.org', role: 'team' as 'team' | 'admin' }))
const giftSupabase = vi.hoisted(() => {
  const tables: Record<string, unknown[]> = {}
  const insert = vi.fn(async () => ({ error: null }))
  const upsert = vi.fn(async (note: { person_id: string; note: string }) => {
    tables.visitor_staff_notes = [note]
    return { error: null }
  })
  const deleteReport = vi.fn(async (_column: string, _id: string) => {
    tables.visitor_service_gift_reports = []
    return { error: null }
  })
  const from = (table: string) => {
    const query = {
      select: () => query, order: () => query, in: () => query, insert, upsert,
      delete: () => ({ eq: deleteReport }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(resolve),
    }
    return query
  }
  return { from, rpc: vi.fn(), insert, upsert, deleteReport, tables }
})

vi.mock('../../app/AuthProvider', () => ({ useAuth: () => ({ session: { user: { id: 'auth-team-1', email: visitorAuth.email } }, role: visitorAuth.role, loading: false }) }))
vi.mock('../../lib/supabase', () => ({ supabase: giftSupabase }))

import { VisitorsPage } from './VisitorsPage'

function showVisitors(tab = '') {
  return render(<MemoryRouter initialEntries={[`/visitantes${tab}`]}><VisitorsPage /></MemoryRouter>)
}

describe('Visitors screen', () => {
  afterEach(() => cleanup())
  beforeEach(() => {
    visitorAuth.role = 'team'
    giftSupabase.tables.visitor_service_gift_reports = []
    giftSupabase.tables.visitor_staff_notes = []
    giftSupabase.tables.visitors = [{
      id: 'visit-1', person_id: 'person-1', source: 'staff', registered_at: `${churchDate()}T15:00:00Z`,
      visited_on: churchDate(), contact_consent: true,
      person: { id: 'person-1', full_name: 'Visitante de Teste', phone_normalized: '+5511999991000' },
      prayer: { request_text: 'Pedido de oração para a família.' },
    }]
    vi.clearAllMocks()
  })

  it.each(['', '?tab=follow-up&stage=1'])('oculta o acompanhamento para o time em /visitantes%s', async path => {
    showVisitors(path)
    await screen.findAllByRole('button', { name: 'Ver detalhes de Visitante de Teste' })
    expect(screen.queryByRole('tab', { name: 'Acompanhamento' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Acompanhamento de visitantes' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'Visitantes cadastrados' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: 'Fechamento de mimos' })).toBeTruthy()
  })

  it('combina a busca com um único seletor de mês e ano', async () => {
    showVisitors()
    const name = 'Ver detalhes de Visitante de Teste'
    await screen.findAllByRole('button', { name })
    const period = screen.getByLabelText<HTMLInputElement>('Mês e ano da visita')
    expect(period.type).toBe('month')
    expect(period.value).toBe(churchDate().slice(0, 7))
    expect(screen.queryByLabelText('Filtrar culto')).toBeNull()
    expect(screen.queryByLabelText('Filtrar origem do cadastro')).toBeNull()
    const search = screen.getByRole('searchbox')
    fireEvent.change(search, { target: { value: 'Teste' } })
    fireEvent.change(period, { target: { value: '2001-04' } })
    expect(screen.queryByRole('button', { name })).toBeNull()
    fireEvent.change(period, { target: { value: '' } })
    expect(screen.getAllByRole('button', { name })).toHaveLength(1)
    expect(search.getAttribute('value')).toBe('Teste')
  })

  it('opens registration outside the animated page even when the list is empty', async () => {
    giftSupabase.tables.visitors = []
    const { container } = showVisitors()
    await screen.findByText(/Nenhum visitante encontrado/)
    fireEvent.click(screen.getByRole('button', { name: /Cadastrar Visitante/ }))
    const dialog = screen.getByRole('dialog')
    expect(container.contains(dialog)).toBe(false)
    expect(within(dialog).getByRole('button', { name: 'Concluir' })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('loads registered visitors and switches to the gift report tab', async () => {
    showVisitors()
    expect(screen.getByRole('heading', { name: 'Visitantes' })).toBeTruthy()
    const details = await screen.findAllByRole('button', { name: 'Ver detalhes de Visitante de Teste' })
    expect(details.length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('tab', { name: 'Fechamento de mimos' }))
    expect(screen.getByRole('heading', { name: 'Fechamento de mimos por culto' })).toBeTruthy()
    expect(screen.getByText('Nenhum fechamento registrado.')).toBeTruthy()
    expect(screen.queryByText(/Material de recepção e acolhimento|Instruções para Voluntários|Baixar PDF/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Excluir fechamento/ })).toBeNull()
  })

  it('shows the saved prayer request in visitor details', async () => {
    showVisitors()
    const [details] = await screen.findAllByRole('button', { name: 'Ver detalhes de Visitante de Teste' })
    fireEvent.click(details)
    expect(within(screen.getByRole('dialog')).getByText('Pedido de oração para a família.')).toBeTruthy()
  })

  it('saves the service date, slot, gift count and authenticated leader id to Supabase', async () => {
    showVisitors('?tab=gifts')
    await screen.findByText('Nenhum fechamento registrado.')
    fireEvent.click(screen.getByRole('button', { name: /Registrar fechamento/ }))
    fireEvent.change(screen.getByLabelText(/Quantidade de mimos/), { target: { value: '6' } })
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Culto'), { target: { value: 'Domingo às 18h' } })
    fireEvent.click(screen.getByRole('button', { name: /Revisar fechamento/ }))
    expect(screen.getByRole('dialog', { name: /Confirme os dados do fechamento/ })).toBeTruthy()
    expect(giftSupabase.insert).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Confirmar e salvar/ }))
    await screen.findByText('Fechamento de mimos registrado.')
    expect(giftSupabase.insert).toHaveBeenCalledWith(expect.objectContaining({
      service_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      service_label: 'Domingo às 18h',
      gifts_delivered: 6,
      responsible_user_id: 'auth-team-1',
    }))
  })

  it('allows admins to delete a gift report only after confirmation', async () => {
    visitorAuth.role = 'admin'
    giftSupabase.tables.visitor_service_gift_reports = [{
      id: 'report-1', service_date: '2026-11-01', service_label: 'Domingo às 18h', gifts_delivered: 6,
      responsible_user_id: 'auth-team-1', responsible_profile: { display_name: 'Líder de exemplo' },
    }]
    showVisitors('?tab=gifts')
    expect(await screen.findByText('Líder de exemplo')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Excluir fechamento de/ }))
    expect(screen.getByRole('alertdialog', { name: /Excluir fechamento/ })).toBeTruthy()
    expect(giftSupabase.deleteReport).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Excluir fechamento' }))
    await screen.findByText('Fechamento excluído.')
    expect(giftSupabase.deleteReport).toHaveBeenCalledOnce()
    expect(giftSupabase.deleteReport).toHaveBeenCalledWith('id', 'report-1')
    expect(screen.getByText('Nenhum fechamento registrado.')).toBeTruthy()
  })

  it('saves team notes and registers visitors through Supabase', async () => {
    showVisitors()
    const [addNote] = await screen.findAllByRole('button', { name: /Adicionar informa.*Visitante de Teste/ })
    fireEvent.click(addNote)
    const noteDialog = within(screen.getByRole('dialog'))
    fireEvent.change(noteDialog.getByRole('textbox'), { target: { value: 'Receber na entrada principal.' } })
    fireEvent.click(noteDialog.getByRole('button', { name: 'Salvar informação' }))
    expect(await screen.findByText('Informação interna salva.')).toBeTruthy()
    expect(giftSupabase.upsert).toHaveBeenCalledWith({ person_id: 'person-1', note: 'Receber na entrada principal.', updated_by: 'auth-team-1' }, { onConflict: 'person_id' })

    giftSupabase.rpc.mockResolvedValue({ error: null })
    fireEvent.click(screen.getByRole('button', { name: /Cadastrar Visitante/ }))
    const registration = within(screen.getByRole('dialog'))
    fireEvent.change(registration.getByLabelText(/Nome completo/), { target: { value: 'Nova Visitante' } })
    fireEvent.change(registration.getByLabelText(/Telefone/), { target: { value: '(11) 99999-1234' } })
    fireEvent.click(registration.getByRole('button', { name: 'Concluir' }))
    await screen.findByText(/Cadastro e visita registrados/)
    expect(giftSupabase.rpc).toHaveBeenCalledWith('register_staff_visitor_details', expect.objectContaining({
      p_full_name: 'Nova Visitante', p_phone_normalized: '+5511999991234', p_visited_on: churchDate(), p_contact_consent: false,
    }))
  })
})
