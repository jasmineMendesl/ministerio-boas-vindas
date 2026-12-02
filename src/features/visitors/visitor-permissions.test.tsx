import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { churchDate } from '../../lib/church-date'

const auth = vi.hoisted(() => ({ role: 'team' as 'team' | 'admin' }))
const database = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }))
vi.mock('../../app/AuthProvider', () => ({ useAuth: () => ({ session: { user: { id: 'user-1' } }, role: auth.role }) }))
vi.mock('../../lib/supabase', () => ({ supabase: database }))

import { VisitorsPage } from './VisitorsPage'

describe('visitor permissions', () => {
  afterEach(cleanup)

  it.each(['team', 'admin'] as const)('limits visitor actions for %s', async role => {
    auth.role = role
    let visible = true
    const now = new Date()
    database.rpc.mockImplementation(async () => { visible = false; return { error: null } })
    database.from.mockImplementation((table: string) => {
      const data = table === 'visitors' && visible ? [{
        id: 'visit-1', person_id: 'person-1', source: 'staff', registered_at: now.toISOString(),
        visited_on: now.toISOString().slice(0, 10), contact_consent: false, prayer: null,
        person: { id: 'person-1', full_name: 'Visitante Teste', phone_normalized: '+5511999990001' },
      }] : []
      const query = {
        select: () => query, order: () => query, in: () => query,
        then: (resolve: (result: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve),
      }
      return query
    })
    render(<MemoryRouter><VisitorsPage /></MemoryRouter>)
    await screen.findByText('Visitante Teste')
    expect(screen.queryByRole('link', { name: 'Abrir WhatsApp de Visitante Teste' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Cadastrar Visitante' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalhes de Visitante Teste' }))
    expect(screen.getByRole('dialog', { name: 'Visitante Teste' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar detalhes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar informação para Visitante Teste' }))
    expect(screen.getByRole('textbox', { name: 'Informação para a equipe' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

    if (role === 'team') {
      expect(screen.queryByRole('button', { name: 'Editar visitante Visitante Teste' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Excluir visitante Visitante Teste' })).toBeNull()
      expect(database.rpc).not.toHaveBeenCalled()
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'Editar visitante Visitante Teste' }))
      expect(screen.getByRole('textbox', { name: /Nome completo/ }).getAttribute('value')).toBe('Visitante Teste')
      fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
      fireEvent.click(screen.getByRole('button', { name: 'Excluir visitante Visitante Teste' }))
      expect(database.rpc).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Excluir cadastro' }))
      await screen.findByText('Cadastro de visitante excluído.')
      expect(database.rpc).toHaveBeenCalledWith('delete_staff_visitor', { p_person_id: 'person-1' })
    }
  })

  it('mostra os dados no card, abre o WhatsApp com consentimento e pagina os cadastrados', async () => {
    auth.role = 'team'
    const date = churchDate()
    const visits = Array.from({ length: 11 }, (_, index) => ({
      id: `visit-${index + 1}`, person_id: `person-${index + 1}`, source: 'staff', registered_at: `${date}T12:00:00Z`,
      visited_on: date, contact_consent: index === 10, prayer: null,
      person: { id: `person-${index + 1}`, full_name: `Pessoa ${index + 1}`, phone_normalized: '+5511999990001' },
    })).reverse()
    database.from.mockImplementation((table: string) => {
      const query = {
        select: () => query, order: () => query, in: () => query,
        then: (resolve: (result: unknown) => unknown) => Promise.resolve({ data: table === 'visitors' ? visits : [], error: null }).then(resolve),
      }
      return query
    })
    render(<MemoryRouter><VisitorsPage/></MemoryRouter>)
    await screen.findByText('Pessoa 1')
    expect(screen.getByText('11 este mês')).toBeTruthy()
    expect(screen.getByText('Página 1 de 2')).toBeTruthy()
    expect(screen.queryByText('Pessoa 11')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
    expect(screen.getByText('Página 2 de 2')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Abrir WhatsApp de Pessoa 11' }).getAttribute('href')).toBe('https://wa.me/5511999990001')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar nome ou WhatsApp' }), { target: { value: 'Pessoa 1' } })
    expect(screen.getByText('Página 1 de 1')).toBeTruthy()
    expect(screen.getByText('Pessoa 1')).toBeTruthy()
  })
})
