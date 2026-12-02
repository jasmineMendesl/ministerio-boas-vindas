import { useCallback, useEffect, useRef, useState } from 'react'
import { GripVertical, MessageCircle, Pencil } from 'lucide-react'
import { useAuth } from '../../app/AuthProvider'
import { Button } from '../../components/ui/button'
import { supabase } from '../../lib/supabase'
import { VisitorFollowUpMessageEditor } from './VisitorFollowUpMessageEditor'
import { visitorFollowUpMessages, visitorFollowUpWhatsAppUrl } from './visitor-follow-up-config'

type Progress = {
  person_id: string
  current_step: number
  status: 'active' | 'completed' | 'stopped'
  last_contact_at: string | null
  next_contact_at: string | null
  version: number
}
type FollowUp = Progress & {
  person: { full_name: string; phone_normalized: string }
  visit: { visited_on: string | null; registered_at: string }
}
type Action = 'contact' | 'undo' | 'stop'
type Move = { moveTo: number }
type ActionResult = Progress & { full_name?: string; phone_normalized?: string }

const steps = visitorFollowUpMessages.map((_, index) => index + 1)
const dateFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' })
const formatDate = (value: string) => dateFormat.format(new Date(value.length === 10 ? `${value}T12:00:00Z` : value))
const isDue = (item: FollowUp, now: number) => item.status === 'active' && item.next_contact_at !== null && Date.parse(item.next_contact_at) <= now
const normalizeSearch = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLocaleLowerCase('pt-BR')

export function VisitorFollowUpPanel() {
  const { session, role } = useAuth()
  const [showMessageEditor, setShowMessageEditor] = useState(false)
  const [items, setItems] = useState<FollowUp[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [search, setSearch] = useState('')
  const [stepFilter, setStepFilter] = useState('all')
  const [view, setView] = useState<'active' | 'completed'>('active')
  const [stopTarget, setStopTarget] = useState<string | null>(null)
  const [pending, setPending] = useState<string[]>([])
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
          person_id,current_step,status,last_contact_at,next_contact_at,version,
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
    if (action === 'contact') {
      popup = window.open('about:blank', '_blank')
      if (!popup || popup.closed) { setActionError('Permita a abertura de uma nova aba para usar o WhatsApp. A etapa permanece a mesma.'); return }
      popup.opener = null
    }

    pendingIds.current.add(item.person_id)
    setPending(current => [...current, item.person_id])
    const save = (requestedAction: Action, version: number) => client.rpc('manage_visitor_follow_up', {
      p_person_id: item.person_id, p_version: version, p_action: requestedAction,
    })
    const apply = (result: Progress) => setItems(current => result.status === 'stopped'
      ? current.filter(row => row.person_id !== result.person_id)
      : current.map(row => row.person_id === result.person_id && row.version < result.version ? { ...row, ...result } : row))

    try {
      let messageBody: string | undefined
      if (action === 'contact') {
        const { data: template, error: templateError } = await client.from('visitor_follow_up_messages')
          .select('body').eq('step', item.current_step).maybeSingle()
        // Keep default messages available until the template migration is applied.
        if (templateError && templateError.code !== 'PGRST205' && templateError.code !== '42P01') throw templateError
        messageBody = template?.body
      }
      const { data, error } = typeof action === 'string' ? await save(action, item.version) : await client.rpc('move_visitor_follow_up', {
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
          const correction = await save('undo', result.version)
          if (correction.error || !correction.data) throw correction.error ?? new Error('Missing correction')
          apply(correction.data as Progress)
          setActionError('A conversa não pôde ser aberta. A etapa foi restaurada.')
          return
        }
      }
      apply(result)
      setStopTarget(null); setNow(Date.now())
      setNotice(typeof action !== 'string' ? `Contato movido para a etapa ${action.moveTo}.`
        : action === 'contact' ? 'Conversa aberta. Revise e envie a mensagem no WhatsApp.'
          : action === 'undo' ? 'Último avanço desfeito.' : 'Acompanhamento interrompido.')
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
  const searchText = normalizeSearch(search)
  const digits = search.replace(/\D/g, '')
  const visible = (view === 'active' ? active : completed).filter(item => !searchText
    || normalizeSearch(item.person.full_name).includes(searchText)
    || (digits && item.person.phone_normalized.replace(/\D/g, '').includes(digits)))

  function card(item: FollowUp) {
    const disabled = pending.includes(item.person_id) || loading
    const due = isDue(item, now)
    const finished = item.status === 'completed'
    const draggable = !finished && !disabled && stepFilter === 'all'
    return <article key={item.person_id} draggable={draggable} onDragStart={event => {
      if (!draggable) { event.preventDefault(); return }
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', 'Acompanhamento')
      setDragging(item)
    }} onDragEnd={() => setDragging(null)} className={`min-w-0 space-y-2 rounded-xl border border-[#E5DDCF] bg-white p-3 text-xs shadow-sm ${dragging?.person_id === item.person_id ? 'opacity-50' : ''}`}>
      <h4 className="flex items-start justify-between gap-1 break-words text-sm font-semibold">
        <span className="min-w-0">{item.person.full_name}</span>
        {draggable && <GripVertical aria-hidden="true" size={15} className="hidden shrink-0 cursor-grab text-muted xl:block"/>}
      </h4>
      <p className="text-muted">Visita em {formatDate(item.visit.visited_on ?? item.visit.registered_at)}</p>
      {finished && <p className="font-medium">Concluído</p>}
      {item.last_contact_at && <p className="text-muted">Último acionamento em {formatDate(item.last_contact_at)}</p>}
      {!finished && item.next_contact_at && <div className="space-y-1">
        <p className="text-muted">Próximo contato em {formatDate(item.next_contact_at)}</p>
        {due && <span className="status-positive inline-block rounded-full border px-2 py-0.5 font-medium">Disponível agora</span>}
      </div>}
      {!finished && <Button type="button" size="sm" disabled={!due || disabled} className="w-full px-2" onClick={() => void runAction(item, 'contact')} aria-label={`Abrir WhatsApp de ${item.person.full_name}, etapa ${item.current_step}`}><MessageCircle size={15}/>WhatsApp</Button>}
      <details className="border-t border-[#F0E6D2] pt-2">
        <summary className="cursor-pointer font-medium text-[#6B4F1D]">Mais ações</summary>
        <div className="mt-1 grid gap-1">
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
    {role === 'admin' && <>
      <div className="flex justify-end">
        <Button type="button" variant="outline" size="sm" aria-expanded={showMessageEditor}
          aria-controls={showMessageEditor ? 'visitor-follow-up-message-editor' : undefined} onClick={() => setShowMessageEditor(open => !open)}>
          <Pencil size={15}/>{showMessageEditor ? 'Fechar editor' : 'Editar mensagens'}
        </Button>
      </div>
      {showMessageEditor && <VisitorFollowUpMessageEditor/>}
    </>}
    <dl className="grid gap-2.5 sm:grid-cols-3">
      {[
        ['Visitantes em acompanhamento', active.length],
        ['Visitantes com contato pendente', active.filter(item => isDue(item, now)).length],
        ['Acompanhamentos concluídos', completed.length],
      ].map(([label, count]) => <div key={label} className="rounded-xl border border-[#E5DDCF] bg-white px-4 py-3">
        <dt className="text-xs text-muted">{label}</dt><dd className="mt-1 text-xl font-semibold">{loading || loadError ? '—' : count}</dd>
      </div>)}
    </dl>
    <div className="grid gap-2 rounded-xl border border-[#E5DDCF] bg-white p-3 sm:grid-cols-[2fr_1fr_1fr]">
      <label className="text-xs font-medium">Buscar por nome ou telefone<input type="search" className="form-input mt-1" value={search} onChange={event => setSearch(event.target.value)}/></label>
      <label className="text-xs font-medium">Situação<select className="form-input mt-1" value={view} onChange={event => setView(event.target.value as typeof view)}><option value="active">Em acompanhamento</option><option value="completed">Concluídos</option></select></label>
      {view === 'active' && <label className="text-xs font-medium">Etapa<select className="form-input mt-1" value={stepFilter} onChange={event => setStepFilter(event.target.value)}><option value="all">Todas as etapas</option>{steps.map(step => <option key={step} value={step}>Etapa {step}</option>)}</select></label>}
    </div>
    {view === 'active' && stepFilter === 'all' && !loading && !loadError && active.length > 0 && <p className="hidden text-xs text-muted xl:block">Arraste o card para outra etapa ou escolha a etapa em Mais ações.</p>}
    {notice && <p role="status" className="status-positive rounded-lg border px-3 py-2 text-sm">{notice}</p>}
    {actionError && <p role="alert" className="status-negative rounded-lg border px-3 py-2 text-sm">{actionError}</p>}
    {loadError ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5DDCF] bg-white p-3 text-sm"><p role="alert">Não foi possível carregar os acompanhamentos.</p><Button type="button" variant="outline" size="sm" onClick={() => void load()}>Tentar novamente</Button></div>
      : loading ? <p role="status" className="text-sm text-muted">Carregando acompanhamentos…</p>
      : view === 'completed' ? <section aria-label="Acompanhamentos concluídos" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visible.length ? visible.map(card) : <p className="text-sm text-muted">Nenhum acompanhamento concluído encontrado.</p>}
      </section> : <div className={stepFilter === 'all' ? 'grid gap-2 xl:grid-cols-6' : ''}>
        {steps.filter(step => stepFilter === 'all' || String(step) === stepFilter).map(step => {
          const stageItems = visible.filter(item => item.current_step === step).sort((a, b) => (a.next_contact_at ?? '').localeCompare(b.next_contact_at ?? ''))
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
      </div>}
  </section>
}
