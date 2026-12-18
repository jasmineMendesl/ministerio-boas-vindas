import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { churchDate } from '../../lib/church-date'

const database = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), invoke: vi.fn() }))
vi.mock('../../app/AuthProvider', () => ({ useAuth: () => ({ session: { user: { id: 'team-1' } }, role: 'team', loading: false }) }))
vi.mock('../../lib/supabase', () => ({ supabase: { from: database.from, rpc: database.rpc, functions: { invoke: database.invoke } } }))

import { DecisionRegistrationPage, DecisionsModule, DecisionsPage } from './DecisionsPage'

function renderDecisions(path = '/decisoes') {
  database.from.mockImplementation((table: string) => {
    const data = table === 'decisions' ? [{
      id: 'decision-1', person_id: 'person-1', decision_type: 'acceptance', baptized: false,
      interested_in_baptism: false, accepts_messages: true, decided_on: churchDate(),
      person: { full_name: 'Pessoa de Teste', phone_normalized: '+5511900000001' },
      welcomed_profile: { display_name: 'Equipe de Teste' },
      follow_up: [{ id: 'follow-up-1', status: 'awaiting_first_contact' }],
    }] : []
    const query = {
      select: () => query, order: () => query, gte: () => query, is: () => query, limit: () => query,
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve),
    }
    return query
  })
  return render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/" element={<h1>Dashboard</h1>}/><Route path="/decisoes" element={<DecisionsModule />}><Route index element={<DecisionsPage />} /><Route path="nova" element={<DecisionRegistrationPage />} /></Route></Routes></MemoryRouter>)
}

describe('módulo de decisões', () => {
  afterEach(() => { cleanup(); vi.resetAllMocks() })

  it('apresenta os indicadores anuais e a lista carregada do Supabase', async () => {
    renderDecisions()
    await screen.findByText('Pessoa de Teste')
    expect(screen.getByRole('heading', { name: 'Decisões de Fé e Vidas Transformadas' })).toBeTruthy()
    expect(screen.queryByText('MÓDULO PASTORAL')).toBeNull()
    expect(screen.queryByText(/supabase/i)).toBeNull()
    expect(screen.getByText('Total de Decisões no Ano')).toBeTruthy()
    expect(screen.getByText('Aceitações de Jesus')).toBeTruthy()
    expect(screen.getByText('Reconciliações')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Filtros de decisões por período e culto' })).toBeTruthy()
    expect(screen.getByText('Pendente').classList.contains('status-pending')).toBe(true)
  })

  it('registra outra decisão pelo Supabase e retorna ao dashboard', async () => {
    renderDecisions('/decisoes/nova')
    database.rpc.mockResolvedValue({ data: 'decision-2', error: null })
    database.invoke.mockResolvedValue({ data: null, error: null })
    await screen.findByRole('heading', { name: 'Registrar nova decisão' })
    fireEvent.change(screen.getByLabelText(/Nome completo/i), { target: { value: 'Pessoa de Teste' } })
    fireEvent.change(screen.getByLabelText(/WhatsApp/), { target: { value: '(11) 90000-0001' } })
    fireEvent.click(screen.getByRole('button', { name: /Reconciliação/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Registrar decisão' }))

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy()
    expect(database.rpc).toHaveBeenCalledWith('register_staff_decision', expect.objectContaining({
      p_full_name: 'Pessoa de Teste', p_phone_normalized: '+5511900000001', p_decision_type: 'reconciliation', p_decided_on: churchDate(),
    }))
    expect(database.invoke).toHaveBeenCalledWith('notify-decision-created', { body: { decisionId: 'decision-2' } })
  })

  it('oferece o WhatsApp e restringe as alterações à administração', async () => {
    renderDecisions()
    const link = await screen.findByRole('link', { name: 'Abrir conversa no WhatsApp com Pessoa de Teste' })
    expect(link.getAttribute('href')).toBe('https://wa.me/5511900000001')
    fireEvent.click(screen.getByRole('button', { name: /Pessoa de Teste/ }))
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Status do convite de Pessoa de Teste' }).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: /Registrar contato/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Excluir decisão/ })).toBeNull()
  })
})
