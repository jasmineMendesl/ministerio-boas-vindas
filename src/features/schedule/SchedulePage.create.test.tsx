import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }))
vi.mock('../../app/AuthProvider', () => ({ useAuth: () => ({ role: 'admin', session: { user: { id: 'admin-1' } } }) }))
vi.mock('../../lib/supabase', () => ({ supabase: mocks }))
import { SchedulePage } from './SchedulePage'

describe('create a schedule with volunteers', () => {
  let schedules: unknown[]
  let assignments: unknown[]
  let profiles: { id: string; display_name: string }[]
  let unavailability: { volunteer_profile_id: string; unavailable_on: string; service_label: string }[]

  beforeEach(() => {
    schedules = []
    assignments = []
    profiles = [{ id: 'person-1', display_name: 'Bruna' }, { id: 'person-2', display_name: 'Ana' }]
    unavailability = []
    mocks.from.mockImplementation((table: string) => {
      if (table === 'ministry_schedule_unavailability') {
        const filters = new Map<string, string>()
        const query = {
          select: () => query,
          gte: async (_column: string, date: string) => ({ data: unavailability.filter(entry => entry.unavailable_on >= date), error: null }),
          upsert: async (entry: typeof unavailability[number]) => { unavailability.push(entry); return { error: null } },
          delete: () => query,
          eq: (column: string, value: string) => { filters.set(column, value); return query },
          then: (resolve: (result: unknown) => unknown) => {
            unavailability = unavailability.filter(entry => entry.unavailable_on !== filters.get('unavailable_on') || entry.volunteer_profile_id !== filters.get('volunteer_profile_id') || entry.service_label !== filters.get('service_label'))
            return Promise.resolve({ error: null }).then(resolve)
          },
        }
        return query
      }
      const data = table === 'profiles' ? profiles : table === 'ministry_schedules' ? [...schedules] : table === 'ministry_schedule_assignments' ? [...assignments] : []
      const query = { select: () => query, order: () => query, eq: () => query,
        then: (resolve: (result: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve) }
      return query
    })
    mocks.rpc.mockImplementation(async (_name, input) => {
      schedules.push({ id: 'new-schedule', service_date: input.p_service_date, service_label: input.p_service_label, published_at: null, special_observation: input.p_special_observation })
      assignments.push(...input.p_assignments.map((item: object, index: number) => ({ ...item, id: `assignment-${index}`, schedule_id: 'new-schedule' })))
      return { data: 'new-schedule', error: null }
    })
  })
  afterEach(cleanup)

  async function openModal(date = '2099-12-12', observation = '') {
    render(<MemoryRouter><SchedulePage /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Nenhuma escala aberta' })
    fireEvent.change(screen.getByLabelText('Dia do culto'), { target: { value: date } })
    if (observation) {
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar observação' }))
      fireEvent.change(screen.getByLabelText(/Observação específica desta escala/), { target: { value: observation } })
    }
    fireEvent.click(screen.getByRole('button', { name: 'Criar escala' }))
    return within(await screen.findByRole('dialog', { name: 'Distribuir funções' }))
  }

  it('opens a draft modal and cancels without creating a schedule', async () => {
    const modal = await openModal()
    expect(mocks.rpc).not.toHaveBeenCalled()
    fireEvent.change(modal.getByRole('combobox', { name: 'Selecionar voluntário para Portaria' }), { target: { value: 'person-1' } })
    fireEvent.click(modal.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('bloqueia somente o culto escolhido e permite remover um horário por vez', async () => {
    render(<MemoryRouter><SchedulePage /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Nenhuma escala aberta' })
    fireEvent.click(screen.getByText('0 indisponibilidades registradas'))
    const form = within(screen.getByRole('form', { name: 'Registrar indisponibilidade' }))
    const date = form.getByLabelText('Data da indisponibilidade')
    const service = form.getByLabelText('Horário do culto')
    fireEvent.change(date, { target: { value: '2099-12-10' } })
    expect(within(service).getByText('Quinta às 19h15')).toBeTruthy()
    for (const label of ['Domingo às 10h', 'Domingo às 18h']) {
      fireEvent.change(form.getByLabelText('Voluntário'), { target: { value: 'person-1' } })
      fireEvent.change(date, { target: { value: '2099-12-13' } })
      expect(within(service).queryByText('Quinta às 19h15')).toBeNull()
      fireEvent.change(service, { target: { value: label } })
      fireEvent.click(form.getByRole('button', { name: 'Registrar indisponibilidade' }))
      await screen.findByRole('button', { name: 'Remover indisponibilidade de Bruna em 13/12/2099 · ' + label })
    }
    fireEvent.click(screen.getByRole('button', { name: /Remover indisponibilidade de Bruna.*18h/ }))
    await screen.findByText('Indisponibilidade removida.')
    expect(unavailability.map(item => item.service_label)).toEqual(['Domingo às 10h'])
    fireEvent.change(screen.getByLabelText('Dia do culto'), { target: { value: '2099-12-13' } })
    for (const label of ['Domingo às 10h', 'Domingo às 18h']) {
      fireEvent.change(screen.getByLabelText('Culto'), { target: { value: label } })
      fireEvent.click(screen.getByRole('button', { name: 'Criar escala' }))
      const portaria = within(screen.getByRole('combobox', { name: 'Selecionar voluntário para Portaria' }))
      expect(Boolean(portaria.queryByRole('option', { name: 'Bruna' }))).toBe(label === 'Domingo às 18h')
      fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    }
  })

  it('registra e remove a indisponibilidade sem afetar outras datas', async () => {
    render(<MemoryRouter><SchedulePage /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Nenhuma escala aberta' })
    const autoSchedule = within(screen.getByRole('region', { name: 'Sugestão semanal de escala' }))
    fireEvent.click(autoSchedule.getByText('0 indisponibilidades registradas'))
    const form = within(screen.getByRole('form', { name: 'Registrar indisponibilidade' }))
    fireEvent.change(form.getByLabelText('Voluntário'), { target: { value: 'person-1' } })
    fireEvent.change(form.getByLabelText('Data da indisponibilidade'), { target: { value: '2099-12-12' } })
    fireEvent.click(form.getByRole('button', { name: 'Registrar indisponibilidade' }))
    await screen.findByText('Indisponibilidade registrada.')
    expect(autoSchedule.getByText('1 indisponibilidade registrada')).toBeTruthy()
    expect(unavailability).toEqual([{ volunteer_profile_id: 'person-1', unavailable_on: '2099-12-12', service_label: 'all' }])

    function openPortaria(date: string) {
      fireEvent.change(screen.getByLabelText('Dia do culto'), { target: { value: date } })
      fireEvent.click(screen.getByRole('button', { name: 'Criar escala' }))
      return within(screen.getByRole('combobox', { name: 'Selecionar voluntário para Portaria' }))
    }
    expect(openPortaria('2099-12-12').queryByRole('option', { name: 'Bruna' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(openPortaria('2099-12-13').getByRole('option', { name: 'Bruna' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

    fireEvent.click(screen.getByRole('button', { name: 'Remover indisponibilidade de Bruna em 12/12/2099 · Dia inteiro' }))
    await screen.findByText('Indisponibilidade removida.')
    expect(unavailability).toEqual([])
    expect(openPortaria('2099-12-12').getByRole('option', { name: 'Bruna' })).toBeTruthy()
  })

  it.each([
    ['Nagélica da Silva', 'Mikaely', 'Johnnatan'],
    ['Bia', 'Mikaelly', 'Jhonatan'],
  ])('monta a sugestão com os perfis %s, %s e %s', async (nagelica, mikaely, johnnatan) => {
    const names = ['Jasmine', 'Pedro Caio', nagelica, 'Gerson', 'Jamison', 'Letícia', 'Gaby', 'Darlan', mikaely, johnnatan]
    profiles.push(...names.map((display_name, index) => ({ id: `couple-${index}`, display_name })))
    schedules.push({ id: 'upcoming', service_date: '2099-12-13', service_label: 'Domingo às 18h', published_at: null, special_observation: null })
    assignments.push({ id: 'assignment-1', schedule_id: 'upcoming', volunteer_profile_id: 'couple-0', ministry_role: 'portaria' })
    unavailability.push(...['couple-0', 'couple-4', 'couple-6'].map(volunteer_profile_id => ({ volunteer_profile_id, unavailable_on: '2099-12-13', service_label: 'all' })))

    render(<MemoryRouter><SchedulePage /></MemoryRouter>)
    await screen.findByText('Revise a escala. Indisponíveis neste culto: Jasmine.')
    expect(screen.getByText('1 voluntário escalado')).toBeTruthy()

    const suggestion = within(screen.getByRole('region', { name: 'Sugestão semanal de escala' }))
    expect(suggestion.getByText('3 indisponibilidades registradas')).toBeTruthy()
    expect(suggestion.getByRole('combobox', { name: 'Semana da sugestão' })).toBeTruthy()
    fireEvent.click(suggestion.getByRole('button', { name: 'Auto-Escalar' }))
    const result = within(suggestion.getByRole('status'))
    expect(result.getByText(/6 pessoas sugeridas/)).toBeTruthy()
    expect(result.queryByText('Jasmine')).toBeNull()
    expect(result.queryByText('Pedro Caio')).toBeNull()
    for (const name of [nagelica, 'Gerson', mikaely, johnnatan]) expect(result.getByText(name)).toBeTruthy()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('filters assignments in the same week only when selecting volunteers for a normal service', async () => {
    schedules.push(
      { id: 'same-week', service_date: '2099-12-13', service_label: 'Domingo às 18h', published_at: null, special_observation: null },
      { id: 'previous-week', service_date: '2099-12-06', service_label: 'Domingo às 18h', published_at: null, special_observation: null },
    )
    assignments.push(
      { id: 'same-week-assignment', schedule_id: 'same-week', volunteer_profile_id: 'person-1', ministry_role: 'portaria' },
      { id: 'previous-week-assignment', schedule_id: 'previous-week', volunteer_profile_id: 'person-2', ministry_role: 'portaria' },
    )
    render(<MemoryRouter><SchedulePage /></MemoryRouter>)
    await screen.findAllByText('Domingo às 18h')
    fireEvent.change(screen.getByLabelText('Dia do culto'), { target: { value: '2099-12-13' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar escala' }))
    const modal = within(await screen.findByRole('dialog', { name: 'Distribuir funções' }))
    const portaria = within(modal.getByRole('combobox', { name: 'Selecionar voluntário para Portaria' }))
    expect(portaria.queryByRole('option', { name: 'Bruna' })).toBeNull()
    expect(portaria.getByRole('option', { name: 'Ana' })).toBeTruthy()
    fireEvent.click(modal.getByRole('button', { name: 'Cancelar' }))

    fireEvent.click(screen.getByRole('tab', { name: 'Escala extra' }))
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '2099-12-13' } })
    const member = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Bruna' })
    fireEvent.click(member)
    expect(member.checked).toBe(true)
  })

  it('validates the team, saves all assignments together and returns to the normal schedule', async () => {
    const modal = await openModal()
    fireEvent.click(modal.getByRole('button', { name: 'Salvar' }))
    expect(modal.getByRole('alert').textContent).toContain('Selecione pelo menos um')
    expect(modal.getByRole('combobox', { name: 'Selecionar voluntário para Líder' }).hasAttribute('disabled')).toBe(true)
    fireEvent.change(modal.getByRole('combobox', { name: 'Selecionar voluntário para Portaria' }), { target: { value: 'person-1' } })
    fireEvent.change(modal.getByRole('combobox', { name: 'Selecionar voluntário para Líder' }), { target: { value: 'person-1' } })
    fireEvent.click(modal.getByRole('button', { name: 'Salvar' }))
    await screen.findByText(/Escala criada com os voluntários selecionados/)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.rpc).toHaveBeenCalledWith('create_ministry_schedule_with_assignments', {
      p_service_date: '2099-12-12', p_service_label: 'Domingo às 10h',
      p_special_observation: 'Vestimento: saia preta ou calça preta, blusa do ministério!',
      p_assignments: [{ volunteer_profile_id: 'person-1', ministry_role: 'portaria' }, { volunteer_profile_id: 'person-1', ministry_role: 'leader' }],
    })
    const observation = within(await screen.findByRole('complementary', { name: 'Observação da escala' }))
    expect(observation.getAllByText('Vestimento: saia preta ou calça preta, blusa do ministério!')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Editar escala' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Publicar escala' })).toBeTruthy()
  })

  it('lets the admin select and save more than four volunteers for Portaria', async () => {
    profiles.push({ id: 'person-3', display_name: 'Jasmine' }, { id: 'person-4', display_name: 'Mikaelly' }, { id: 'person-5', display_name: 'Naiara' })
    const modal = await openModal()
    const portaria = modal.getByRole<HTMLSelectElement>('combobox', { name: 'Selecionar voluntário para Portaria' })
    for (const person of profiles) {
      expect(portaria.disabled).toBe(false)
      expect(within(portaria).getByRole('option', { name: person.display_name })).toBeTruthy()
      fireEvent.change(portaria, { target: { value: person.id } })
    }
    fireEvent.click(modal.getByRole('button', { name: 'Salvar' }))
    await screen.findByText(/Escala criada com os voluntários selecionados/)
    expect(mocks.rpc).toHaveBeenCalledWith('create_ministry_schedule_with_assignments', expect.objectContaining({
      p_assignments: profiles.map(person => ({ volunteer_profile_id: person.id, ministry_role: 'portaria' })),
    }))
  })

  it('keeps the team selected when saving fails and allows retrying', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: 'network' } })
    const modal = await openModal()
    fireEvent.change(modal.getByRole('combobox', { name: 'Selecionar voluntário para Direcionamento de assentos' }), { target: { value: 'person-1' } })
    fireEvent.click(modal.getByRole('button', { name: 'Salvar' }))
    await modal.findByRole('alert')
    expect(modal.getByRole('button', { name: 'Remover Bruna de Direcionamento de assentos' })).toBeTruthy()
    fireEvent.click(modal.getByRole('button', { name: 'Salvar' }))
    await screen.findByText(/Escala criada com os voluntários selecionados/)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens the saved past schedule in its month and page in the history', async () => {
    for (const date of ['2020-02-02', '2020-01-19', '2020-01-18', '2020-01-17', '2020-01-16', '2020-01-15', '2020-01-14', '2020-01-13', '2020-01-12']) {
      schedules.push({ id: date, service_date: date, service_label: 'Domingo às 10h', published_at: null, special_observation: null })
    }
    const modal = await openModal('2020-01-05', 'Chegar 15 minutos antes.')
    fireEvent.change(modal.getByRole('combobox', { name: 'Selecionar voluntário para Portaria' }), { target: { value: 'person-1' } })
    fireEvent.click(modal.getByRole('button', { name: 'Salvar' }))

    await screen.findByText('Escala retroativa registrada no Histórico.')
    expect((await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Mês do histórico' })).value).toBe('2020-01')
    expect(screen.getByRole('button', { name: '2' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByText('05/01/2020')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Histórico mensal de escalas' })).getByText('Bruna')).toBeTruthy()
    const observation = within(screen.getByRole('complementary'))
    expect(observation.getByText('Vestimento: saia preta ou calça preta, blusa do ministério!')).toBeTruthy()
    expect(observation.getByText('Chegar 15 minutos antes.')).toBeTruthy()
  })

  it('removes complementary responsibilities when a volunteer is removed from the primary role', async () => {
    const modal = await openModal()
    fireEvent.change(modal.getByRole('combobox', { name: 'Selecionar voluntário para Portaria' }), { target: { value: 'person-1' } })
    fireEvent.change(modal.getByRole('combobox', { name: 'Selecionar voluntário para Líder' }), { target: { value: 'person-1' } })
    fireEvent.click(modal.getByRole('button', { name: 'Remover Bruna de Portaria' }))
    expect(modal.queryByRole('button', { name: 'Remover Bruna de Líder' })).toBeNull()
    expect(modal.getByRole('combobox', { name: 'Selecionar voluntário para Líder' }).hasAttribute('disabled')).toBe(true)
    fireEvent.change(modal.getByRole('combobox', { name: 'Selecionar voluntário para Direcionamento de assentos' }), { target: { value: 'person-1' } })
    fireEvent.click(modal.getByRole('button', { name: 'Salvar' }))
    await screen.findByText(/Escala criada com os voluntários selecionados/)
    expect(mocks.rpc).toHaveBeenCalledWith('create_ministry_schedule_with_assignments', expect.objectContaining({ p_assignments: [{ volunteer_profile_id: 'person-1', ministry_role: 'seat_direction' }] }))
  })
})
