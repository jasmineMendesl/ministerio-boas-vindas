import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { UsersPage } from './UsersPage'

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn() }))
vi.mock('../../app/AuthProvider', () => ({ useAuth: () => ({ session: { user: { id: 'me' } }, role: 'admin' }) }))
vi.mock('../../lib/supabase', () => ({ supabase: { rpc: mocks.rpc, functions: { invoke: mocks.invoke } } }))

afterEach(() => { cleanup(); vi.resetAllMocks() })

it('protects the current account and only removes a confirmed user after success', async () => {
  // jsdom does not implement the native dialog API.
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true, value(this: HTMLDialogElement) { this.open = true },
  })
  mocks.rpc.mockResolvedValue({ data: [
    { id: 'me', display_name: 'Admin', active: true },
    { id: 'person', display_name: 'Bruna', email: 'bruna@example.test', active: true },
  ], error: null })
  mocks.invoke.mockResolvedValueOnce({ error: new Error() }).mockResolvedValueOnce({ data: { success: true } })
  render(<UsersPage />)
  const remove = await screen.findByRole('button', { name: 'Excluir usuário Bruna' })
  expect(screen.queryByRole('button', { name: 'Excluir usuário Admin' })).toBeNull()
  fireEvent.click(remove)
  expect(screen.getByRole('dialog').textContent).toContain('bruna@example.test')
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(mocks.invoke).not.toHaveBeenCalled()
  fireEvent.click(remove)
  fireEvent.click(screen.getByRole('button', { name: 'Excluir usuário' }))
  await screen.findByRole('alert')
  expect(screen.getByRole('rowheader', { name: 'Bruna' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Excluir usuário' }))
  await screen.findByText(/Usuário excluído/)
  expect(mocks.invoke).toHaveBeenCalledWith('delete-team-user', { body: { user_id: 'person' } })
  expect(screen.queryByText('Bruna')).toBeNull()
  expect(screen.getByText('Admin')).toBeTruthy()
})

it('creates a login with the volunteer details and submits a normalized phone', async () => {
  mocks.rpc.mockResolvedValue({ data: [], error: null })
  mocks.invoke.mockResolvedValue({ data: { id: 'new' }, error: null })
  render(<UsersPage />)
  fireEvent.click(screen.getByRole('tab', { name: 'Cadastrar usuário' }))
  const fields = {
    'Nome': 'Bruna Teste', 'E-mail': 'bruna@example.test', 'Telefone com DDD': '(11) 98765-4321',
    'Dia do aniversário': '29', 'Mês do aniversário': '02', 'Início no ministério': '1999-03-01', 'Senha inicial': '05481297',
  }
  for (const [label, value] of Object.entries(fields)) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
  const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Criar usuário' })
  fireEvent.change(screen.getByLabelText('Senha inicial'), { target: { value: 'Ab123456' } })
  fireEvent.submit(submit.form!)
  expect(screen.getByRole('alert').textContent).toContain('exatamente 8 dígitos')
  expect(mocks.invoke).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Senha inicial'), { target: { value: fields['Senha inicial'] } })
  fireEvent.click(submit)
  await screen.findByText(/Usuário cadastrado/)
  expect(mocks.invoke).toHaveBeenCalledWith('create-team-user', {
    body: {
      display_name: fields.Nome, email: fields['E-mail'], phone: '11987654321', birth_date: '2000-02-29',
      service_start_date: fields['Início no ministério'], password: fields['Senha inicial'],
    },
  })
})

it('requires two matching eight-digit passwords to reset the selected account', async () => {
  mocks.rpc.mockResolvedValue({ data: [
    { id: 'one', display_name: 'Cecília', email: 'cecilia@example.test', active: true },
    { id: 'two', display_name: 'Ana', email: 'ana@example.test', active: true },
  ], error: null })
  mocks.invoke.mockResolvedValue({ data: { success: true }, error: null })
  render(<UsersPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Redefinir senha de Cecília' }))
  expect(screen.getByRole('heading', { name: 'Redefinir senha de Cecília' })).toBeTruthy()
  const password = screen.getByLabelText('Nova senha')
  const confirmation = screen.getByLabelText('Confirme a nova senha')
  const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Salvar nova senha' })

  for (const invalid of ['1234567', '123456789', '1234 678', 'a2345678', 'A2345678', '1234-678']) {
    fireEvent.change(password, { target: { value: invalid } })
    fireEvent.change(confirmation, { target: { value: invalid } })
    fireEvent.submit(submit.form!)
    expect(screen.getByRole('alert').textContent).toContain('exatamente 8 dígitos')
  }
  fireEvent.change(password, { target: { value: '05481297' } })
  fireEvent.change(confirmation, { target: { value: '05481298' } })
  fireEvent.click(submit)
  expect(screen.getByRole('alert').textContent).toContain('diferentes')
  expect(mocks.invoke).not.toHaveBeenCalled()

  fireEvent.change(confirmation, { target: { value: '05481297' } })
  fireEvent.click(submit)
  await screen.findByText('Senha de Cecília redefinida.')
  expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith('reset-team-password', {
    body: { user_id: 'one', password: '05481297' },
  })
  expect(screen.queryByLabelText('Nova senha')).toBeNull()
})

it('shows active birthdays in day order and allows completing older profiles', async () => {
  mocks.rpc.mockResolvedValue({ data: [
    { id: 'one', display_name: 'Bruna', email: 'bruna@example.test', birth_date: '1992-02-29', active: true },
    { id: 'two', display_name: 'Lia', birth_date: '1998-02-02', active: true },
    { id: 'three', display_name: 'Paulo', birth_date: '1980-02-03', active: false },
    { id: 'four', display_name: 'Ana', email: 'ana@example.test', active: true },
  ], error: null })
  render(<UsersPage />)
  fireEvent.click(screen.getByRole('tab', { name: 'Aniversariantes' }))
  fireEvent.change(await screen.findByLabelText('Mês'), { target: { value: '02' } })
  expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual(['02/02Lia', '29/02Bruna'])
  fireEvent.click(screen.getByRole('tab', { name: 'Equipe' }))
  expect(screen.getByText('29/02')).toBeTruthy()
  expect(screen.queryByText('29/02/1992')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Editar Bruna' }))
  expect((screen.getByLabelText('Dia do aniversário') as HTMLSelectElement).value).toBe('29')
  expect((screen.getByLabelText('Mês do aniversário') as HTMLSelectElement).value).toBe('02')
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  fireEvent.click(screen.getByRole('button', { name: 'Editar Ana' }))
  fireEvent.change(screen.getByLabelText('Dia do aniversário'), { target: { value: '30' } })
  fireEvent.change(screen.getByLabelText('Mês do aniversário'), { target: { value: '02' } })
  fireEvent.click(screen.getByRole('button', { name: 'Salvar cadastro' }))
  expect(screen.getByRole('alert').textContent).toBe('Informe um dia e um mês válidos para o aniversário.')
  fireEvent.change(screen.getByLabelText('Dia do aniversário'), { target: { value: '12' } })
  fireEvent.click(screen.getByRole('button', { name: 'Salvar cadastro' }))
  await screen.findByText('Cadastro atualizado.')
  expect(mocks.rpc).toHaveBeenCalledWith('admin_update_team_member_details', {
    p_id: 'four', p_display_name: 'Ana', p_phone: null, p_birth_date: '2000-02-12', p_service_start_date: null,
  })
})
