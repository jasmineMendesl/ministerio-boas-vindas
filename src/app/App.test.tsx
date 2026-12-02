import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const authMocks = vi.hoisted(() => ({
  session: null as null | { user: { email: string; id?: string } },
  role: 'admin' as 'admin' | 'team',
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
}))

vi.mock('./AuthProvider', () => ({
  useAuth: () => ({ session: authMocks.session, role: authMocks.role, loading: false }),
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: authMocks.from,
    rpc: authMocks.rpc,
    auth: { signInWithPassword: authMocks.signInWithPassword, signOut: authMocks.signOut },
  },
}))

import { App } from './App'

describe('rotas e autenticação da equipe', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  beforeEach(() => {
    authMocks.session = null
    authMocks.role = 'admin'
    authMocks.signInWithPassword.mockResolvedValue({ error: null })
  })

  it('redireciona rotas internas para login quando não há sessão', () => {
    render(<MemoryRouter initialEntries={['/visitantes']}><App /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Bem-vindo de volta' })).toBeTruthy()
  })

  it('permite navegar entre as áreas quando há sessão', async () => {
    authMocks.session = { user: { email: 'equipe@example.org' } }
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/visitantes']}><App /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Visitantes' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Formulário de visitantes' })).toBeNull()
    const sidebar = screen.getByRole('complementary')
    const menu = within(sidebar).getByRole('navigation', { name: 'Menu principal' })
    await user.click(within(menu).getByRole('link', { name: 'Dashboard' }))
    expect(screen.getByRole('heading', { name: 'Bom dia, equipe' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Formulário de visitantes' })).toBeNull()
    expect(within(menu).queryByRole('link', { name: 'Aceitações / Reconciliações' })).toBeNull()
    await user.click(within(menu).getByRole('link', { name: 'Projeto Pertencer' }))
    expect(screen.getByRole('heading', { name: 'Projeto Pertencer' })).toBeTruthy()
    expect(sidebar.classList.contains('sidebar')).toBe(true)
    expect(within(sidebar).queryByRole('link', { name: 'Acolher Visitante' })).toBeNull()
    expect(within(menu).getAllByRole('link')).toHaveLength(6)
    expect(within(menu).getByRole('link', { name: 'Projeto Pertencer' }).getAttribute('aria-current')).toBe('page')
  })

  it('abre o cadastro manual de visitantes pelo Dashboard para a equipe', async () => {
    authMocks.session = { user: { email: 'equipe@example.org' } }
    authMocks.role = 'team'
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>)

    await user.click(screen.getByRole('button', { name: 'Cadastrar Visitante' }))
    const form = await screen.findByRole('dialog', { name: 'Cadastrar visitante' })
    expect(within(form).getByRole('button', { name: 'Concluir' })).toBeTruthy()

    await user.click(within(form).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog', { name: 'Cadastrar visitante' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Visitantes' })).toBeTruthy()
  })

  function mockDashboardTables(tables: Record<string, Record<string, unknown>[]>) {
    authMocks.from.mockImplementation((table: string) => {
      let rows = [...(tables[table] ?? [])]
      const field = (row: Record<string, unknown>, column: string) => column.split('.')
        .reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], row)
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => { rows = rows.filter(row => field(row, column) === value); return query },
        is: (column: string, value: unknown) => query.eq(column, value),
        in: (column: string, values: unknown[]) => { rows = rows.filter(row => values.includes(field(row, column))); return query },
        contains: (column: string, values: unknown[]) => {
          rows = rows.filter(row => values.every(value => (field(row, column) as unknown[] | undefined)?.includes(value)))
          return query
        },
        gte: (column: string, value: string) => { rows = rows.filter(row => String(field(row, column)) >= value); return query },
        lt: (column: string, value: string) => { rows = rows.filter(row => String(field(row, column)) < value); return query },
        order: (column: string) => { rows.sort((a, b) => String(field(a, column)).localeCompare(String(field(b, column)))); return query },
        limit: (limit: number) => { rows = rows.slice(0, limit); return query },
        range: (start: number, end: number) => { rows = rows.slice(start, end + 1); return query },
        then: (resolve: (result: unknown) => unknown) => Promise.resolve({ data: rows, count: rows.length, error: null }).then(resolve),
      }
      return query
    })
  }

  it('lista os três tipos de escala em ordem e confirma a leitura de cada escala no próprio card', async () => {
    authMocks.session = { user: { id: 'team-1', email: 'equipe@example.org' } }
    authMocks.role = 'team'
    const earlierCafe = { id: 'other-cafe', event_date: '2099-12-11', event_time: '08:00:00', title: 'Café sem minha escala', closed_at: null }
    const assignedCafe = { id: 'assigned-cafe', event_date: '2099-12-13', event_time: '09:00:00', title: 'Café com minha escala', closed_at: null }
    const published = '2099-12-10T12:00:00Z'
    const firstService = { id: 'first-service', service_date: '2099-12-10', service_label: 'Quinta às 19h15', published_at: published }
    const lastService = { id: 'last-service', service_date: '2099-12-13', service_label: 'Domingo às 18h', published_at: published }
    mockDashboardTables({
      pertencer_events: [earlierCafe, assignedCafe],
      pertencer_agenda_items: [
        { event_id: earlierCafe.id, event: earlierCafe, sequence: 7, title: 'Mídia', volunteer_profile_id: 'team-2' },
        { event_id: assignedCafe.id, event: assignedCafe, sequence: 7, title: 'Mídia', volunteer_profile_id: 'team-1' },
        { event_id: assignedCafe.id, event: assignedCafe, sequence: 6, title: 'Recepção', volunteer_profile_id: 'team-1' },
      ],
      profiles: [{ id: 'team-1', display_name: 'Ana', active: true }, { id: 'team-2', display_name: 'Bruna', active: true }],
      ministry_schedule_assignments: [
        { schedule: firstService, volunteer_profile_id: 'team-1', ministry_role: 'portaria' },
        { schedule: firstService, volunteer_profile_id: 'team-1', ministry_role: 'media' },
        { schedule: lastService, volunteer_profile_id: 'team-1', ministry_role: 'portaria' },
        { schedule: { ...firstService, id: 'draft', published_at: null }, volunteer_profile_id: 'team-1' },
      ],
      ministry_extra_schedules: [
        { id: 'my-extra', event_date: '2099-12-13', event_time: '08:30:00', member_ids: ['team-1'] },
        { id: 'other-extra', event_date: '2099-12-10', event_time: '17:00:00', member_ids: ['team-2'] },
      ],
      ministry_schedule_read_confirmations: [
        { schedule_id: firstService.id, volunteer_profile_id: 'team-1', confirmed_at: published },
        { extra_schedule_id: 'my-extra', volunteer_profile_id: 'team-2', confirmed_at: published },
      ],
    })
    authMocks.rpc.mockReset().mockResolvedValue({ data: published, error: null })

    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>)
    const scheduleList = within(await screen.findByRole('region', { name: 'Minhas próximas escalas' }))
    const cards = scheduleList.getAllByRole('article')
    expect(cards.map(card => within(card).getByRole('link').getAttribute('href'))).toEqual([
      '/escala?schedule=first-service',
      '/escala?tab=extra&schedule=my-extra',
      '/pertencer?tab=agenda&event=assigned-cafe',
      '/escala?schedule=last-service',
    ])
    expect(cards[0].textContent).toContain('19h15')
    expect(cards[1].textContent).toContain('08h30')
    expect(cards[2].textContent).toContain('09h')
    expect(scheduleList.queryByText('Portaria')).toBeNull()
    expect(await within(cards[0]).findByText('Leitura confirmada')).toBeTruthy()

    for (const [card, args] of [
      [cards[1], { p_extra_schedule_id: 'my-extra' }],
      [cards[2], { p_schedule_id: null, p_extra_schedule_id: null, p_pertencer_event_id: 'assigned-cafe' }],
      [cards[3], { p_schedule_id: 'last-service' }],
    ] as const) {
      const confirm = within(card).getByRole<HTMLButtonElement>('button', { name: 'Confirmar leitura' })
      await waitFor(() => expect(confirm.disabled).toBe(false))
      await user.click(confirm)
      expect(authMocks.rpc).toHaveBeenLastCalledWith('confirm_ministry_schedule_reading', args)
      expect(await within(card).findByText('Leitura confirmada')).toBeTruthy()
      expect(screen.getByRole('heading', { name: 'Bom dia, equipe' })).toBeTruthy()
    }
    expect(authMocks.rpc).toHaveBeenCalledTimes(3)

    await user.click(within(cards[2]).getByRole('link'))
    expect(screen.getByRole('tab', { name: 'Roteiro do encontro' }).getAttribute('aria-selected')).toBe('true')
    expect((await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Voluntário responsável por Mídia' })).value).toBe('team-1')
    expect(screen.getByText('Café com minha escala · 13 de dezembro de 2099 · 09:00')).toBeTruthy()
  })

  it('mostra apenas a mensagem da semana quando o voluntário não tem próximas escalas', async () => {
    authMocks.session = { user: { id: 'team-1', email: 'equipe@example.org' } }
    mockDashboardTables({})
    render(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>)
    const list = within(await screen.findByRole('region', { name: 'Minhas próximas escalas' }))
    expect(list.getByText('Você não está escalado esta semana.')).toBeTruthy()
    expect(list.queryByRole('article')).toBeNull()
  })

  it('abre o formulário de decisão pelo Dashboard e retorna ao cancelar', async () => {
    authMocks.session = { user: { email: 'equipe@example.org' } }
    authMocks.role = 'team'
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>)

    await user.click(screen.getByRole('button', { name: 'Registrar nova decisão' }))
    expect(screen.getByRole('heading', { name: 'Registrar nova decisão' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByRole('heading', { name: 'Bom dia, equipe' })).toBeTruthy()
  })

  it('abre e fecha o menu lateral mobile e respeita as permissões da equipe', async () => {
    authMocks.session = { user: { email: 'equipe@example.org' } }
    authMocks.role = 'team'
    const desktop = Object.assign(new EventTarget(), { matches: false })
    vi.stubGlobal('matchMedia', vi.fn(() => desktop))
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/visitantes']}><App /></MemoryRouter>)
    const open = screen.getByRole('button', { name: 'Abrir menu' })
    const drawer = document.getElementById(open.getAttribute('aria-controls')!) as HTMLDialogElement
    // jsdom does not implement the native dialog methods.
    drawer.showModal = () => { drawer.open = true }
    drawer.close = () => { drawer.open = false; fireEvent(drawer, new Event('close')) }

    expect(screen.queryByRole('navigation', { name: 'Menu inferior' })).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(open)
    const dialog = screen.getByRole('dialog', { name: 'Menu principal' })
    expect(open.getAttribute('aria-expanded')).toBe('true')
    expect(within(dialog).queryByRole('link', { name: 'Usuários' })).toBeNull()
    expect(within(dialog).queryByRole('link', { name: 'Relatórios' })).toBeNull()
    expect(within(dialog).queryByRole('link', { name: 'Decisões' })).toBeNull()
    expect(within(dialog).getByRole('link', { name: 'Visitantes' }).getAttribute('aria-current')).toBe('page')
    await user.click(within(dialog).getByRole('button', { name: 'Fechar menu' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(open.getAttribute('aria-expanded')).toBe('false')

    await user.click(open)
    fireEvent.click(dialog)
    expect(screen.queryByRole('dialog')).toBeNull()

    await user.click(open)
    desktop.matches = true
    act(() => { desktop.dispatchEvent(new Event('change')) })
    expect(screen.queryByRole('dialog')).toBeNull()
    desktop.matches = false

    await user.click(open)
    await user.click(within(dialog).getByRole('link', { name: 'Dashboard' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Bom dia, equipe' })).toBeTruthy()
  })

  it('envia credenciais ao Supabase e mostra uma mensagem genérica em caso de falha', async () => {
    authMocks.signInWithPassword.mockResolvedValueOnce({ error: { message: 'invalid credentials' } })
    render(<MemoryRouter initialEntries={['/login']}><App /></MemoryRouter>)
    fireEvent.change(screen.getAllByLabelText('E-mail')[0], { target: { value: 'equipe@example.org' } })
    fireEvent.change(screen.getAllByLabelText('Senha')[0], { target: { value: 'not-a-real-password' } })
    await userEvent.click(screen.getAllByRole('button', { name: 'Entrar na equipe' })[0])
    await waitFor(() => expect(authMocks.signInWithPassword).toHaveBeenCalledWith({ email: 'equipe@example.org', password: 'not-a-real-password' }))
    expect(screen.getByRole('alert').textContent).toContain('Confira seu e-mail e sua senha')
  })

  it('encaminha o endereço antigo do formulário público para o login quando não há sessão', async () => {
    render(<MemoryRouter initialEntries={['/visitante']}><App /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Bem-vindo de volta' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Concluir' })).toBeNull()
  })
})
