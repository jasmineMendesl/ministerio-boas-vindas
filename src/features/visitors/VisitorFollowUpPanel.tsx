import { useCallback, useEffect, useRef, useState } from 'react'
import { Church, EllipsisVertical, MessageSquareDot, Pencil, Search, SendHorizontal, SlidersHorizontal, UsersRound } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { Button } from '../../components/ui/button'
import { supabase } from '../../lib/supabase'
import { VisitorFollowUpMessageEditor } from './VisitorFollowUpMessageEditor'
import { formatVisitorPhone } from './visitor-data'
import { visitorFollowUpMessages, visitorFollowUpWhatsAppUrl } from './visitor-follow-up-config'

type Progress = {
  person_id: string
  current_step: number
  status: 'active' | 'completed' | 'stopped'
  last_contact_at: string | null
  next_contact_at: string | null
  contact_released: boolean
  version: number
}
type FollowUp = Progress & {
  person: { full_name: string; phone_normalized: string }
  visit: { visited_on: string | null; registered_at: string }
}
type Action = 'contact' | 'release' | 'preview_contact' | 'confirm_contact' | 'undo' | 'stop'
type Move = { moveTo: number }
type ActionResult = Progress & { full_name?: string; phone_normalized?: string }

const actionNotices: Record<Action, string> = {
  contact: 'Conversa aberta. Revise e envie a mensagem no WhatsApp.',
  release: 'Contato liberado. Abra o WhatsApp para enviar a mensagem.',
  preview_contact: 'Depois de enviar a mensagem no WhatsApp, confirme o envio no card.',
  confirm_contact: 'Envio registrado.',
  undo: 'Último avanço desfeito.',
  stop: 'Acompanhamento interrompido.',
}
const steps = visitorFollowUpMessages.map((_, index) => index + 1)
const dateFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' })
const formatDate = (value: string) => dateFormat.format(new Date(value.length === 10 ? `${value}T12:00:00Z` : value))
const isDue = (item: FollowUp, now: number) => item.status === 'active' && item.next_contact_at !== null && Date.parse(item.next_contact_at) <= now
const normalizeSearch = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLocaleLowerCase('pt-BR')

export function VisitorFollowUpPanel() {
  const { session, role } = useAuth()
  const [searchParams] = useSearchParams()
  const [showMessageEditor, setShowMessageEditor] = useState(false)
  const [items, setItems] = useState<FollowUp[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [search, setSearch] = useState('')
  const [stepFilter, setStepFilter] = useState(() => {
    const stage = Number(searchParams.get('stage'))
    return steps.includes(stage) ? String(stage) : 'all'
  })
  const [stopTarget, setStopTarget] = useState<string | null>(null)
  const [pending, setPending] = useState<string[]>([])
  const [openedReleases, setOpenedReleases] = useState<Record<string, number>>({})
  const [dragging, setDragging] = useState<FollowUp | null>(null)
  const pendingIds = useRef(new Set<string>())
  const [now, setNow] = useState(Date.now)

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!supabase || !session?.user.id) { setLoading(false); setLoadError(true); return }
    setLoading(true); setLoadError(false)
    try {
      const rows: FollowUp[] = []
      const pageSize = 500
      for (let offset = 0; ; offset += pageSize) {
        const query = supabase.from('visitor_follow_ups').select(`
          person_id,current_step,status,last_contact_at,next_contact_at,contact_released,version,
          person:people!visitor_follow_ups_person_id_fkey(full_name,phone_normalized),
          visit:visitors!visitor_follow_ups_visit_id_fkey(visited_on,registered_at)
        `).neq('status', 'stopped').order('person_id').range(offset, offset + pageSize - 1)
        const { data, error } = await (signal ? query.abortSignal(signal) : query)
        if (signal?.aborted) return
        if (error) throw error
        const page = (data ?? []) as unknown as FollowUp[]
        rows.push(...page)
        if (page.length < pageSize) break
      }
      setItems(rows); setNow(Date.now())
    } catch {
      if (!signal?.aborted) { setLoadError(true); setItems([]) }
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [session?.user.id])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [load])

  async function runAction(item: FollowUp, action: Action | Move) {
    const client = supabase
    if (!client || !session?.user.id || pendingIds.current.has(item.person_id)) return
    setActionError(''); setNotice('')

    // Reserve the tab within the click event. Navigate only after the database rechecks consent.
    let popup: Window | null = null
    if (action === 'contact' || action === 'preview_contact') {
      popup = window.open('about:blank', '_blank')
      if (!popup || popup.closed) { setActionError('Permita a abertura de uma nova aba para usar o WhatsApp. A etapa permanece a mesma.'); return }
      popup.opener = null
    }

    pendingIds.current.add(item.person_id)
    setPending(current => [...current, item.person_id])
    const save = (requestedAction: Exclude<Action, 'confirm_contact'>, version: number) => client.rpc('manage_visitor_follow_up', {
      p_person_id: item.person_id, p_version: version, p_action: requestedAction,
    })
    const apply = (result: Progress) => setItems(current => result.status === 'stopped'
      ? current.filter(row => row.person_id !== result.person_id)
      : current.map(row => row.person_id === result.person_id && row.version < result.version ? { ...row, ...result } : row))

    try {
      let messageBody: string | undefined
      if (popup) {
        const { data: template, error: templateError } = await client.from('visitor_follow_up_messages')
          .select('body').eq('step', item.current_step).maybeSingle()
        // Keep default messages available until the template migration is applied.
        if (templateError && templateError.code !== 'PGRST205' && templateError.code !== '42P01') throw templateError
        messageBody = template?.body
      }
      const { data, error } = typeof action === 'string' ? await save(action === 'confirm_contact' ? 'contact' : action, item.version) : await client.rpc('move_visitor_follow_up', {
        p_person_id: item.person_id, p_version: item.version, p_step: action.moveTo,
      })
      if (error || !data) throw error ?? new Error('Missing follow-up result')
      const result = data as ActionResult
      if (popup) {
        try {
          if (popup.closed || !result.full_name || !result.phone_normalized) throw new Error('WhatsApp tab unavailable')
          popup.location.replace(visitorFollowUpWhatsAppUrl(item.current_step, result.full_name, result.phone_normalized, messageBody))
        } catch {
          popup.close()
          if (action === 'contact') {
            const correction = await save('undo', result.version)
            if (correction.error || !correction.data) throw correction.error ?? new Error('Missing correction')
            apply(correction.data as Progress)
            setActionError('A conversa não pôde ser aberta. A etapa foi restaurada.')
          } else setActionError('A conversa não pôde ser aberta. Tente novamente.')
          return
        }
      }
      if (action === 'preview_contact') setOpenedReleases(current => ({ ...current, [item.person_id]: result.version }))
      apply(result)
      setStopTarget(null); setNow(Date.now())
      setNotice(typeof action === 'string' ? actionNotices[action] : `Contato movido para a etapa ${action.moveTo}.`)
    } catch {
      popup?.close()
      await load()
      setActionError('Não foi possível concluir a ação. Confira a etapa antes de tentar novamente.')
    } finally {
      pendingIds.current.delete(item.person_id)
      setPending(current => current.filter(id => id !== item.person_id))
    }
  }

  const active = items.filter(item => item.status === 'active')
  const completed = items.filter(item => item.status === 'completed')
  const pendingCount = active.filter(item => isDue(item, now) || (role === 'admin' && item.contact_released)).length
  const searchText = normalizeSearch(search)
  const digits = search.replace(/\D/g, '')
  const visible = items.filter(item => !searchText
    || normalizeSearch(item.person.full_name).includes(searchText)
    || (digits && item.person.phone_normalized.replace(/\D/g, '').includes(digits)))
  const visibleCompleted = visible.filter(item => item.status === 'completed')

  function card(item: FollowUp) {
    const disabled = pending.includes(item.person_id) || loading
    const due = isDue(item, now)
    const finished = item.status === 'completed'
    const released = role === 'admin' && item.contact_released
    const canRelease = role === 'admin' && item.status === 'active' && !due && !released
    const awaitingConfirmation = released && openedReleases[item.person_id] === item.version
    const draggable = !finished && !disabled && stepFilter === 'all'
    const { full_name: name, phone_normalized: phone } = item.person
    const [firstName, ...otherNames] = name.trim().split(/\s+/)
    const lastName = otherNames[otherNames.length - 1]
    const initials = `${firstName[0] ?? ''}${lastName?.[0] ?? ''}`.toLocaleUpperCase('pt-BR')
    const formattedPhone = formatVisitorPhone(phone)
    const visitDate = formatDate(item.visit.visited_on ?? item.visit.registered_at)
    const openWhatsApp = () => void runAction(item, released ? 'preview_contact' : 'contact')
    return <article key={item.person_id} draggable={draggable} onDragStart={event => {
      if (!draggable) { event.preventDefault(); return }
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', 'Acompanhamento')
      setDragging(item)
    }} onDragEnd={() => setDragging(null)} className={`@container relative min-w-0 rounded-xl border border-[#E5DDCF] bg-white p-2 text-xs shadow-sm ${dragging?.person_id === item.person_id ? 'opacity-50' : ''}`}>
      <div className="flex min-h-10 min-w-0 items-center gap-2 pr-9">
        <span aria-hidden="true" className={`relative grid size-8 shrink-0 place-items-center rounded-full bg-[#E1E5FF] font-bold text-[#0755BE] @[15rem]:size-10 @[15rem]:text-sm ${draggable ? 'xl:cursor-grab' : ''}`}>
          {initials}
          <span className="absolute -right-0.5 -bottom-0.5 grid size-4 place-items-center rounded-full bg-[#EFE3FC] text-[#572C7F]"><Church size={11}/></span>
        </span>
        <div className="min-w-0 flex-1">
          <h4 title={name} className="truncate font-semibold text-[#111A2C] @[15rem]:text-sm">{name}</h4>
          <p title={formattedPhone} className="truncate text-xs text-[#495264]">
            <span className="hidden @[19rem]:inline">{visitDate} · </span>{formattedPhone}
          </p>
        </div>
        {finished ? <span className="shrink-0 rounded-full bg-[#F0E6D2] px-2 py-0.5 text-xs font-medium text-[#6B4F1D]">Concluído</span>
          : awaitingConfirmation ? <Button type="button" variant="outline" size="sm" aria-label="Confirmar envio" disabled={disabled} className="shrink-0 px-2 text-xs" onClick={() => void runAction(item, 'confirm_contact')}>Confirmar</Button>
            : <Button type="button" size="sm" disabled={(!due && !released) || disabled} className="size-9 shrink-0 gap-1 rounded-lg bg-[#006B50] p-0 text-xs text-white hover:bg-[#005741] @[15rem]:w-auto @[15rem]:px-2.5" onClick={openWhatsApp} aria-label={`Abrir WhatsApp de ${name}, etapa ${item.current_step}`}>
              <SendHorizontal size={15}/><span className="hidden @[15rem]:inline">Enviar</span>
            </Button>}
      </div>
      <details>
        <summary title="Mais ações" className="absolute top-2 right-1 grid size-10 cursor-pointer list-none place-items-center rounded-lg text-[#495264] hover:bg-[#FBF9F4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <EllipsisVertical aria-hidden="true" size={19}/><span className="sr-only">Mais ações</span>
        </summary>
        <div className="mt-2 grid gap-1 border-t border-[#F0E6D2] pt-2">
          <div className="grid gap-0.5 text-muted">
            <p>Visita em {visitDate}</p>
            {item.last_contact_at && <p>Último acionamento em {formatDate(item.last_contact_at)}</p>}
            {item.next_contact_at && <p>Próximo contato em {formatDate(item.next_contact_at)}</p>}
            {(due || released) && <p className="font-medium text-[#006B50]">{released ? 'Contato liberado' : 'Disponível agora'}</p>}
          </div>
          {awaitingConfirmation && <button type="button" disabled={disabled} className="min-h-9 rounded-lg px-1 text-left font-medium text-[#006B50] hover:bg-[#FBF9F4] disabled:opacity-50" onClick={openWhatsApp}>Reabrir WhatsApp</button>}
          {canRelease && <button type="button" disabled={disabled} className="min-h-9 rounded-lg px-1 text-left font-medium text-[#6B4F1D] hover:bg-[#FBF9F4] disabled:opacity-50" onClick={() => void runAction(item, 'release')}>Liberar contato no WhatsApp</button>}
          {!finished && <label className="font-medium text-[#6B4F1D]">Mover para etapa
            <select aria-label={`Mover ${item.person.full_name} para etapa`} className="form-input mt-1 capitalize" disabled={disabled} value="" onChange={event => {
              if (event.target.value) void runAction(item, { moveTo: Number(event.target.value) })
            }}>
              <option value="">Selecione a etapa</option>
              {steps.filter(step => step !== item.current_step).map(step => <option key={step} value={step}>Etapa {step}</option>)}
            </select>
          </label>}
          {item.last_contact_at && <button type="button" disabled={disabled} className="min-h-9 rounded-lg px-1 text-left text-[#6B4F1D] hover:bg-[#FBF9F4] disabled:opacity-50" onClick={() => void runAction(item, 'undo')}>Desfazer avanço pelo WhatsApp</button>}
          {stopTarget === item.person_id ? <div className="space-y-1.5">
            <p>Interromper os contatos com esta pessoa?</p>
            <button type="button" disabled={disabled} onClick={() => void runAction(item, 'stop')} className="min-h-9 rounded-lg px-1 text-left font-semibold text-[#9B3B32]">Confirmar interrupção</button>
            <button type="button" disabled={disabled} onClick={() => setStopTarget(null)} className="min-h-9 rounded-lg px-1 text-left text-muted">Cancelar</button>
          </div> : <button type="button" disabled={disabled} onClick={() => setStopTarget(item.person_id)} className="min-h-9 rounded-lg px-1 text-left text-[#9B3B32] hover:bg-[#FFF1EF] disabled:opacity-50">Interromper contatos</button>}
        </div>
      </details>
    </article>
  }

  return <section id="visitor-follow-up-panel" role="tabpanel" aria-labelledby="visitor-follow-up-title" className="space-y-4">
    <h2 id="visitor-follow-up-title" className="sr-only">Acompanhamento de visitantes</h2>
    <div className="space-y-2 sm:space-y-4">
      <dl className="grid grid-cols-2 gap-2 min-[420px]:max-sm:gap-3 sm:grid-cols-3 sm:gap-2.5">
        {[
          { label: 'Visitantes em acompanhamento', mobileLabel: 'Em acompanhamento', count: active.length, Icon: UsersRound, tone: 'bg-[#E1E5FF] text-[#0755BE]' },
          { label: 'Visitantes com contato pendente', mobileLabel: 'Pendentes hoje', count: pendingCount, Icon: MessageSquareDot, tone: 'bg-[#6DF9BF] text-[#003C2B]', isPending: true },
          { label: 'Acompanhamentos concluídos', count: completed.length },
        ].map(({ label, mobileLabel, count, Icon, tone, isPending }) => <div key={label} className={[
          'min-w-0 bg-white sm:rounded-xl sm:border sm:border-[#E5DDCF] sm:px-4 sm:py-3',
          Icon ? 'relative flex flex-col-reverse justify-center gap-0.5 max-sm:min-h-14 max-sm:rounded-xl max-sm:py-1.5 max-sm:pr-2 max-sm:pl-[3.25rem] max-sm:shadow-[0_1px_3px_#1522440D] min-[420px]:max-sm:min-h-16 min-[420px]:max-sm:pl-15 sm:block' : 'hidden sm:block',
          isPending && 'max-sm:order-first',
        ].filter(Boolean).join(' ')}>
          <dt className="truncate text-xs font-medium text-[#1F3151] sm:font-normal sm:text-muted">
            {mobileLabel && <span className="sm:hidden">{mobileLabel}</span>}
            <span className={mobileLabel ? 'hidden sm:inline' : undefined}>{label}</span>
          </dt>
          <dd className="flex items-center gap-1.5 text-base leading-tight font-bold text-[#111A2C] min-[420px]:max-sm:text-lg sm:mt-1 sm:block sm:text-xl sm:font-semibold sm:text-inherit">
            {Icon && <span aria-hidden="true" className={`absolute top-1/2 left-2.5 grid size-9 -translate-y-1/2 place-items-center rounded-full min-[420px]:left-3 min-[420px]:size-10 sm:hidden ${tone}`}><Icon size={17} strokeWidth={2.6}/></span>}
            {loading || loadError ? '—' : count}
            {isPending && !loading && !loadError && count > 0 && <span aria-hidden="true" className="size-2 rounded-full bg-[#006B50] min-[420px]:size-2.5 sm:hidden"/>}
          </dd>
        </div>)}
      </dl>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5 sm:grid-cols-[2fr_1fr] sm:gap-2 sm:rounded-xl sm:border sm:border-[#E5DDCF] sm:bg-white sm:p-3">
        <label className="relative min-w-0 text-xs font-medium">
          <span className="sr-only sm:not-sr-only">Buscar por nome ou telefone</span>
          <Search aria-hidden="true" size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[#52617C] sm:hidden"/>
          <input type="search" placeholder="Buscar por nome ou telefone…" className="form-input max-sm:h-10! max-sm:rounded-xl! max-sm:border-transparent! max-sm:pl-9! max-sm:text-control! sm:mt-1 sm:placeholder:text-transparent" value={search} onChange={event => setSearch(event.target.value)}/>
        </label>
        <label className={`relative text-xs font-medium max-sm:grid max-sm:size-10 max-sm:place-items-center max-sm:rounded-xl max-sm:focus-within:ring-2 max-sm:focus-within:ring-[#8A6729] ${stepFilter === 'all' ? 'max-sm:bg-white max-sm:text-[#34435E]' : 'max-sm:bg-[#E1E5FF] max-sm:text-[#0755BE]'}`}>
          <span className="sr-only sm:not-sr-only">Etapa</span>
          <SlidersHorizontal aria-hidden="true" size={16} className="sm:hidden"/>
          <select className="form-input max-sm:absolute max-sm:inset-0 max-sm:h-full! max-sm:min-h-0 max-sm:cursor-pointer max-sm:opacity-0 sm:mt-1" value={stepFilter} onChange={event => setStepFilter(event.target.value)}>
            <option value="all">Todas as etapas</option>
            {steps.map(step => <option key={step} value={step}>Etapa {step}</option>)}
          </select>
        </label>
      </div>
    </div>
    {stepFilter === 'all' && !loading && !loadError && active.length > 0 && <p className="hidden text-xs text-muted xl:block">Arraste o card para outra etapa ou escolha a etapa em Mais ações.</p>}
    {notice && <p role="status" className="status-positive rounded-lg border px-3 py-2 text-sm">{notice}</p>}
    {actionError && <p role="alert" className="status-negative rounded-lg border px-3 py-2 text-sm">{actionError}</p>}
    {loadError ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5DDCF] bg-white p-3 text-sm"><p role="alert">Não foi possível carregar os acompanhamentos.</p><Button type="button" variant="outline" size="sm" onClick={() => void load()}>Tentar novamente</Button></div>
      : loading ? <p role="status" className="text-sm text-muted">Carregando acompanhamentos…</p>
      : <>
        <div className={stepFilter === 'all' ? 'grid gap-2 xl:grid-cols-6' : ''}>
          {steps.filter(step => stepFilter === 'all' || String(step) === stepFilter).map(step => {
            const stageItems = visible.filter(item => item.status === 'active' && item.current_step === step).sort((a, b) => (a.next_contact_at ?? '').localeCompare(b.next_contact_at ?? ''))
            const canDrop = dragging && dragging.current_step !== step
            return <section key={step} aria-label={`Etapa ${step}`} onDragOver={event => {
              if (!canDrop) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
            }} onDrop={event => {
              if (!canDrop) return
              event.preventDefault()
              void runAction(dragging, { moveTo: step })
              setDragging(null)
            }} className={`min-w-0 space-y-2 rounded-xl border p-2 ${canDrop ? 'border-dashed border-[#8A6729] bg-[#F0E6D2]' : 'border-[#E5DDCF] bg-[#F7F2E8]'}`}>
              <h3 className="flex items-center justify-between gap-1 px-1 py-1 text-sm font-semibold">Etapa {step}<span className="rounded-full bg-white px-2 py-0.5 text-xs text-[#6B4F1D]">{stageItems.length}</span></h3>
              {stageItems.length ? <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1">{stageItems.map(card)}</div> : <p className="px-1 pb-2 text-xs text-muted">Nenhum visitante</p>}
            </section>
          })}
        </div>
        {completed.length > 0 && <details className="rounded-xl border border-[#E5DDCF] bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-[#6B4F1D]">Ver concluídos</summary>
          <section aria-label="Acompanhamentos concluídos" className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleCompleted.length ? visibleCompleted.map(card) : <p className="text-sm text-muted">Nenhum acompanhamento concluído encontrado.</p>}
          </section>
        </details>}
      </>}
    {role === 'admin' && <div className="space-y-3 border-t border-[#E5DDCF] pt-3">
      <div className="flex justify-end">
        <Button type="button" variant="outline" size="sm" aria-expanded={showMessageEditor}
          aria-controls={showMessageEditor ? 'visitor-follow-up-message-editor' : undefined} onClick={() => setShowMessageEditor(open => !open)}>
          <Pencil size={15}/>{showMessageEditor ? 'Fechar editor' : 'Editar mensagens'}
        </Button>
      </div>
      {showMessageEditor && <VisitorFollowUpMessageEditor/>}
    </div>}
  </section>
}
