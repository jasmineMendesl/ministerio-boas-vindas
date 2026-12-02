import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Archive, CalendarDays, CheckCircle2, ChevronDown, Coffee, MessageCircle, MoreVertical, Pencil, Plus, Search, Trash2, UsersRound, X, XCircle, Clock3, Save, ClipboardList } from 'lucide-react'
import { useAuth } from '../../app/AuthProvider'
import { supabase } from '../../lib/supabase'
import { churchDate } from '../../lib/church-date'
import { PageHeader } from '../../components/PageHeader'
import { PageTabs } from '../../components/PageTabs'
import { DeleteDecisionDialog } from '../decisions/DeleteDecisionDialog'
import { formatVisitorPhone } from '../visitors/visitor-data'
import { editableInvitationStatuses, invitationStatusForDisplay, invitationStatusLabels, invitationStatusTones, type InvitationStatus } from './invitation-status'

type Invitation = { id: string; followUpId: string; name: string; phone: string; decision: { id: string; label: string; date: string } | null; confirmation: InvitationStatus; attended: boolean }
type Row = { id: string; attendance: InvitationStatus; attended: boolean; confirmed_at: string | null; attendance_recorded_at: string | null; person: { full_name: string; phone_normalized: string } | { full_name: string; phone_normalized: string }[] | null; follow_up_id: string }
type Event = { id: string; event_date: string; event_time?: string | null; title: string; closed_at: string | null }
type DecisionCandidate = { id: string; personId: string; followUpId: string; name: string; decision: string; decisionDate: string }
type HistoryGuest = { id: string; attendance: InvitationStatus; attended: boolean; name: string; phone: string }
type HistoryEdition = Event & { guests: HistoryGuest[] }
type Volunteer = { id: string; display_name: string }
type AgendaRecord = { sequence: number; title: string; volunteer_profile_id: string | null }
const agendaItems = ['Oração inicial', 'Dinâmica', 'Saudação Breve', 'Apresentação da Igreja', 'Oração Final e explicar o projeto', 'Recepção', 'Mídia']
const eventFields = 'id,event_date,event_time,title,closed_at'
const label = invitationStatusLabels
const tone = invitationStatusTones
type Filter = 'all' | Exclude<InvitationStatus, 'absent' | 'present'>
type PertencerTab = 'guests' | 'history' | 'agenda'
const confirmationGoal = 10
const quickFilterLabels: Record<Filter, string> = {
  all: 'Todos', pending: 'Pendentes', no_response: 'Não respondido', declined: 'Não vêm', confirmed: 'Confirmados', archived: 'Arquivados',
}

function formatDate(value: string) { return new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR', { dateStyle: 'long' }) }
const shortDateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'UTC' })
const normalizeGuestSearch = (text: string) => text.trim().normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR')
function Metric({ icon: Icon, label, value, color, goal, className = '' }: {
  icon: typeof UsersRound; label: string; value: number; color: string; goal?: number; className?: string
}) {
  return <article className={`grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-1 gap-y-1 rounded-xl border p-2.5 sm:flex sm:items-center sm:gap-3 sm:p-3.5 ${color} ${className}`}>
    <div className="col-span-2 flex min-w-0 items-baseline justify-between gap-1 sm:flex-col">
      <p className="text-xs leading-tight">{label}</p>
      {goal !== undefined && <span className="shrink-0 rounded-full bg-[#D9F5E6] px-1.5 py-0.5 text-xs text-[#12604A]">Meta {goal}</span>}
    </div>
    <p className="col-start-1 row-start-2 self-end text-xl font-bold leading-none sm:ml-auto sm:text-lg">{value}</p>
    <span aria-hidden="true" className="col-start-2 row-start-2 grid size-5 shrink-0 place-items-center self-end rounded-md bg-black/5 sm:order-first sm:size-9 sm:rounded-lg sm:bg-white/80"><Icon className="size-3 sm:size-4"/></span>
  </article>
}

export function PertencerPage() {
  const { role, session } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const activeTab = requestedTab === 'history' || requestedTab === 'agenda' ? requestedTab : 'guests'
  const requestedEventId = activeTab === 'agenda' ? searchParams.get('event') : null
  const isAdmin = role === 'admin'
  const [event, setEvent] = useState<Event | null>(null)
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [historyEditions, setHistoryEditions] = useState<HistoryEdition[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [historyEditionToDelete, setHistoryEditionToDelete] = useState<HistoryEdition | null>(null)
  const [deletingHistoryEdition, setDeletingHistoryEdition] = useState(false)
  const [historyDeleteError, setHistoryDeleteError] = useState('')
  const [volunteers, setVolunteers] = useState<Volunteer[]>([])
  const [assignments, setAssignments] = useState<Record<number, string>>({})
  const [loading, setLoading] = useState(true)
  const [loadedAgendaId, setLoadedAgendaId] = useState<string | null>(null)
  const [agendaError, setAgendaError] = useState('')
  const [savingAgenda, setSavingAgenda] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [savingStatusId, setSavingStatusId] = useState<string | null>(null)
  const [savingCheckinId, setSavingCheckinId] = useState<string | null>(null)
  const [decisionToDelete, setDecisionToDelete] = useState<Invitation | null>(null)
  const [deletingDecision, setDeletingDecision] = useState(false)
  const [decisionDeleteError, setDecisionDeleteError] = useState('')
  const [historyAgenda, setHistoryAgenda] = useState<Event | null>(null)
  const [newEventDate, setNewEventDate] = useState('')
  const [newEventTime, setNewEventTime] = useState('')
  const [newEventTitle, setNewEventTitle] = useState('Projeto Pertencer')
  const [creatingEvent, setCreatingEvent] = useState(false)
  const [closingEvent, setClosingEvent] = useState(false)
  const [confirmCloseEvent, setConfirmCloseEvent] = useState(false)
  const [editingEvent, setEditingEvent] = useState(false)
  const [editEventDate, setEditEventDate] = useState('')
  const [editEventTime, setEditEventTime] = useState('')
  const [editEventTitle, setEditEventTitle] = useState('')
  const [savingEventEdit, setSavingEventEdit] = useState(false)
  const [confirmDeleteEvent, setConfirmDeleteEvent] = useState(false)
  const [deletingEvent, setDeletingEvent] = useState(false)
  const [eventActionError, setEventActionError] = useState('')
  const [showDecisionPicker, setShowDecisionPicker] = useState(false)
  const [decisionCandidates, setDecisionCandidates] = useState<DecisionCandidate[]>([])
  const [decisionSearch, setDecisionSearch] = useState('')
  const [decisionCandidatesLoading, setDecisionCandidatesLoading] = useState(false)
  const [addingDecisionId, setAddingDecisionId] = useState<string | null>(null)
  const eventRequest = useRef(0)
  const agendaEvent = historyAgenda ?? event
  const agendaEventId = agendaEvent?.id

  const loadEventAndGuests = useCallback(async () => {
    if (!supabase || !session?.user.id) { setError('Entre com uma conta autorizada para consultar as edições.'); setLoading(false); return }
    const request = ++eventRequest.current
    setLoading(true); setError('')
    const today = churchDate()
    const upcomingEvents = supabase.from('pertencer_events').select(eventFields).gte('event_date', today).is('closed_at', null)
    const eventResult = await (requestedEventId ? upcomingEvents.eq('id', requestedEventId) : upcomingEvents).order('event_date', { ascending: true }).limit(1)
    if (request !== eventRequest.current) return
    if (eventResult.error) { setError('Não foi possível carregar as edições. Verifique as permissões do perfil.'); setEvent(null); setInvitations([]); setLoading(false); return }
    const selectedEvent = (eventResult.data?.[0] as Event | undefined) ?? null
    setEvent(selectedEvent)
    if (!selectedEvent) { setInvitations([]); setLoading(false); return }
    const inviteResult = await supabase.from('event_invitations').select('id,attendance,attended,confirmed_at,attendance_recorded_at,follow_up_id,person:people!event_invitations_person_id_fkey(full_name,phone_normalized)').eq('event_id', selectedEvent.id).order('created_at', { ascending: false })
    if (request !== eventRequest.current) return
    if (inviteResult.error) { setError('Não foi possível carregar os convidados.'); setInvitations([]); setLoading(false); return }
    const rows = (inviteResult.data ?? []) as unknown as Row[]
    const followUpIds = [...new Set(rows.map(row => row.follow_up_id).filter(Boolean))]
    const followUps = followUpIds.length ? await supabase.from('follow_ups').select('id,decision_id,status').in('id', followUpIds) : { data: [], error: null }
    const decisionIds = [...new Set((followUps.data ?? []).map((item: { decision_id: string }) => item.decision_id))]
    const decisions = decisionIds.length ? await supabase.from('decisions').select('id,decision_type,decided_on').in('id', decisionIds) : { data: [], error: null }
    if (request !== eventRequest.current) return
    const decisionsById = new Map((decisions.data ?? []).map((item: { id: string; decision_type: string; decided_on: string }) => [item.id, item]))
    const followUpsById = new Map((followUps.data ?? []).map((item: { id: string; decision_id: string; status: string }) => [item.id, item]))
    setInvitations(rows.map(row => {
      const person = Array.isArray(row.person) ? row.person[0] : row.person
      const followUp = followUpsById.get(row.follow_up_id)
      const decision = followUp ? decisionsById.get(followUp.decision_id) : undefined
      return {
        id: row.id, followUpId: row.follow_up_id, name: person?.full_name ?? 'Pessoa sem nome', phone: person?.phone_normalized ?? '',
        decision: decision ? { id: decision.id, label: decision.decision_type === 'acceptance' ? 'Aceitação' : 'Reconciliação', date: formatDate(decision.decided_on) } : null,
        confirmation: invitationStatusForDisplay(row.attendance), attended: row.attended,
      }
    }))
    setLoading(false)
  }, [requestedEventId, session?.user.id])

  const loadHistory = useCallback(async () => {
    if (!supabase || !session?.user.id) { setHistoryError('Entre com uma conta autorizada para consultar o histórico.'); setHistoryLoading(false); return }
    setHistoryLoading(true); setHistoryError('')
    const editionsResult = await supabase.from('pertencer_events').select(eventFields).or(`event_date.lt.${churchDate()},closed_at.not.is.null`).order('event_date', { ascending: false })
    if (editionsResult.error) { setHistoryError('Não foi possível carregar o histórico de cafés.'); setHistoryEditions([]); setHistoryLoading(false); return }
    const editions = (editionsResult.data ?? []) as Event[]
    if (!editions.length) { setHistoryEditions([]); setHistoryLoading(false); return }
    const invitationsResult = await supabase.from('event_invitations').select('id,event_id,attendance,attended,person:people!event_invitations_person_id_fkey(full_name,phone_normalized)').in('event_id', editions.map(item => item.id)).order('created_at', { ascending: false })
    if (invitationsResult.error) { setHistoryError('Não foi possível carregar os convidados das edições anteriores.'); setHistoryEditions([]); setHistoryLoading(false); return }
    const guestRows = (invitationsResult.data ?? []) as unknown as Array<{ id: string; event_id: string; attendance: InvitationStatus; attended: boolean; person: { full_name: string; phone_normalized: string } | { full_name: string; phone_normalized: string }[] | null }>
    const guestsByEvent = new Map<string, HistoryGuest[]>()
    for (const row of guestRows) {
      const person = Array.isArray(row.person) ? row.person[0] : row.person
      guestsByEvent.set(row.event_id, [...(guestsByEvent.get(row.event_id) ?? []), { id: row.id, attendance: invitationStatusForDisplay(row.attendance), attended: row.attended, name: person?.full_name ?? 'Pessoa sem nome', phone: person?.phone_normalized ?? '' }])
    }
    setHistoryEditions(editions.map(item => ({ ...item, guests: guestsByEvent.get(item.id) ?? [] })))
    setHistoryLoading(false)
  }, [session?.user.id])

  useEffect(() => { void loadEventAndGuests() }, [loadEventAndGuests])
  useEffect(() => { if (activeTab === 'history') void loadHistory() }, [activeTab, loadHistory])
  useEffect(() => {
    setLoadedAgendaId(null)
    setAgendaError('')
    const client = supabase
    if (activeTab !== 'agenda' || !client || !session?.user.id || !agendaEventId) return
    let cancelled = false
    void Promise.all([
      client.from('profiles').select('id,display_name').eq('active', true).order('display_name'),
      client.from('pertencer_agenda_items').select('sequence,title,volunteer_profile_id').eq('event_id', agendaEventId).order('sequence'),
    ]).then(([volunteerResult, agendaResult]) => {
      if (cancelled) return
      if (volunteerResult.error || agendaResult.error) {
        setAgendaError('Não foi possível carregar o roteiro ou os perfis dos voluntários.')
        return
      }
      setVolunteers((volunteerResult.data ?? []) as Volunteer[])
      const nextAssignments: Record<number, string> = {}
      for (const item of (agendaResult.data ?? []) as AgendaRecord[]) if (item.volunteer_profile_id) nextAssignments[item.sequence] = item.volunteer_profile_id
      setAssignments(nextAssignments)
      setLoadedAgendaId(agendaEventId)
    })
    return () => { cancelled = true }
  }, [activeTab, agendaEventId, session?.user.id])

  const filtered = useMemo(() => {
    const search = normalizeGuestSearch(query)
    const phoneDigits = /\p{L}/u.test(search) ? '' : search.replace(/\D/g, '')
    return invitations.filter(item => {
      const matchesStatus = filter === 'all' ? item.confirmation !== 'archived' : item.confirmation === filter
      return matchesStatus && (normalizeGuestSearch(item.name).includes(search)
        || (phoneDigits.length > 0 && item.phone.replace(/\D/g, '').includes(phoneDigits)))
    })
  }, [invitations, query, filter])
  const archivedCount = invitations.filter(item => item.confirmation === 'archived').length
  const counts = {
    all: invitations.length - archivedCount,
    pending: invitations.filter(item => item.confirmation === 'pending').length,
    no_response: invitations.filter(item => item.confirmation === 'no_response').length,
    declined: invitations.filter(item => item.confirmation === 'declined').length,
    confirmed: invitations.filter(item => item.confirmation === 'confirmed').length,
    archived: archivedCount,
  }
  const tabs = [{ id: 'guests', label: 'Lista de convidados' }, { id: 'history', label: 'Histórico de cafés', shortLabel: 'Histórico' }, { id: 'agenda', label: 'Roteiro do encontro', shortLabel: 'Roteiro' }]

  function setActiveTab(tab: PertencerTab) {
    setSearchParams(tab === 'guests' ? {} : { tab }, { replace: true })
  }

  function openHistoryAgenda(edition: Event) {
    setError(''); setNotice('')
    setHistoryAgenda(edition)
    setActiveTab('agenda')
  }

  async function updateInvitationStatus(invitation: Invitation, status: Exclude<InvitationStatus, 'absent'>) {
    if (!supabase || !event || !isAdmin) return
    setSavingStatusId(invitation.id); setError(''); setNotice('')
    const { error: updateError } = await supabase.rpc('set_pertencer_invitation_status', {
      p_follow_up_id: invitation.followUpId,
      p_event_id: event.id,
      p_status: status,
    })
    setSavingStatusId(null)
    if (updateError) { setError('Não foi possível atualizar o status do convite.'); return }
    setNotice('Status do convite atualizado.')
    await loadEventAndGuests()
  }

  async function updateCheckin(invitationId: string, attended: boolean) {
    if (!supabase || !isAdmin) return
    setSavingCheckinId(invitationId); setError(''); setNotice('')
    const { error: updateError } = await supabase.rpc('set_pertencer_invitation_attendance', {
      p_invitation_id: invitationId,
      p_attended: attended,
    })
    setSavingCheckinId(null)
    if (updateError) { setError('Não foi possível salvar a presença. Confira se a migration de check-in foi aplicada.'); return }
    setNotice('Presença da edição atualizada.')
    if (activeTab === 'history') await loadHistory()
    else await loadEventAndGuests()
  }

  async function deleteDecision() {
    const decisionId = decisionToDelete?.decision?.id
    if (!supabase || !isAdmin || !decisionId || deletingDecision) return

    setDeletingDecision(true)
    setDecisionDeleteError('')
    setNotice('')
    try {
      const { error: deleteError } = await supabase.rpc('admin_delete_staff_decision', { p_decision_id: decisionId })
      if (deleteError && deleteError.code !== 'P0002') {
        setDecisionDeleteError('Não foi possível excluir a decisão. Verifique sua conexão e tente novamente.')
        return
      }
    } catch {
      setDecisionDeleteError('Não foi possível confirmar a exclusão. Verifique sua conexão e tente novamente.')
      return
    } finally {
      setDeletingDecision(false)
    }

    setDecisionToDelete(null)
    setInvitations(current => current.filter(item => item.decision?.id !== decisionId))
    setNotice('Decisão excluída. O acompanhamento e os convites vinculados foram removidos.')
    await loadEventAndGuests()
  }

  async function saveAgenda() {
    if (!supabase || !agendaEvent || !isAdmin || savingAgenda || loadedAgendaId !== agendaEvent.id) return
    setSavingAgenda(true); setError(''); setNotice('')
    const rows = agendaItems.map((title, index) => ({ event_id: agendaEvent.id, sequence: index + 1, title, volunteer_profile_id: assignments[index + 1] || null }))
    const { error: saveError } = await supabase.from('pertencer_agenda_items').upsert(rows, { onConflict: 'event_id,sequence' })
    if (saveError) { setSavingAgenda(false); setError('Não foi possível salvar as atribuições do roteiro.'); return }
    if (historyAgenda || agendaEvent.closed_at || agendaEvent.event_date < churchDate()) {
      setSavingAgenda(false)
      setNotice('Roteiro atualizado no histórico.')
      return
    }
    const { data: notification, error: notificationError } = await supabase.functions.invoke('notify-pertencer-volunteers', { body: { eventId: agendaEvent.id } })
    setSavingAgenda(false)
    if (!notificationError && notification?.recipients === 0) {
      setNotice('Roteiro salvo. Ainda não há voluntários atribuídos para notificar nesta edição.')
    } else if (notificationError) {
      setNotice('Roteiro salvo. Não foi possível enviar os avisos agora; a equipe pode consultar o Projeto Pertencer no sistema.')
    } else if (!notification?.configured) {
      setNotice('Roteiro salvo. As notificações push precisam ser configuradas no Supabase.')
    } else if (!notification.sent) {
      setNotice('Roteiro salvo. Nenhum voluntário escalado ativou notificações neste dispositivo.')
    } else {
      setNotice(`Roteiro salvo e aviso enviado para ${notification.sent} dispositivo(s).`)
    }
  }

  async function createEvent(eventForm: FormEvent<HTMLFormElement>) {
    eventForm.preventDefault(); setError(''); setNotice('')
    if (!supabase || !isAdmin || creatingEvent || !newEventDate) return
    const historical = newEventDate < churchDate()
    if (activeTab === 'history' && !historical) {
      setError('Escolha uma data anterior a hoje.')
      return
    }
    setCreatingEvent(true)
    const { data, error: createError } = await supabase.from('pertencer_events').insert({
      event_date: newEventDate, event_time: newEventTime || null, title: newEventTitle.trim() || 'Projeto Pertencer',
    }).select(eventFields).single()
    setCreatingEvent(false)
    if (createError || !data) { setError(createError?.code === '23505' ? 'Já existe uma edição nesta data.' : 'Não foi possível cadastrar a edição.'); return }
    setNewEventDate('')
    setNewEventTime('')
    if (historical) {
      openHistoryAgenda(data as Event)
      setNotice('Edição registrada. Preencha o roteiro e salve as atribuições.')
      return
    }
    setEvent(data as Event)
    await loadEventAndGuests()
    setNotice('Edição cadastrada. Os convites pendentes e o roteiro já estão disponíveis.')
  }

  async function closeCurrentEvent() {
    if (!supabase || !isAdmin || !event) return
    setClosingEvent(true); setError(''); setNotice('')
    const { error: closeError } = await supabase.rpc('admin_close_pertencer_event', { p_event_id: event.id })
    setClosingEvent(false)
    if (closeError) { setError('Não foi possível encerrar a edição. Confira se a migration de encerramento foi aplicada.'); return }
    setConfirmCloseEvent(false)
    setNotice('Edição encerrada. Novas decisões serão associadas à próxima edição aberta. Os convidados atuais foram mantidos no histórico.')
    await loadEventAndGuests()
  }

  function startEventEdit() {
    if (!event) return
    setEditEventDate(event.event_date)
    setEditEventTime(event.event_time?.slice(0, 5) ?? '')
    setEditEventTitle(event.title)
    setEventActionError('')
    setEditingEvent(true)
  }

  async function saveEventEdit(eventForm: FormEvent<HTMLFormElement>) {
    eventForm.preventDefault()
    if (!supabase || !isAdmin || !event) return
    setSavingEventEdit(true); setEventActionError('')
    const { error: saveError } = await supabase.rpc('admin_update_pertencer_event', {
      p_event_id: event.id,
      p_event_date: editEventDate,
      p_title: editEventTitle.trim(),
      p_event_time: editEventTime || null,
    })
    setSavingEventEdit(false)
    if (saveError) { setEventActionError(saveError.code === '23505' ? 'Já existe outra edição nessa data.' : 'Não foi possível editar. Confira se a migration está aplicada.'); return }
    setEditingEvent(false)
    await loadEventAndGuests()
    setNotice('Edição atualizada.')
  }

  async function deleteCurrentEvent() {
    if (!supabase || !isAdmin || !event) return
    setDeletingEvent(true); setEventActionError('')
    const { error: deleteError } = await supabase.rpc('admin_delete_pertencer_event', { p_event_id: event.id })
    setDeletingEvent(false)
    if (deleteError) { setEventActionError('Não foi possível excluir a edição. Confira se a migration está aplicada.'); return }
    setConfirmDeleteEvent(false)
    await loadEventAndGuests()
    setNotice('Edição excluída junto com seus convites, presenças e roteiro.')
  }

  async function deleteHistoryEdition() {
    if (!supabase || !isAdmin || !historyEditionToDelete) return
    setDeletingHistoryEdition(true); setHistoryDeleteError('')
    const { error: deleteError } = await supabase.rpc('admin_delete_pertencer_event', { p_event_id: historyEditionToDelete.id })
    setDeletingHistoryEdition(false)
    if (deleteError) { setHistoryDeleteError('Não foi possível excluir a edição. Confira se a migration de controle de edições está aplicada.'); return }
    const deletedTitle = historyEditionToDelete.title
    setHistoryEditionToDelete(null)
    setNotice(`Edição "${deletedTitle}" excluída junto com seus convites, presenças e roteiro.`)
    await loadHistory()
  }
  async function loadDecisionCandidates() {
    if (!supabase || !event || !isAdmin) return
    setDecisionCandidatesLoading(true); setEventActionError('')
    const [decisionsResult, invitationsResult] = await Promise.all([
      supabase.from('decisions').select('id,person_id,decision_type,decided_on,person:people!decisions_person_id_fkey(full_name),follow_up:follow_ups!follow_ups_decision_id_person_id_fkey(id,status)').order('decided_on', { ascending: false }),
      supabase.from('event_invitations').select('person_id').eq('event_id', event.id),
    ])
    if (decisionsResult.error || invitationsResult.error) {
      setEventActionError('Não foi possível carregar as decisões. Verifique as permissões e a conexão.')
      setDecisionCandidates([]); setDecisionCandidatesLoading(false); return
    }
    const normalizeRelation = <T,>(value: T | T[] | null) => Array.isArray(value) ? value[0] ?? null : value
    const invitedPeople = new Set((invitationsResult.data ?? []).map(row => row.person_id))
    const seenPeople = new Set<string>()
    type CandidateFollowUp = { id: string; status: string }
    const rows = decisionsResult.data as unknown as Array<{ id: string; person_id: string; decision_type: string; decided_on: string; person: { full_name: string } | { full_name: string }[] | null; follow_up: CandidateFollowUp | CandidateFollowUp[] | null }>
    const candidates: DecisionCandidate[] = []
    for (const row of rows) {
      if (invitedPeople.has(row.person_id) || seenPeople.has(row.person_id)) continue
      const person = normalizeRelation(row.person)
      const followUp = normalizeRelation(row.follow_up)
      if (!person || !followUp || followUp.status === 'archived') continue
      seenPeople.add(row.person_id)
      candidates.push({ id: row.id, personId: row.person_id, followUpId: followUp.id, name: person.full_name, decision: row.decision_type === 'acceptance' ? 'Aceitação de Jesus' : 'Reconciliação', decisionDate: formatDate(row.decided_on) })
    }
    setDecisionCandidates(candidates)
    setDecisionCandidatesLoading(false)
  }

  async function addDecisionToCurrentEvent(candidate: DecisionCandidate) {
    if (!supabase || !isAdmin || !event) return
    setAddingDecisionId(candidate.id); setEventActionError('')
    const { error: addError } = await supabase.from('event_invitations').insert({ event_id: event.id, person_id: candidate.personId, follow_up_id: candidate.followUpId, attendance: 'pending' })
    setAddingDecisionId(null)
    if (addError) { setEventActionError(addError.code === '23505' ? 'Essa pessoa já está na lista desta edição.' : 'Não foi possível adicionar a decisão. Verifique as permissões do perfil.'); return }
    setDecisionCandidates(current => current.filter(item => item.personId !== candidate.personId))
    await loadEventAndGuests()
    setNotice('Decisão adicionada à edição atual do café.')
  }

  const filteredDecisionCandidates = decisionCandidates.filter(item =>
    `${item.name} ${item.decision}`.toLocaleLowerCase('pt-BR').includes(decisionSearch.toLocaleLowerCase('pt-BR')),
  )

  const eventForm = <form onSubmit={createEvent} className="grid gap-3 rounded-xl border border-[#E5DDCF] bg-[#FBF9F4] p-4 sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end">
    <label className="block text-xs font-medium">Data do café
      <input className="form-input mt-1.5 h-10 text-sm" type="date" required value={newEventDate} onChange={e => setNewEventDate(e.target.value)}/>
    </label>
    <label className="block text-xs font-medium">Horário do café
      <input className="form-input mt-1.5 h-10 text-sm" type="time" value={newEventTime} onChange={e => setNewEventTime(e.target.value)}/>
    </label>
    <label className="block text-xs font-medium">Nome da edição
      <input className="form-input mt-1.5 h-10 text-sm" maxLength={120} required value={newEventTitle} onChange={e => setNewEventTitle(e.target.value)}/>
    </label>
    <button type="submit" disabled={creatingEvent} className="inline-flex h-10 items-center justify-center rounded-lg bg-[#8A6729] px-4 text-sm font-medium text-white disabled:opacity-60">
      {creatingEvent ? 'Salvando…' : activeTab === 'history' ? 'Registrar edição passada' : 'Criar edição'}
    </button>
  </form>

  return <div className="animate-in min-w-0 space-y-3 text-[#161616] max-sm:-mx-2 max-sm:-mt-4 sm:space-y-5">
    {role === 'team' && <div role="status" className="rounded-lg border border-[#E5DDCF] bg-white px-3 py-2 text-xs text-[#34322E]">Acesso de visualização: a equipe pode consultar esta tela, mas não criar nem alterar dados do Projeto Pertencer.</div>}
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
    {notice && <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-900">{notice}</div>}
    <div className="sr-only sm:not-sr-only">
      <PageHeader icon={Coffee} eyebrow="MÓDULO PERTENCER · CONECTADO AO SUPABASE" title="Projeto Pertencer" description="Café de integração e fraternidade."/>
    </div>

    <section aria-label="Próxima edição do Projeto Pertencer" className="rounded-2xl border border-[#EAE3D8] bg-white p-3.5 shadow-[0_2px_8px_rgba(65,46,19,.04)] sm:p-6">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F0E6] px-2.5 py-1 text-xs font-medium text-[#68451E]"><CalendarDays aria-hidden="true" size={13}/>Projeto Pertencer</p>
          <h2 className="mt-2 text-lg font-normal leading-tight sm:text-2xl">
            {event ? <><strong>Próximo Café:</strong> {shortDateFormat.format(new Date(`${event.event_date}T12:00:00Z`))}</> : 'Nenhuma edição futura cadastrada'}
          </h2>
          {event && <p className="mt-1 text-xs leading-snug text-[#68645C] sm:text-sm">{event.title}{event.event_time ? ` · ${event.event_time.slice(0, 5)}` : ''}</p>}
        </div>
        {isAdmin && event && <details className="relative shrink-0">
          <summary aria-label="Ações da edição" title="Ações da edição" className="grid size-9 cursor-pointer list-none place-items-center rounded-lg text-[#68645C] hover:bg-[#F7F2E8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A6729] sm:border sm:border-[#E5DDCF] [&::-webkit-details-marker]:hidden"><MoreVertical aria-hidden="true" size={17}/></summary>
          <div className="absolute right-0 top-full z-20 min-w-48 rounded-xl border border-[#E5DDCF] bg-white p-1.5 shadow-xl">
            <button type="button" onClick={() => { setShowDecisionPicker(true); setDecisionSearch(''); void loadDecisionCandidates() }} className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-medium text-[#6B4F1D] hover:bg-[#F7F2E8]"><Plus size={15}/>Adicionar decisão</button>
            <button type="button" onClick={startEventEdit} className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-[#34322E] hover:bg-[#F7F2E8]"><Pencil size={15}/>Editar edição</button>
            <button type="button" onClick={() => { setEventActionError(''); setConfirmDeleteEvent(true) }} className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-[#9B3B32] hover:bg-[#FFF1EF]"><Trash2 size={15}/>Excluir edição</button>
            <button type="button" onClick={() => { setError(''); setConfirmCloseEvent(true) }} className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-[#9B3B32] hover:bg-[#FFF1EF]"><XCircle size={15}/>Encerrar edição</button>
          </div>
        </details>}
      </div>
      {event && <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-[#F1ECE4] pt-2.5 text-xs text-[#625A50]">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-1.5 rounded-full bg-[#D48A13]"/>Em preparação</span>
        <span className="font-medium text-[#332A20]">{loading ? 'Carregando convidados…' : `${invitations.length} ${invitations.length === 1 ? 'convidado listado' : 'convidados listados'}`}</span>
      </div>}
    </section>

    <section aria-label="Indicadores do próximo café" className="grid grid-cols-3 gap-1.5 sm:gap-3 xl:grid-cols-6">
      <Metric icon={UsersRound} label="Convidados" value={invitations.length} color="border-[#EAE3D8] bg-white text-[#302A23]"/>
      <Metric icon={Clock3} label="Pendentes" value={counts.pending} color="border-[#F0DCB6] bg-[#FFF9EB] text-[#8D5513]"/>
      <Metric icon={MessageCircle} label="Sem resposta" value={counts.no_response} color="border-[#EAE3D8] bg-[#FAF9F7] text-[#4F4840]"/>
      <Metric icon={XCircle} label="Não vêm" value={counts.declined} color="border-[#F2DADB] bg-[#FFF5F5] text-[#9B3436]"/>
      <Metric icon={CheckCircle2} label="Vai comparecer (Confirmados)" value={counts.confirmed} goal={event ? confirmationGoal : undefined}
        color="border-[#D7EAE1] bg-[#F0F9F4] text-[#12604A]" className="col-span-2 sm:col-span-1"/>
      <Metric icon={Archive} label="Arquivados" value={counts.archived} color="border-[#EAE3D8] bg-[#FAF9F7] text-[#4F4840]" className="max-sm:hidden"/>
    </section>

    <PageTabs ariaLabel="Seções do Projeto Pertencer" activeId={activeTab} onChange={tab => { setHistoryAgenda(null); setActiveTab(tab) }} tabs={tabs} compact/>

    {activeTab === 'guests' && <div className="min-w-0 space-y-2.5 sm:space-y-3">
      <label className="relative block min-w-0 sm:max-w-sm">
        <span className="sr-only">Buscar por nome ou contato</span>
        <Search aria-hidden="true" size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[#81796D]"/>
        <input type="search" className="h-9 w-full rounded-xl border border-[#E5DDCF] bg-white pr-3 pl-9 text-control shadow-sm outline-none focus:border-[#C2A35E] sm:h-10 sm:text-sm" value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar por nome ou contato..."/>
      </label>

      <div role="group" aria-label="Filtrar convidados" className="flex min-w-0 gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] sm:gap-2">
        {(['all', ...editableInvitationStatuses] as Filter[]).map(value => <button key={value} type="button" aria-pressed={filter === value}
          aria-label={`${value === 'all' ? 'Todos' : label[value]} (${counts[value]})`} onClick={() => setFilter(value)}
          className={`inline-flex min-h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-control font-medium transition-colors sm:min-h-8 sm:text-xs ${filter === value ? 'border-[#684624] bg-[#684624] text-white' : 'border-[#EAE3D8] bg-white text-[#534D44]'}`}>
          {quickFilterLabels[value]} <span className={`rounded-full px-1.5 ${filter === value ? 'bg-white/15' : 'bg-[#F4F0EA] text-[#59411F]'}`}>{counts[value]}</span>
        </button>)}
      </div>

      <section aria-label="Convidados da edição" className="min-w-0 sm:overflow-hidden sm:rounded-2xl sm:border sm:border-[#E5DDCF] sm:bg-white">
        {filtered.length > 0 && <div className="sm:overflow-x-auto">
          <table role="table" className="w-full text-left text-sm max-sm:block sm:min-w-[560px] sm:border-collapse">
            <thead className="hidden bg-[#F7F2E8] text-xs font-semibold text-[#34322E] sm:table-header-group">
              <tr><th scope="col" className="px-4 py-3">Nome</th><th scope="col" className="px-3 py-3">Status do convite</th><th scope="col" className="px-3 py-3">Check-in</th></tr>
            </thead>
            <tbody role="rowgroup" className="max-sm:grid max-sm:gap-2">
              {filtered.map(item => <tr key={item.id} role="row" className="min-w-0 align-middle max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-2 max-sm:gap-y-1.5 max-sm:rounded-xl max-sm:border max-sm:border-[#EAE3D8] max-sm:bg-white max-sm:p-3 max-sm:shadow-[0_2px_6px_rgba(65,46,19,.035)] sm:border-t sm:border-[#E5DDCF]">
                <td role="cell" className="relative min-w-0 max-sm:col-span-2 max-sm:block max-sm:border-b max-sm:border-[#F1ECE4] max-sm:pb-1.5 sm:px-4 sm:py-3">
                  <div className={isAdmin && item.decision ? 'max-sm:pr-8' : undefined}>
                    <p className="break-words text-xs font-semibold sm:text-sm">{item.name}</p>
                    {item.phone && <p className="mt-0.5 text-xs tabular-nums text-[#68645C]">{formatVisitorPhone(item.phone)}</p>}
                  </div>
                  {isAdmin && item.decision && <button type="button" aria-label={`Excluir decisão de ${item.name}`} title="Excluir decisão"
                    onClick={() => { setDecisionDeleteError(''); setDecisionToDelete(item) }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-medium text-[#9B3B32] hover:bg-[#FFF1EF] max-sm:absolute max-sm:-top-1 max-sm:-right-1 max-sm:size-8 sm:mt-1 sm:min-h-9 sm:px-1">
                    <Trash2 aria-hidden="true" size={14}/><span className="hidden sm:inline">Excluir decisão</span>
                  </button>}
                </td>
                <td role="cell" className="min-w-0 max-sm:block sm:px-3 sm:py-3">
                  <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-[#726A60] sm:hidden">Convite</span>
                  {isAdmin ? <div className="relative sm:max-w-[190px]">
                    <select aria-label={`Status do convite de ${item.name}`} value={item.confirmation} disabled={savingStatusId === item.id}
                      onChange={e => { if (e.target.value !== 'absent') void updateInvitationStatus(item, e.target.value as Exclude<InvitationStatus, 'absent'>) }}
                      className={`h-9 w-full appearance-none truncate rounded-lg border pr-5 pl-2 text-control font-medium disabled:opacity-60 max-sm:min-h-0 sm:text-xs ${tone[item.confirmation]}`}>
                      <option value="absent" disabled>{label.absent} (histórico)</option>
                      {editableInvitationStatuses.map(status => <option key={status} value={status}>{label[status]}</option>)}
                    </select>
                    <ChevronDown aria-hidden="true" size={12} className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[#68645C]"/>
                  </div> : <span className={`block truncate rounded-lg border px-2 py-1 text-xs font-medium sm:inline-flex sm:rounded-full ${tone[item.confirmation]}`}>{label[item.confirmation]}</span>}
                </td>
                <td role="cell" className="min-w-0 max-sm:block sm:px-3 sm:py-3">
                  <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-[#726A60] sm:hidden">Check-in</span>
                  {isAdmin ? <div className="relative sm:max-w-[190px]">
                    <select aria-label={`Check-in de ${item.name}`} value={item.attended ? 'true' : 'false'} disabled={savingCheckinId === item.id}
                      onChange={e => void updateCheckin(item.id, e.target.value === 'true')}
                      className={`h-9 w-full appearance-none truncate rounded-lg border pr-5 pl-2 text-control font-medium disabled:opacity-60 max-sm:min-h-0 sm:text-xs ${item.attended ? 'status-positive' : 'status-neutral'}`}>
                      <option value="true">Compareceu</option><option value="false">Não compareceu</option>
                    </select>
                    <ChevronDown aria-hidden="true" size={12} className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[#68645C]"/>
                  </div> : <span className={`block truncate rounded-lg border px-2 py-1 text-xs font-medium sm:inline-flex sm:rounded-full ${item.attended ? 'status-positive' : 'status-neutral'}`}>{item.attended ? 'Compareceu' : 'Não compareceu'}</span>}
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>}
        {loading ? <p className="px-4 py-6 text-center text-sm text-[#68645C]">Carregando dados...</p> : !filtered.length && <p className="px-4 py-6 text-center text-sm text-[#68645C]">Nenhum convite encontrado para esta edição.</p>}
        <p className="hidden border-t border-[#E5DDCF] bg-[#FBF9F4] px-4 py-3 text-xs text-[#68645C] sm:block">Exibindo {filtered.length} de {filter === 'archived' ? counts.archived : counts.all} convidados</p>
      </section>
    </div>}

    {isAdmin && decisionToDelete?.decision && <DeleteDecisionDialog
      personName={decisionToDelete.name}
      decisionDetails={`${decisionToDelete.decision.label} · ${decisionToDelete.decision.date}`}
      deleting={deletingDecision}
      error={decisionDeleteError}
      onCancel={() => setDecisionToDelete(null)}
      onConfirm={() => void deleteDecision()}
    />}

    {activeTab === 'agenda' && <section className="space-y-5 rounded-2xl border border-[#D9CCB2] bg-white p-4 shadow-[0_3px_14px_rgba(0,0,0,.035)] sm:p-6">
      <header><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#8A6729]"><ClipboardList size={15}/> Roteiro do café</p><h2 className="mt-2 text-xl font-semibold">Programação e voluntários</h2><p className="mt-1 text-sm text-[#68645C]">{agendaEvent ? `${agendaEvent.title} · ${formatDate(agendaEvent.event_date)}${agendaEvent.event_time ? ` · ${agendaEvent.event_time.slice(0, 5)}` : ''}` : 'Cadastre uma edição para definir os responsáveis.'}</p></header>
      {historyAgenda && <button type="button" onClick={() => { setHistoryAgenda(null); setActiveTab('history') }} className="text-sm font-medium text-[#7B571F]">Voltar ao histórico</button>}
      {isAdmin && event && !historyAgenda && <button type="button" onClick={() => setActiveTab('history')} className="text-sm font-medium text-[#7B571F]">Registrar edição passada</button>}
      {!agendaEvent && isAdmin && eventForm}
      {!agendaEvent && !isAdmin && <p className="rounded-xl bg-[#FBF9F4] p-4 text-sm text-[#68645C]">O roteiro estará disponível quando uma edição futura for cadastrada.</p>}
      {agendaEvent && <>
        {agendaError ? <p role="alert" className="text-sm text-red-800">{agendaError}</p> : loadedAgendaId !== agendaEvent.id ? <p role="status" className="text-sm text-[#68645C]">Carregando roteiro e voluntários…</p> : <div className="space-y-2">{agendaItems.map((item, index) => <label key={item} className="grid gap-2 rounded-xl border border-[#E5DDCF] p-3 sm:grid-cols-[48px_minmax(0,1fr)_minmax(200px,.8fr)] sm:items-center"><span className="grid size-9 place-items-center rounded-lg bg-[#F0E6D2] text-sm font-semibold text-[#8A6729]">{String(index + 1).padStart(2, '0')}</span><span className="text-sm font-medium">{item}</span><select aria-label={`Voluntário responsável por ${item}`} disabled={!isAdmin || savingAgenda} className="h-10 rounded-lg border border-[#D9CCB2] bg-white px-3 text-sm disabled:bg-[#F7F2E8]" value={assignments[index + 1] ?? ''} onChange={e => setAssignments(current => ({ ...current, [index + 1]: e.target.value }))}><option value="">{volunteers.length ? 'Selecionar voluntário' : 'Nenhum voluntário cadastrado'}</option>{volunteers.map(volunteer => <option key={volunteer.id} value={volunteer.id}>{volunteer.display_name}</option>)}</select></label>)}</div>}
        {isAdmin && <div className="flex justify-end"><button type="button" onClick={() => void saveAgenda()} disabled={savingAgenda || loadedAgendaId !== agendaEvent.id} className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#8A6729] px-4 text-sm font-medium text-white disabled:opacity-60"><Save size={15}/>{savingAgenda ? 'Salvando…' : 'Salvar roteiro'}</button></div>}
        {!isAdmin && <p className="text-xs text-[#68645C]">Somente administradores podem cadastrar voluntários ou alterar as atribuições.</p>}
      </>}
    </section>}

    {activeTab === 'history' && <section className="space-y-4">{isAdmin && eventForm}{historyError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{historyError}</p>}{historyLoading ? <p role="status" className="rounded-xl border border-[#E5DDCF] bg-white p-6 text-center text-sm text-[#68645C]">Carregando histórico de cafés...</p> : historyEditions.length ? historyEditions.map(edition => <article key={edition.id} className="overflow-hidden rounded-2xl border border-[#D9CCB2] bg-white shadow-[0_3px_14px_rgba(0,0,0,.035)]"><header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5DDCF] bg-[#FBF9F4] px-4 py-3"><div><p className="text-xs font-medium text-[#8A6729]">{edition.title}</p><h2 className="mt-1 font-semibold">Café de {formatDate(edition.event_date)}</h2></div><span className="rounded-full bg-[#F0E6D2] px-3 py-1 text-xs text-[#68645C]">{edition.guests.length} convidado(s)</span><button type="button" onClick={() => openHistoryAgenda(edition)} className="min-h-9 rounded-lg border border-[#D9CCB2] px-3 text-sm font-medium text-[#6B4F1D]">Ver roteiro</button>{isAdmin && <button type="button" aria-label={`Excluir edição ${edition.title}`} title="Excluir edição" onClick={() => { setHistoryDeleteError(''); setHistoryEditionToDelete(edition) }} className="grid size-9 place-items-center rounded-lg text-[#9B3B32] hover:bg-[#FFF1EF]"><Trash2 size={16}/></button>}</header>{edition.guests.length ? <div className="overflow-x-auto"><table className="w-full min-w-[560px] border-collapse text-left text-sm"><thead className="bg-white text-xs font-semibold text-[#34322E]"><tr><th className="px-4 py-3">Convidado</th><th className="px-3 py-3">Status do convite</th><th className="px-3 py-3">Presença</th></tr></thead><tbody>{edition.guests.map(guest => <tr key={guest.id} className="border-t border-[#E5DDCF]"><td className="px-4 py-3"><p className="font-semibold">{guest.name}</p><p className="mt-0.5 text-xs text-[#68645C]">{guest.phone}</p></td><td className="px-3 py-3"><span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${tone[guest.attendance]}`}>{label[guest.attendance]}</span></td><td className="px-3 py-3">{isAdmin ? <select aria-label={`Presença de ${guest.name} em ${edition.title}`} value={guest.attended ? 'true' : 'false'} disabled={savingCheckinId === guest.id} onChange={e => void updateCheckin(guest.id, e.target.value === 'true')} className={`h-9 rounded-lg border px-2 text-xs font-medium ${guest.attended ? 'status-positive' : 'status-negative'} disabled:opacity-60`}><option value="true">Veio</option><option value="false">Não veio</option></select> : guest.attended ? <span className="status-positive inline-flex rounded-full border px-2.5 py-1 text-xs">Veio</span> : <span className="status-negative inline-flex rounded-full border px-2.5 py-1 text-xs">Não veio</span>}</td></tr>)}</tbody></table></div> : <p className="px-4 py-6 text-center text-sm text-[#68645C]">Nenhum convidado foi associado a esta edição.</p>}</article>) : <section className="empty-panel min-h-[260px]"><span className="empty-icon"><ClipboardList size={22}/></span><h2 className="mt-4 text-lg font-semibold">Histórico de cafés</h2><p className="mt-2 max-w-md text-sm leading-6 text-[#68645C]">As edições anteriores aparecerão aqui automaticamente a partir do dia seguinte ao café, com seus convidados e presenças.</p></section>}</section>}
    {confirmCloseEvent && event && <div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4"><section role="alertdialog" aria-modal="true" aria-labelledby="close-event-title" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#F0E6D2] text-[#8A6729]"><CheckCircle2 size={18}/></span><div><h2 id="close-event-title" className="text-lg font-semibold">Encerrar esta edição do café</h2><p className="mt-1 text-sm leading-5 text-[#68645C]">A edição de {formatDate(event.event_date)} sairá da lista atual e ficará no histórico. Os convidados já registrados serão mantidos. Novas decisões serão vinculadas à próxima edição aberta.</p></div></div>{error && <p role="alert" className="status-negative mt-3 rounded-lg border px-3 py-2 text-sm">{error}</p>}<div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" disabled={closingEvent} onClick={() => setConfirmCloseEvent(false)} className="min-h-10 rounded-lg border border-[#E5DDCF] px-4 text-sm font-medium">Cancelar</button><button type="button" disabled={closingEvent} onClick={() => void closeCurrentEvent()} className="min-h-10 rounded-lg bg-[#8A6729] px-4 text-sm font-semibold text-white disabled:opacity-60">{closingEvent ? 'Encerrando...' : 'Confirmar encerramento'}</button></div></section></div>}
    {editingEvent && event && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/45 p-4"><section role="dialog" aria-modal="true" aria-labelledby="edit-event-title" className="my-auto w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[.14em] text-[#8A6729]">Projeto Pertencer</p><h2 id="edit-event-title" className="mt-1 text-lg font-semibold">Editar edição</h2></div><button type="button" aria-label="Fechar edição" onClick={() => setEditingEvent(false)} className="rounded-lg p-2 text-[#68645C]"><X size={17}/></button></div><form onSubmit={saveEventEdit} className="mt-5 space-y-4"><label className="block text-sm font-medium">Data do café<input type="date" required className="form-input mt-1.5 h-10 text-sm" value={editEventDate} onChange={e => setEditEventDate(e.target.value)}/></label><label className="block text-sm font-medium">Horário do café<input type="time" className="form-input mt-1.5 h-10 text-sm" value={editEventTime} onChange={e => setEditEventTime(e.target.value)}/></label><label className="block text-sm font-medium">Nome da edição<input required maxLength={120} className="form-input mt-1.5 h-10 text-sm" value={editEventTitle} onChange={e => setEditEventTitle(e.target.value)}/></label><p className="text-xs leading-5 text-[#68645C]">Os convidados e presenças serão mantidos nesta edição.</p>{eventActionError && <p role="alert" className="status-negative rounded-lg border px-3 py-2 text-sm">{eventActionError}</p>}<div className="flex flex-col-reverse gap-2 border-t border-[#E5DDCF] pt-4 sm:flex-row sm:justify-end"><button type="button" onClick={() => setEditingEvent(false)} className="min-h-10 rounded-lg border border-[#E5DDCF] px-4 text-sm">Cancelar</button><button type="submit" disabled={savingEventEdit} className="min-h-10 rounded-lg bg-[#8A6729] px-4 text-sm font-semibold text-white disabled:opacity-60">{savingEventEdit ? 'Salvando...' : 'Salvar edição'}</button></div></form></section></div>}
    {historyEditionToDelete && isAdmin && <div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4"><section role="alertdialog" aria-modal="true" aria-labelledby="delete-history-edition-title" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#FFF1EF] text-[#9B3B32]"><Trash2 size={18}/></span><div><h2 id="delete-history-edition-title" className="text-lg font-semibold">Excluir edição do histórico?</h2><p className="mt-1 text-sm leading-5 text-[#68645C]">A edição “{historyEditionToDelete.title}” de {formatDate(historyEditionToDelete.event_date)} e seus {historyEditionToDelete.guests.length} convites serão excluídos permanentemente, incluindo presenças e roteiro. Cadastros de pessoas e decisões serão mantidos.</p></div></div>{historyDeleteError && <p role="alert" className="status-negative mt-3 rounded-lg border px-3 py-2 text-sm">{historyDeleteError}</p>}<div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" disabled={deletingHistoryEdition} onClick={() => setHistoryEditionToDelete(null)} className="min-h-10 rounded-lg border border-[#E5DDCF] px-4 text-sm">Cancelar</button><button type="button" disabled={deletingHistoryEdition} onClick={() => void deleteHistoryEdition()} className="min-h-10 rounded-lg bg-[#9B3B32] px-4 text-sm font-semibold text-white disabled:opacity-60">{deletingHistoryEdition ? 'Excluindo...' : 'Confirmar exclusão'}</button></div></section></div>}
    {confirmDeleteEvent && event && <div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4"><section role="alertdialog" aria-modal="true" aria-labelledby="delete-event-title" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#FFF1EF] text-[#9B3B32]"><Trash2 size={18}/></span><div><h2 id="delete-event-title" className="text-lg font-semibold">Excluir esta edição?</h2><p className="mt-1 text-sm leading-5 text-[#68645C]">A edição “{event.title}” e seus convites serão excluídos permanentemente, incluindo presenças e roteiro. Os cadastros de pessoas e decisões serão mantidos.</p></div></div>{eventActionError && <p role="alert" className="status-negative mt-3 rounded-lg border px-3 py-2 text-sm">{eventActionError}</p>}<div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" disabled={deletingEvent} onClick={() => setConfirmDeleteEvent(false)} className="min-h-10 rounded-lg border border-[#E5DDCF] px-4 text-sm">Cancelar</button><button type="button" disabled={deletingEvent} onClick={() => void deleteCurrentEvent()} className="min-h-10 rounded-lg bg-[#9B3B32] px-4 text-sm font-semibold text-white disabled:opacity-60">{deletingEvent ? 'Excluindo...' : 'Confirmar exclusão'}</button></div></section></div>}
    {showDecisionPicker && event && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/45 p-4"><section role="dialog" aria-modal="true" aria-labelledby="add-decision-title" className="my-auto max-h-[90dvh] w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl"><header className="flex items-start justify-between gap-3 border-b border-[#E5DDCF] p-5"><div><p className="text-xs font-semibold uppercase tracking-[.14em] text-[#8A6729]">{event.title}</p><h2 id="add-decision-title" className="mt-1 text-lg font-semibold">Adicionar decisão à edição</h2><p className="mt-1 text-sm text-[#68645C]">Escolha uma decisão já cadastrada para convidar ao café atual.</p></div><button type="button" aria-label="Fechar seleção" onClick={() => setShowDecisionPicker(false)} className="rounded-lg p-2 text-[#68645C]"><X size={17}/></button></header><div className="p-4"><label className="relative block"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#68645C]"/><input aria-label="Buscar decisão por nome" className="form-input h-10 pl-9 text-sm" value={decisionSearch} onChange={e => setDecisionSearch(e.target.value)} placeholder="Buscar pelo nome"/></label>{eventActionError && <p role="alert" className="status-negative mt-3 rounded-lg border px-3 py-2 text-sm">{eventActionError}</p>}<div className="mt-3 max-h-[55dvh] space-y-2 overflow-y-auto">{decisionCandidatesLoading ? <p role="status" className="py-8 text-center text-sm text-[#68645C]">Carregando decisões...</p> : filteredDecisionCandidates.map(candidate => <article key={candidate.id} className="flex flex-col gap-2 rounded-xl border border-[#E5DDCF] p-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="break-words text-sm font-semibold">{candidate.name}</p><p className="mt-0.5 text-xs text-[#68645C]">{candidate.decision} · {candidate.decisionDate}</p></div><button type="button" disabled={addingDecisionId === candidate.id} onClick={() => void addDecisionToCurrentEvent(candidate)} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#8A6729] px-3 text-sm font-medium text-white disabled:opacity-60"><Plus size={14}/>{addingDecisionId === candidate.id ? 'Adicionando...' : 'Adicionar'}</button></article>)}{!decisionCandidatesLoading && filteredDecisionCandidates.length === 0 && <p className="py-8 text-center text-sm text-[#68645C]">Não há outras decisões disponíveis nesta edição.</p>}</div></div><footer className="border-t border-[#E5DDCF] px-4 py-3 text-right"><button type="button" onClick={() => setShowDecisionPicker(false)} className="min-h-10 rounded-lg border border-[#E5DDCF] px-4 text-sm font-medium">Fechar</button></footer></section></div>}
  </div>
}
