import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'

const database = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }))
vi.mock('../../app/AuthProvider', () => ({ useAuth: () => ({ session: { user: { id: 'team-1' } }, role: 'team' }) }))
vi.mock('../../lib/supabase', () => ({ supabase: database }))

import { VisitorsPage } from './VisitorsPage'
import { DashboardPage } from '../dashboard/DashboardPage'

describe('visitor registration count', () => {
  afterEach(cleanup)

  it('moves the totals and fill rate to the dashboard and includes new manual registrations', async () => {
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const visit = (id: string, source: 'qr' | 'staff', name: string) => ({
      id, person_id: id, source, registered_at: now.toISOString(), visited_on: today,
      contact_consent: false, prayer: null,
      person: { id, full_name: name, phone_normalized: '+5511999991000' },
    })
    const visitors = [visit('qr-1', 'qr', 'Pessoa QR'), visit('staff-1', 'staff', 'Pessoa da equipe')]
    database.from.mockImplementation((table: string) => {
      const data = table === 'visitors' ? [...visitors] : table === 'visitor_service_gift_reports' ? [{
        id: 'report-1', service_date: today, service_label: 'Domingo às 18h', gifts_delivered: 3,
        responsible_user_id: 'team-1', responsible_profile: { display_name: 'Equipe' },
      }, {
        id: 'report-2', service_date: `${now.getFullYear() - 1}-11-22`, service_label: 'Domingo às 18h', gifts_delivered: 1,
        responsible_user_id: 'team-1', responsible_profile: { display_name: 'Equipe' },
      }] : []
      const query = {
        select: () => query, order: () => query, in: () => query, range: () => query,
        eq: () => query, gte: () => query, lt: () => query, is: () => query, limit: () => query,
        then: (resolve: (result: unknown) => unknown) => Promise.resolve({ data, count: data.length, error: null }).then(resolve),
      }
      return query
    })
    database.rpc.mockImplementation(async () => {
      visitors.push(visit('staff-2', 'staff', 'Novo visitante'))
      return { error: null }
    })

    render(<MemoryRouter initialEntries={['/visitantes']}>
      <Link to="/">Dashboard</Link>
      <Routes><Route path="/visitantes" element={<VisitorsPage />} /><Route path="/" element={<DashboardPage />} /></Routes>
    </MemoryRouter>)
    await screen.findByText('Pessoa da equipe')
    expect(screen.getByText('Pessoa QR')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Indicadores de visitantes' })).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: 'Fechamento de mimos' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar Visitante' }))
    fireEvent.change(screen.getByLabelText(/Nome completo/), { target: { value: 'Novo visitante' } })
    fireEvent.change(screen.getByLabelText(/Telefone com DDD/), { target: { value: '(11) 99999-1000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Concluir' }))

    await screen.findByText('Novo visitante')
    expect(database.rpc).toHaveBeenCalledWith('register_staff_visitor_details', expect.objectContaining({
      p_full_name: 'Novo visitante', p_phone_normalized: '+5511999991000',
    }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('link', { name: 'Dashboard' }))
    const metrics = within(await screen.findByRole('region', { name: 'Indicadores de visitantes' }))
    const card = (label: string) => within(metrics.getByText(label).closest('article')!)
    expect(await card('Mimos reportados').findByText('4')).toBeTruthy()
    expect(card('Cadastros de visitantes').getByText('3')).toBeTruthy()
    expect(card('Taxa de Preenchimento').getByText('75%')).toBeTruthy()
    const monthly = screen.getByText('Visitantes neste mês').closest('article')!
    expect(await within(monthly).findByText('3')).toBeTruthy()
  })
})
