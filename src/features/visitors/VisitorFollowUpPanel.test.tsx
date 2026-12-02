import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { VisitorsPage } from './VisitorsPage'
import { visitorFollowUpWhatsAppUrl } from './visitor-follow-up-config'

const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), role: 'team' }))
vi.mock('../../app/AuthProvider', () => ({ useAuth: () => ({ session: { user: { id: 'team' } }, role: db.role }) }))
vi.mock('../../lib/supabase', () => ({ supabase: db }))

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.resetAllMocks(); db.role = 'team' })

function showFollowUp(templates = new Map<number, string>(), path = '/visitantes') {
  const makeRow = (id: string, name: string, stage: number, status: string, next: string | null, phone = '+5511999991234') => ({
    person_id: id, current_step: stage, status, last_contact_at: stage > 1 ? '2026-11-22T14:00:00Z' : null,
    next_contact_at: next, contact_released: false, version: 1, person: { full_name: name, phone_normalized: phone },
    visit: { visited_on: '2026-11-22', registered_at: '2026-11-22T13:00:00Z' },
  })
  const rows = [
    makeRow('ready', 'Júlia & Ana', 1, 'active', '2020-01-01T12:00:00Z'),
    makeRow('later', 'Pessoa Futura', 4, 'active', '2099-12-12T12:00:00Z', '+5511999005555'),
    makeRow('done', 'Pessoa Concluída', 6, 'completed', null),
    makeRow('stop', 'Pessoa Interrompida', 2, 'stopped', null),
  ]
  db.from.mockImplementation((table: string) => {
    if (table === 'visitor_follow_up_messages') {
      const query = {
        select: () => query,
        eq: (_column: string, step: number) => ({
          maybeSingle: async () => ({ data: templates.has(step) ? { body: templates.get(step) } : null, error: null }),
        }),
        then: (resolve: (value: unknown) => unknown) => Promise.resolve({
          data: Array.from(templates, ([step, body]) => ({ step, body })), error: null,
        }).then(resolve),
      }
      return query
    }
    let data = table === 'visitor_follow_ups' ? [...rows] : []
    const query = {
      select: () => query, order: () => query, range: () => query, abortSignal: () => query,
      neq: (column: 'status', value: string) => { data = data.filter(row => row[column] !== value); return query },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve),
    }
    return query
  })
  db.rpc.mockImplementation(async (name: string, args: { p_person_id: string; p_version: number; p_action?: string; p_step?: number; p_body?: string; p_expected_body?: string | null }) => {
    if (name === 'save_visitor_follow_up_message' && args.p_step && args.p_body) {
      if ((templates.get(args.p_step) ?? null) !== args.p_expected_body) return { error: { code: 'P0409' } }
      templates.set(args.p_step, args.p_body)
      return { data: args.p_body, error: null }
    }
    const row = rows.find(candidate => candidate.person_id === args.p_person_id)!
    if (args.p_version !== row.version) return { error: { code: 'P0409' } }
    if (args.p_action === 'preview_contact') return { data: { ...row, ...row.person }, error: null }
    row.version++
    if (name === 'move_visitor_follow_up' && args.p_step) {
      row.current_step = args.p_step
    } else if (args.p_action === 'release') {
      row.contact_released = true
    } else if (args.p_action === 'contact') {
      row.contact_released = false
      row.current_step++
      row.last_contact_at = '2026-11-22T14:00:00Z'
      row.next_contact_at = '2099-12-12T12:00:00Z'
    } else if (args.p_action === 'undo') {
      row.current_step--
      row.last_contact_at = null
      row.next_contact_at = '2020-01-01T12:00:00Z'
    } else {
      row.status = 'stopped'
      row.next_contact_at = null
    }
    return { data: { ...row, ...row.person }, error: null }
  })
  render(<MemoryRouter initialEntries={[path]}><VisitorsPage /></MemoryRouter>)
  const followUp = screen.getByRole('tab', { name: 'Acompanhamento' })
  if (followUp.getAttribute('aria-selected') !== 'true') fireEvent.click(followUp)
  return screen.findByRole('heading', { name: 'Júlia & Ana' })
}

it('mostra as seis etapas, prazos, indicadores e filtros na terceira aba de Visitantes', async () => {
  await showFollowUp()
  expect(screen.queryByRole('button', { name: 'Editar mensagens' })).toBeNull()
  expect(screen.getByRole('tab', { name: 'Fechamento de mimos' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Visitantes cadastrados' })).toBeTruthy()
  for (let step = 1; step <= 6; step++) expect(screen.getByRole('region', { name: `Etapa ${step}` })).toBeTruthy()
  const first = within(screen.getByRole('region', { name: 'Etapa 1' }))
  expect(first.getByText('(11) 99999-1234')).toBeTruthy()
  expect(first.getByRole('button', { name: 'Abrir WhatsApp de Júlia & Ana, etapa 1' }).textContent).toBe('Enviar')
  fireEvent.click(first.getByText('Mais ações'))
  expect(first.getByText('Visita em 22/11/2026')).toBeTruthy()
  expect(first.getByText('Disponível agora')).toBeTruthy()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /WhatsApp de Pessoa Futura/ }).disabled).toBe(true)
  expect(screen.queryByText('Liberar contato no WhatsApp')).toBeNull()
  expect(screen.queryByText('Pessoa Interrompida')).toBeNull()
  expect(screen.getByText('Em acompanhamento').closest('dt')?.nextElementSibling?.textContent).toBe('2')
  expect(screen.getByText('Pendentes hoje').closest('dt')?.nextElementSibling?.textContent).toBe('1')

  const search = screen.getByRole('searchbox', { name: 'Buscar por nome ou telefone' })
  expect(screen.queryByRole('combobox', { name: 'Situação' })).toBeNull()
  fireEvent.change(search, { target: { value: 'julia' } })
  expect(screen.getByText('Júlia & Ana')).toBeTruthy()
  expect(screen.queryByText('Pessoa Futura')).toBeNull()
  fireEvent.change(search, { target: { value: '900-5555' } })
  fireEvent.change(screen.getByLabelText('Etapa'), { target: { value: '4' } })
  expect(screen.getByText('Pessoa Futura')).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Etapa 1' })).toBeNull()
  fireEvent.change(search, { target: { value: '' } })
  fireEvent.click(screen.getByText('Ver concluídos'))
  const completed = within(screen.getByRole('region', { name: 'Acompanhamentos concluídos' }))
  expect(completed.getByText('Pessoa Concluída')).toBeTruthy()
  expect(completed.queryByRole('button', { name: /Abrir WhatsApp/ })).toBeNull()
  expect(screen.getByRole('region', { name: 'Etapa 4' })).toBeTruthy()
})

it('abre o acompanhamento na etapa indicada no endereço', async () => {
  await showFollowUp(undefined, '/visitantes?tab=follow-up&stage=1')
  expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Etapa' }).value).toBe('1')
  expect(screen.getByRole('region', { name: 'Etapa 1' })).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Etapa 4' })).toBeNull()
})

it('mantém a etapa com pop-up bloqueado e registra uma única ação ao abrir o WhatsApp', async () => {
  await showFollowUp()
  const replacement = vi.fn()
  const popup = { opener: {}, closed: false, location: { replace: replacement }, close: vi.fn() }
  const open = vi.spyOn(window, 'open').mockReturnValueOnce(null).mockReturnValue(popup as unknown as Window)
  const button = screen.getByRole('button', { name: 'Abrir WhatsApp de Júlia & Ana, etapa 1' })
  fireEvent.click(button)
  expect(screen.getByRole('alert').textContent).toContain('A etapa permanece a mesma')
  expect(db.rpc).not.toHaveBeenCalled()
  fireEvent.click(button)
  fireEvent.click(button)
  await screen.findByText('Conversa aberta. Revise e envie a mensagem no WhatsApp.')
  expect(open).toHaveBeenCalledTimes(2)
  expect(db.rpc).toHaveBeenCalledExactlyOnceWith('manage_visitor_follow_up', { p_person_id: 'ready', p_version: 1, p_action: 'contact' })
  const url = new URL(replacement.mock.calls[0][0])
  expect(url.hostname + url.pathname).toBe('wa.me/5511999991234')
  expect(url.searchParams.get('text')).toMatch(/^Oi, Júlia & Ana! Tudo bem\? /)

  const second = within(screen.getByRole('region', { name: 'Etapa 2' }))
  fireEvent.click(second.getByText('Mais ações'))
  fireEvent.click(second.getByRole('button', { name: 'Desfazer avanço pelo WhatsApp' }))
  await screen.findByRole('button', { name: 'Abrir WhatsApp de Júlia & Ana, etapa 1' })
  expect(db.rpc).toHaveBeenLastCalledWith('manage_visitor_follow_up', { p_person_id: 'ready', p_version: 2, p_action: 'undo' })
})

it('inclui o nome do visitante na saudação de todas as mensagens do WhatsApp', () => {
  for (let step = 1; step <= 6; step++) {
    const url = new URL(visitorFollowUpWhatsAppUrl(step, 'Márcia', '+5511999991234'))
    expect(url.searchParams.get('text')).toMatch(/^Oi, Márcia! Tudo bem\? .+/)
  }
})

it('salva o texto por etapa e usa o modelo atualizado ao abrir o WhatsApp', async () => {
  db.role = 'admin'
  await showFollowUp(new Map([[2, 'Mensagem já salva na etapa 2.']]))
  const editMessages = screen.getByRole('button', { name: 'Editar mensagens' })
  const lastStage = screen.getByRole('region', { name: 'Etapa 6' })
  expect(lastStage.compareDocumentPosition(editMessages) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(editMessages)
  const editor = within(screen.getByRole('region', { name: 'Editor de mensagens de acompanhamento' }))
  const step = await editor.findByRole('combobox', { name: 'Mensagem da etapa' })
  const body = editor.getByRole<HTMLTextAreaElement>('textbox', { name: 'Texto da mensagem' })
  fireEvent.change(step, { target: { value: '2' } })
  expect(body.value).toBe('Mensagem já salva na etapa 2.')
  fireEvent.change(step, { target: { value: '1' } })
  expect(body.value).toContain('Ficamos muito felizes')
  fireEvent.change(body, { target: { value: 'Queremos te convidar para o próximo culto!' } })
  fireEvent.click(editor.getByRole('button', { name: 'Salvar mensagem' }))
  await editor.findByText('Mensagem salva.')
  expect(db.rpc).toHaveBeenCalledExactlyOnceWith('save_visitor_follow_up_message', {
    p_step: 1, p_body: 'Queremos te convidar para o próximo culto!', p_expected_body: null,
  })
  fireEvent.click(screen.getByRole('button', { name: 'Fechar editor' }))
  fireEvent.click(screen.getByRole('button', { name: 'Editar mensagens' }))
  expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Texto da mensagem' })).value)
    .toBe('Queremos te convidar para o próximo culto!')

  const replace = vi.fn()
  vi.spyOn(window, 'open').mockReturnValue({ closed: false, location: { replace } } as unknown as Window)
  fireEvent.click(screen.getByRole('button', { name: 'Abrir WhatsApp de Júlia & Ana, etapa 1' }))
  await screen.findByText('Conversa aberta. Revise e envie a mensagem no WhatsApp.')
  expect(new URL(replace.mock.calls[0][0]).searchParams.get('text'))
    .toBe('Oi, Júlia & Ana! Tudo bem? Queremos te convidar para o próximo culto!')
})

it('libera antecipadamente o WhatsApp para administrador e avança após confirmar o envio', async () => {
  db.role = 'admin'
  await showFollowUp()
  const replace = vi.fn()
  const open = vi.spyOn(window, 'open').mockReturnValue({ closed: false, location: { replace } } as unknown as Window)
  const fourth = within(screen.getByRole('region', { name: 'Etapa 4' }))
  const whatsapp = fourth.getByRole<HTMLButtonElement>('button', { name: /Abrir WhatsApp de Pessoa Futura/ })
  expect(whatsapp.disabled).toBe(true)
  fireEvent.click(fourth.getByText('Mais ações'))
  fireEvent.click(fourth.getByRole('button', { name: 'Liberar contato no WhatsApp' }))
  await fourth.findByText('Contato liberado')
  expect(db.rpc).toHaveBeenCalledExactlyOnceWith('manage_visitor_follow_up', { p_person_id: 'later', p_version: 1, p_action: 'release' })
  expect(open).not.toHaveBeenCalled()
  expect(whatsapp.disabled).toBe(false)
  fireEvent.click(whatsapp)
  const confirm = await fourth.findByRole('button', { name: 'Confirmar envio' })
  expect(db.rpc).toHaveBeenLastCalledWith('manage_visitor_follow_up', { p_person_id: 'later', p_version: 2, p_action: 'preview_contact' })
  expect(new URL(replace.mock.calls[0][0]).searchParams.get('text')).toContain('Oi, Pessoa Futura! Tudo bem? Queremos convidar')
  fireEvent.click(confirm)
  await screen.findByText('Envio registrado.')
  expect(db.rpc).toHaveBeenLastCalledWith('manage_visitor_follow_up', { p_person_id: 'later', p_version: 2, p_action: 'contact' })
  const fifth = within(screen.getByRole('region', { name: 'Etapa 5' }))
  expect(fifth.getByRole<HTMLButtonElement>('button', { name: /Abrir WhatsApp de Pessoa Futura/ }).disabled).toBe(true)
  expect(fifth.queryByRole('button', { name: 'Confirmar envio' })).toBeNull()
})

it('move por arraste ou pelo seletor e preserva o próximo contato', async () => {
  await showFollowUp()
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  const section = (step: number) => within(screen.getByRole('region', { name: `Etapa ${step}` }))
  const dataTransfer = { setData: vi.fn(), effectAllowed: '', dropEffect: '' }
  const card = section(4).getByRole('article')
  expect(card.getAttribute('draggable')).toBe('true')
  const nextContact = section(4).getByText(/Próximo contato em/).textContent
  fireEvent.dragStart(card, { dataTransfer })
  const destination = screen.getByRole('region', { name: 'Etapa 6' })
  fireEvent.dragOver(destination, { dataTransfer })
  fireEvent.drop(destination, { dataTransfer })
  await screen.findByText('Contato movido para a etapa 6.')
  expect(db.rpc).toHaveBeenLastCalledWith('move_visitor_follow_up', { p_person_id: 'later', p_version: 1, p_step: 6 })
  expect(section(6).getByText('Pessoa Futura')).toBeTruthy()
  expect(section(6).getByText(nextContact!)).toBeTruthy()
  expect(section(6).getByRole<HTMLButtonElement>('button', { name: 'Abrir WhatsApp de Pessoa Futura, etapa 6' }).disabled).toBe(true)

  fireEvent.click(section(6).getByText('Mais ações'))
  fireEvent.change(section(6).getByRole('combobox', { name: 'Mover Pessoa Futura para etapa' }), { target: { value: '2' } })
  await screen.findByText('Contato movido para a etapa 2.')
  expect(db.rpc).toHaveBeenLastCalledWith('move_visitor_follow_up', { p_person_id: 'later', p_version: 2, p_step: 2 })
  expect(section(2).getByText(nextContact!)).toBeTruthy()
  expect(open).not.toHaveBeenCalled()
})

it('desfaz o avanço se a aba fechar durante a validação e permite interromper os contatos', async () => {
  await showFollowUp()
  const replace = vi.fn()
  const popup = { opener: {}, closed: false, location: { replace }, close: vi.fn() }
  vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window)
  const first = within(screen.getByRole('region', { name: 'Etapa 1' }))
  fireEvent.click(first.getByRole('button', { name: /Abrir WhatsApp/ }))
  popup.closed = true
  await screen.findByText('A conversa não pôde ser aberta. A etapa foi restaurada.')
  expect(replace).not.toHaveBeenCalled()
  expect(db.rpc).toHaveBeenLastCalledWith('manage_visitor_follow_up', { p_person_id: 'ready', p_version: 2, p_action: 'undo' })
  fireEvent.click(first.getByText('Mais ações'))
  fireEvent.click(first.getByRole('button', { name: 'Interromper contatos' }))
  fireEvent.click(first.getByRole('button', { name: 'Confirmar interrupção' }))
  await screen.findByText('Acompanhamento interrompido.')
  expect(screen.queryByText('Júlia & Ana')).toBeNull()
})
