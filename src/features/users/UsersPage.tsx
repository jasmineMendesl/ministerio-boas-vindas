import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Cake, KeyRound, Pencil, Trash2, UserPlus } from 'lucide-react'
import { useAuth } from '../../app/AuthProvider'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { MonthNavigator } from '../../components/MonthNavigator'
import { PageHeader } from '../../components/PageHeader'
import { PageTabs } from '../../components/PageTabs'
import { monthsOfYear } from '../../lib/calendar-month'
import { churchDate } from '../../lib/church-date'
import { supabase } from '../../lib/supabase'

type Member = {
  id: string
  display_name: string
  email: string | null
  phone: string | null
  birth_date: string | null
  service_start_date: string | null
  active: boolean
}
type Tab = 'members' | 'create' | 'birthdays'
const tabs = [
  { id: 'members', label: 'Equipe' },
  { id: 'create', label: 'Cadastrar usuário' },
  { id: 'birthdays', label: 'Aniversariantes' },
]
const emptyForm = { display_name: '', email: '', phone: '', birthdayDay: '', birthdayMonth: '', service_start_date: '', password: '' }
// Use a leap year for birthdays stored in the existing date column.
const birthdayReferenceYear = 2000
const days = Array.from({ length: 31 }, (_, index) => String(index + 1).padStart(2, '0'))
const months = Array.from({ length: 12 }, (_, month) => new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2020, month, 1))))
const panelClass = 'rounded-2xl border border-[#E5DDCF] bg-white p-4 shadow-[0_3px_12px_rgba(0,0,0,.035)] sm:p-6'
const inputClass = 'form-input mt-1.5 h-11 w-full'
const buttonClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#8A6729] px-4 text-sm font-semibold text-white hover:bg-[#6B4F1D] disabled:opacity-60'
const passwordPattern = '[0-9]{8}'
const passwordHint = 'Use exatamente 8 dígitos de 0 a 9.'
const passwordInputProps = { type: 'password', inputMode: 'numeric', autoComplete: 'new-password', pattern: passwordPattern, title: passwordHint, required: true } as const

function isTeamPassword(password: string) {
  return password.length === 8 && /^[0-9]+$/.test(password)
}

function formatDate(value: string | null) {
  return value ? value.split('-').reverse().join('/') : '—'
}

function formatBirthday(value: string | null) {
  return formatDate(value?.slice(5) || null)
}

async function functionError(error: unknown, fallback: string) {
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null)
    if (typeof body?.error === 'string') return body.error
  }
  return fallback
}

export function UsersPage() {
  const { session, role } = useAuth()
  const [deleting, setDeleting] = useState<Member | null>(null)
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const [deleteError, setDeleteError] = useState('')
  const canDelete = (member: Member) => role === 'admin' && session?.user.id && member.id !== session.user.id

  useEffect(() => {
    if (deleting) deleteDialog.current?.showModal()
  }, [deleting])
  const [tab, setTab] = useState<Tab>('members')
  const [members, setMembers] = useState<Member[]>([])
  const [editing, setEditing] = useState<Member | null>(null)
  const [reset, setReset] = useState<{ member: Member; password: string; confirmation: string } | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [month, setMonth] = useState(() => churchDate().slice(5, 7))
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const today = churchDate()

  const load = useCallback(async () => {
    if (!supabase) { setLoadError('Serviço indisponível. Avise a administração.'); setLoading(false); return }
    setLoading(true)
    const { data, error: queryError } = await supabase.rpc('admin_list_team_members')
    if (queryError) setLoadError('Não foi possível carregar os usuários.')
    else { setMembers(data ?? []); setLoadError('') }
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  function changeTab(next: Tab) {
    if (saving || next === tab) return
    setError(''); setNotice(''); setEditing(null); setReset(null); setForm(emptyForm); setTab(next)
  }

  async function deleteMember() {
    if (!supabase || !deleting || !canDelete(deleting) || saving) return
    setSaving(true)
    setDeleteError('')
    try {
      const { data, error } = await supabase.functions.invoke('delete-team-user', { body: { user_id: deleting.id } })
      if (error || !data?.success) {
        setDeleteError(await functionError(error, 'Não foi possível excluir o usuário. Tente novamente.'))
        return
      }
      setMembers(current => current.filter(member => member.id !== deleting.id))
      setNotice(`Usuário excluído. ${deleting.display_name} perdeu o acesso ao sistema.`)
      setDeleting(null)
    } catch {
      setDeleteError('Não foi possível confirmar a exclusão. Confira a conexão e atualize a lista.')
    } finally {
      setSaving(false)
    }
  }

  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !reset || saving) return
    setError(''); setNotice('')
    if (!isTeamPassword(reset.password)) { setError(passwordHint); return }
    if (reset.password !== reset.confirmation) { setError('As senhas digitadas são diferentes.'); return }

    const fallback = 'Não foi possível redefinir a senha. Confira a conexão e tente novamente.'
    setSaving(true)
    try {
      const { error: resetError } = await supabase.functions.invoke('reset-team-password', {
        body: { user_id: reset.member.id, password: reset.password },
      })
      if (resetError) { setError(await functionError(resetError, fallback)); return }
      setNotice(`Senha de ${reset.member.display_name} redefinida.`)
      setReset(null)
    } catch {
      setError(fallback)
    } finally {
      setSaving(false)
    }
  }

  function edit(member: Member) {
    setEditing(member)
    setForm({
      display_name: member.display_name,
      email: member.email ?? '',
      phone: member.phone ?? '',
      birthdayDay: member.birth_date?.slice(8, 10) ?? '',
      birthdayMonth: member.birth_date?.slice(5, 7) ?? '',
      service_start_date: member.service_start_date ?? '',
      password: '',
    })
    setError(''); setNotice(''); setTab('create')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || saving) return
    setError(''); setNotice('')
    const name = form.display_name.trim()
    const phone = form.phone.replace(/[\s().-]/g, '')
    if (!name) { setError('Informe o nome.'); return }
    if (phone && !/^\+?[0-9]{8,15}$/.test(phone)) { setError('Informe um telefone válido com DDD.'); return }
    if (!editing && !isTeamPassword(form.password)) { setError(passwordHint); return }
    const birthday = `${form.birthdayMonth}-${form.birthdayDay}`
    const hasBirthday = Boolean(form.birthdayMonth || form.birthdayDay)
    const lastDayOfMonth = new Date(Date.UTC(birthdayReferenceYear, Number(form.birthdayMonth), 0)).getUTCDate()
    if ((!editing || hasBirthday) && (!form.birthdayMonth || !form.birthdayDay || Number(form.birthdayDay) > lastDayOfMonth)) {
      setError('Informe um dia e um mês válidos para o aniversário.')
      return
    }
    if (form.service_start_date > today) {
      setError('Confira a data de início no ministério.')
      return
    }
    const existingBirthDate = editing?.birth_date
    const birthDate = existingBirthDate?.slice(5) === birthday
      ? existingBirthDate
      : hasBirthday ? `${birthdayReferenceYear}-${birthday}` : null
    setSaving(true)
    try {
      if (editing) {
        const { error: updateError } = await supabase.rpc('admin_update_team_member_details', {
          p_id: editing.id,
          p_display_name: name,
          p_phone: phone || null,
          p_birth_date: birthDate,
          p_service_start_date: form.service_start_date || null,
        })
        if (updateError) { setError('Não foi possível atualizar o cadastro. Confira os dados e tente novamente.'); return }
      } else {
        const { error: createError } = await supabase.functions.invoke('create-team-user', {
          body: {
            display_name: name,
            email: form.email.trim(),
            phone,
            birth_date: birthDate,
            service_start_date: form.service_start_date,
            password: form.password,
          },
        })
        if (createError) {
          setError(await functionError(createError, 'Não foi possível cadastrar o usuário. Confira a conexão e tente novamente.'))
          return
        }
      }
      setNotice(editing ? 'Cadastro atualizado.' : 'Usuário cadastrado. O acesso usa o e-mail e a senha inicial.')
      setEditing(null); setForm(emptyForm); setTab('members')
      await load()
    } catch {
      setError('Não foi possível concluir a solicitação. Confira a conexão e tente novamente.')
    } finally {
      setSaving(false)
    }
  }

  const birthdays = members
    .filter(member => member.active && member.birth_date?.slice(5, 7) === month)
    .sort((a, b) => a.birth_date!.slice(8).localeCompare(b.birth_date!.slice(8)) || a.display_name.localeCompare(b.display_name, 'pt-BR'))

  return <div className="animate-in space-y-5">
    <PageHeader title="Usuários"/>
    <PageTabs ariaLabel="Seções de usuários" activeId={tab} onChange={changeTab} tabs={tabs}/>
    {notice && <p role="status" className="status-positive rounded-lg border px-3 py-2 text-sm">{notice}</p>}
    {error && <p role="alert" className="status-negative rounded-lg border px-3 py-2 text-sm">{error}</p>}
    {loadError && tab !== 'create' && <p role="alert" className="status-negative rounded-lg border px-3 py-2 text-sm">{loadError} <button type="button" className="font-semibold underline" onClick={() => void load()}>Tentar novamente</button></p>}
    {loading && tab !== 'create' && <p role="status" className="text-sm text-muted">Carregando usuários…</p>}

    {tab === 'create' && <form className={`${panelClass} space-y-4`} onSubmit={save}>
      <h2 className="text-lg font-semibold">{editing ? 'Editar cadastro' : 'Novo usuário'}</h2>
      <fieldset disabled={saving} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <label className="min-w-0 text-sm font-medium">Nome<input className={inputClass} autoComplete="off" required maxLength={120} value={form.display_name} onChange={event => setForm({ ...form, display_name: event.target.value })}/></label>
        <label className="min-w-0 text-sm font-medium">E-mail<input className={inputClass} type="email" autoComplete="off" required={!editing} readOnly={Boolean(editing)} maxLength={254} value={form.email} onChange={event => setForm({ ...form, email: event.target.value })}/></label>
        <label className="min-w-0 text-sm font-medium">Telefone com DDD<input className={inputClass} type="tel" autoComplete="off" required={!editing} maxLength={24} value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })}/></label>
        <fieldset className="grid min-w-0 grid-cols-[1fr_2fr] gap-2 text-sm font-medium">
          <legend>Aniversário</legend>
          <select aria-label="Dia do aniversário" className={inputClass} required={!editing} value={form.birthdayDay} onChange={event => setForm({ ...form, birthdayDay: event.target.value })}>
            <option value="">Dia</option>
            {days.map(day => <option key={day} value={day}>{day}</option>)}
          </select>
          <select aria-label="Mês do aniversário" className={`${inputClass} capitalize`} required={!editing} value={form.birthdayMonth} onChange={event => setForm({ ...form, birthdayMonth: event.target.value })}>
            <option value="">Mês</option>
            {months.map((name, index) => <option key={name} value={String(index + 1).padStart(2, '0')}>{name}</option>)}
          </select>
        </fieldset>
        <label className="min-w-0 text-sm font-medium">Início no ministério<input className={inputClass} type="date" required={!editing} max={today} value={form.service_start_date} onChange={event => setForm({ ...form, service_start_date: event.target.value })}/></label>
        {!editing && <div className="min-w-0">
          <label className="block text-sm font-medium">Senha inicial<input className={inputClass} {...passwordInputProps} aria-describedby="initial-password-hint" value={form.password} onChange={event => setForm({ ...form, password: event.target.value })}/></label>
          <p id="initial-password-hint" className="mt-1 text-xs text-muted">{passwordHint}</p>
        </div>}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass} disabled={saving}>{!editing && <UserPlus size={16}/>} {saving ? 'Salvando…' : editing ? 'Salvar cadastro' : 'Criar usuário'}</button>
        {editing && <button type="button" disabled={saving} className="min-h-11 rounded-xl border border-border px-4 text-sm font-medium" onClick={() => changeTab('members')}>Cancelar</button>}
      </div>
    </form>}

    {tab === 'members' && reset && <form className={`${panelClass} space-y-4`} onSubmit={resetPassword}>
      <div>
        <h2 className="text-lg font-semibold">Redefinir senha de {reset.member.display_name}</h2>
        <p className="text-sm text-muted">{reset.member.email}</p>
      </div>
      <fieldset disabled={saving} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <label className="block text-sm font-medium">Nova senha<input autoFocus className={inputClass} {...passwordInputProps} aria-describedby="reset-password-hint" value={reset.password} onChange={event => setReset({ ...reset, password: event.target.value })}/></label>
          <p id="reset-password-hint" className="mt-1 text-xs text-muted">{passwordHint}</p>
        </div>
        <label className="min-w-0 text-sm font-medium">Confirme a nova senha<input className={inputClass} {...passwordInputProps} value={reset.confirmation} onChange={event => setReset({ ...reset, confirmation: event.target.value })}/></label>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass} disabled={saving}>{saving ? 'Salvando…' : 'Salvar nova senha'}</button>
        <button type="button" disabled={saving} className="min-h-11 rounded-xl border border-border px-4 text-sm font-medium" onClick={() => { setReset(null); setError('') }}>Cancelar</button>
      </div>
    </form>}

    {deleting && <dialog ref={deleteDialog} aria-labelledby="delete-user-title" aria-describedby="delete-user-description"
      onCancel={event => { event.preventDefault(); if (!saving) setDeleting(null) }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-5 shadow-xl backdrop:bg-black/45">
      <h2 id="delete-user-title" className="text-lg font-semibold">Excluir usuário?</h2>
      <p className="my-3 break-words text-sm"><strong>{deleting.display_name}</strong><br/>{deleting.email}</p>
      <p id="delete-user-description" className="text-sm text-muted">A pessoa perderá o acesso ao sistema e sairá da equipe. O histórico de escalas e presenças será mantido. Esta ação é irreversível.</p>
      {deleteError && <p role="alert" className="status-negative mt-3 rounded-lg border p-2 text-sm">{deleteError}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" disabled={saving} className="min-h-11 rounded-xl border border-border px-4 text-sm" onClick={() => setDeleting(null)}>Cancelar</button>
        <button type="button" disabled={saving} className="min-h-11 rounded-xl bg-[#9B3B32] px-4 text-sm font-semibold text-white disabled:opacity-50" onClick={() => void deleteMember()}>{saving ? 'Excluindo…' : 'Excluir usuário'}</button>
      </div>
    </dialog>}

    {tab === 'members' && !reset && !loading && !loadError && <section className={panelClass} aria-label="Cadastros da equipe">
      {members.length ? <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm">
        <thead className="border-b border-border text-xs text-muted"><tr><th className="px-2 py-3">Nome</th><th className="px-2 py-3">E-mail</th><th className="px-2 py-3">Telefone</th><th className="px-2 py-3">Aniversário</th><th className="px-2 py-3">Início no ministério</th><th className="px-2 py-3 text-right">Ações</th></tr></thead>
        <tbody className="divide-y divide-border">{members.map(member => <tr key={member.id}>
          <th scope="row" className="px-2 py-3 font-semibold">{member.display_name}{!member.active && <span className="block text-xs font-normal text-muted">Inativo</span>}</th>
          <td className="px-2 py-3">{member.email || '—'}</td><td className="px-2 py-3">{member.phone || '—'}</td><td className="px-2 py-3">{formatBirthday(member.birth_date)}</td><td className="px-2 py-3">{formatDate(member.service_start_date)}</td>
          <td className="px-2 py-3 text-right">
            <div className="flex items-center justify-end gap-1">
              {canDelete(member) && <button type="button" aria-label={`Excluir usuário ${member.display_name}`} title="Excluir usuário"
                className="inline-grid size-11 shrink-0 place-items-center rounded-lg text-[#9B3B32] hover:bg-red-50"
                onClick={() => { setDeleting(member); setDeleteError(''); setNotice(''); setError('') }}><Trash2 size={17}/></button>}
              <button type="button" aria-label={`Editar ${member.display_name}`} className="inline-grid size-10 place-items-center rounded-lg text-[#7B571F] hover:bg-[#FBF9F4]" onClick={() => edit(member)}><Pencil size={17}/></button>
              <button type="button" aria-label={`Redefinir senha de ${member.display_name}`} className="inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-lg px-2 font-medium text-[#7B571F] hover:bg-[#FBF9F4]" onClick={() => { setReset({ member, password: '', confirmation: '' }); setError(''); setNotice('') }}><KeyRound size={17}/> Redefinir senha</button>
            </div>
          </td>
        </tr>)}</tbody>
      </table></div> : <p className="text-sm text-muted">Nenhum usuário cadastrado.</p>}
    </section>}

    {tab === 'birthdays' && !loading && !loadError && <section className={`${panelClass} space-y-3`} aria-label="Aniversariantes da equipe">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Cake size={19} className="text-primary"/>Aniversariantes</h2>
        <MonthNavigator label="Mês" value={month} options={monthsOfYear} onChange={setMonth} className="w-full sm:max-w-xs"/>
      </div>
      {birthdays.length ? <ul className="divide-y divide-border">{birthdays.map(member => <li key={member.id} className="flex items-center gap-3 py-3 text-sm"><span className="rounded-lg bg-[#F0E6D2] px-3 py-1.5 font-semibold tabular-nums text-[#6B4F1D]">{formatBirthday(member.birth_date)}</span><span>{member.display_name}</span></li>)}</ul> : <p className="py-2 text-sm text-muted">Nenhum aniversário cadastrado para este mês.</p>}
    </section>}
  </div>
}
