import { useEffect, useState } from 'react'
import { Bookmark, CalendarDays, ChartNoAxesCombined, ClipboardList, Coffee, HeartHandshake, Plus, UsersRound, type LucideIcon } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { PageHeader } from '../../components/PageHeader'
import { useAuth } from '../../app/AuthProvider'
import { supabase } from '../../lib/supabase'
import { churchDate } from '../../lib/church-date'
import { getServiceDay } from '../../lib/service-day'
import { ScheduleReadingConfirmation } from '../schedule/ScheduleReadingConfirmation'

type Stats = { visitorsThisMonth: number; decisionsThisMonth: number; awaitingContact: number; invitations: number; nextEvent: string; sundayVisitors: number; thursdayVisitors: number; sundayAcceptances: number; thursdayAcceptances: number; comparisonYear: number }
type GiftReportDay = { service_date: string; gifts_delivered: number }
type VisitorMetrics = { gifts: number | null; registrations: number | null }
const emptyStats: Stats = { visitorsThisMonth: 0, decisionsThisMonth: 0, awaitingContact: 0, invitations: 0, nextEvent: '', sundayVisitors: 0, thursdayVisitors: 0, sundayAcceptances: 0, thursdayAcceptances: 0, comparisonYear: new Date().getFullYear() }
const scheduleRoleNames: Record<string, string> = { portaria: 'Portaria', seat_direction: 'Direcionamento de assentos', leader: 'Líder', support: 'Apoio', media: 'Mídia', opening_prayer: 'Oração inicial', male_welcoming: 'Acolhimento masculino', female_welcoming: 'Acolhimento feminino', equipment_check: 'Conferência de placas e cavaletes', app_closing: 'Fechamento no aplicativo', confession_prayer: 'Oração de Confissão', reconciliation_word: 'Palavra de reconciliação', closing_prayer: 'Oração Final' }
const scheduleCardClassName = 'block rounded-2xl border border-[#D9CCB2] bg-[linear-gradient(110deg,#fff_0%,#FBF9F4_55%,#F0E6D2_100%)] p-4 shadow-[0_3px_12px_rgba(0,0,0,.035)] transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A6729] focus-visible:ring-offset-2 sm:p-5'
type PertencerScheduleState = { status: 'loading' | 'empty' | 'error' } | { status: 'ready'; title: string; date: string; roles: { sequence: number; title: string }[] }
function localDateInput() { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}` }

function SummaryCard({ icon: Icon, title, value, subtitle }: { icon: typeof UsersRound; title: string; value: number | string; subtitle: string }) {
  return <article className="rounded-2xl border border-[#E5DDCF] bg-white p-4 shadow-[0_3px_12px_rgba(0,0,0,.035)]"><span className="grid size-9 place-items-center rounded-lg bg-[#F0E6D2] text-[#8A6729]"><Icon size={18}/></span><p className="mt-3 text-xs text-[#68645C]">{title}</p><p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p><p className="mt-1 text-xs text-[#68645C]">{subtitle}</p></article>
}

function MetricCard({ icon: Icon, label, value, helper }: { icon: LucideIcon; label: string; value: string | number; helper: string }) {
  return <article className="flex min-w-0 items-center gap-3 rounded-xl border border-[#E5DDCF] bg-white px-3 py-3.5 shadow-[0_2px_7px_rgba(0,0,0,.025)] sm:gap-3.5 sm:px-4"><div className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#F0E6D2] text-[#8A6729]"><Icon size={17} strokeWidth={1.8}/></div><div className="min-w-0"><p className="truncate text-xs text-[#68645C]">{label}</p><p className="mt-0.5 text-xl font-semibold leading-6 tracking-tight text-[#161616]">{value}</p><p className="mt-0.5 truncate text-xs text-[#68645C]">{helper}</p></div></article>
}

async function loadGiftReportDays(client: NonNullable<typeof supabase>): Promise<GiftReportDay[] | null> {
  const pageSize = 500
  const reports: GiftReportDay[] = []
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from('visitor_service_gift_reports')
      .select('service_date,gifts_delivered').order('id').range(offset, offset + pageSize - 1)
    if (error) return null
    const page = data ?? []
    reports.push(...page)
    if (page.length < pageSize) return reports
  }
}

export function DashboardPage() {
  const { session, displayName } = useAuth()
  const navigate = useNavigate()
  const { state } = useLocation()
  const [stats, setStats] = useState(emptyStats)
  const [visitorMetrics, setVisitorMetrics] = useState<VisitorMetrics | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [personalAssignments, setPersonalAssignments] = useState<{ id: string; date: string; service: string; roles: string[]; published: boolean }[]>([])
  const [pendingGiftClosures, setPendingGiftClosures] = useState<string[]>([])
  const [personalScheduleError, setPersonalScheduleError] = useState(false)
  const [pertencerSchedule, setPertencerSchedule] = useState<PertencerScheduleState>({ status: 'loading' })

  useEffect(() => {
    let active = true
    async function load() {
      setVisitorMetrics(null)
      if (!supabase || !session?.user.id) { setError('Entre com uma conta autorizada para consultar o painel.'); setLoading(false); setPertencerSchedule({ status: 'error' }); return }
      setLoading(true); setError('')
      setPertencerSchedule({ status: 'loading' })
      const now = new Date()
      const dateOnly = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
      const firstDay = dateOnly(new Date(now.getFullYear(), now.getMonth(), 1))
      const today = dateOnly(now)
      const comparisonYear = now.getFullYear()
      const yearStart = `${comparisonYear}-01-01`
      const nextYearStart = `${comparisonYear + 1}-01-01`
      const [giftReportDays, visitorRegistrations, decisions, followUps, event, acceptanceDays] = await Promise.all([
        loadGiftReportDays(supabase),
        supabase.from('visitors').select('id', { count: 'exact', head: true }),
        supabase.from('decisions').select('id', { count: 'exact', head: true }).gte('decided_on', firstDay),
        supabase.from('follow_ups').select('id', { count: 'exact', head: true }).eq('status', 'awaiting_first_contact'),
        supabase.from('pertencer_events').select('id,event_date,title').gte('event_date', churchDate(now)).is('closed_at', null).order('event_date', { ascending: true }).limit(1),
        supabase.from('decisions').select('decided_on').eq('decision_type', 'acceptance').gte('decided_on', yearStart).lt('decided_on', nextYearStart),
      ])
      if (!active) return
      setVisitorMetrics({
        gifts: giftReportDays?.reduce((total, report) => total + report.gifts_delivered, 0) ?? null,
        registrations: visitorRegistrations.error ? null : visitorRegistrations.count ?? 0,
      })
      const upcoming = event.data?.[0]
      const [assignmentsResult, agendaResult] = await Promise.all([
        supabase.from('ministry_schedule_assignments').select('schedule_id,ministry_role').eq('volunteer_profile_id', session.user.id),
        upcoming ? supabase.from('pertencer_agenda_items').select('sequence,title').eq('event_id', upcoming.id).eq('volunteer_profile_id', session.user.id).order('sequence') : null,
      ])
      if (!active) return
      if (event.error || agendaResult?.error) setPertencerSchedule({ status: 'error' })
      else if (upcoming) setPertencerSchedule({ status: 'ready', title: upcoming.title, date: upcoming.event_date, roles: agendaResult?.data ?? [] })
      else setPertencerSchedule({ status: 'empty' })
      if (assignmentsResult.error) { setPersonalScheduleError(true); setPersonalAssignments([]); setPendingGiftClosures([]) }
      else {
        setPersonalScheduleError(false)
        const assignments = assignmentsResult.data ?? []
        const scheduleIds = [...new Set(assignments.map(item => item.schedule_id))]
        if (scheduleIds.length) {
          const scheduleResult = await supabase.from('ministry_schedules').select('id,service_date,service_label,published_at').in('id', scheduleIds).gte('service_date', today).order('service_date')
          if (scheduleResult.error) { setPersonalScheduleError(true); setPersonalAssignments([]); setPendingGiftClosures([]) }
          else {
            const schedules = scheduleResult.data ?? []
            const firstSchedule = schedules[0]
            const assignmentRoles = (scheduleId: string) => assignments.filter(item => item.schedule_id === scheduleId).map(item => item.ministry_role)
            setPersonalAssignments(firstSchedule ? [{ id: firstSchedule.id, date: firstSchedule.service_date, service: firstSchedule.service_label, roles: assignmentRoles(firstSchedule.id), published: Boolean(firstSchedule.published_at) }] : [])
            const assignedToday = schedules.filter(schedule => schedule.service_date === today).map(schedule => ({ service: schedule.service_label, roles: assignmentRoles(schedule.id) }))
            const leaderServices = assignedToday.filter(item => item.roles.includes('leader')).map(item => item.service)
            if (leaderServices.length) {
              const reports = await supabase.from('visitor_service_gift_reports').select('service_label').eq('service_date', today).in('service_label', leaderServices)
              setPendingGiftClosures(reports.error ? [] : leaderServices.filter(service => !reports.data?.some(report => report.service_label === service)))
            } else setPendingGiftClosures([])
          }
        } else { setPersonalAssignments([]); setPendingGiftClosures([]) }
      }
      const failed = giftReportDays === null || decisions.error || followUps.error || event.error || acceptanceDays.error
      if (failed) { setError('Não foi possível carregar todos os indicadores. Verifique a conexão e as permissões.'); setStats(emptyStats) }
      else {
        let invitations = 0
        if (upcoming) {
          const result = await supabase.from('event_invitations').select('id', { count: 'exact', head: true }).eq('event_id', upcoming.id)
          if (result.error) { setError('Indicadores carregados parcialmente: não foi possível contar os convites.'); }
          else invitations = result.count ?? 0
        }
        if (!active) return
        const annualGiftReports = (giftReportDays ?? []).filter(report => report.service_date >= yearStart && report.service_date < nextYearStart)
        setStats({
          visitorsThisMonth: annualGiftReports.filter(row => row.service_date >= firstDay && row.service_date <= today).reduce((total, row) => total + row.gifts_delivered, 0),
          decisionsThisMonth: decisions.count ?? 0,
          awaitingContact: followUps.count ?? 0,
          invitations,
          nextEvent: upcoming?.event_date ?? '',
          sundayVisitors: annualGiftReports.filter(row => getServiceDay(row.service_date) === 'sunday').reduce((total, row) => total + row.gifts_delivered, 0),
          thursdayVisitors: annualGiftReports.filter(row => getServiceDay(row.service_date) === 'thursday').reduce((total, row) => total + row.gifts_delivered, 0),
          sundayAcceptances: (acceptanceDays.data ?? []).filter(row => getServiceDay(row.decided_on) === 'sunday').length,
          thursdayAcceptances: (acceptanceDays.data ?? []).filter(row => getServiceDay(row.decided_on) === 'thursday').length,
          comparisonYear,
        })
      }
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [session?.user.id])

  const fillRate = visitorMetrics?.gifts != null && visitorMetrics.registrations != null
    ? `${visitorMetrics.gifts > 0 ? Math.round((visitorMetrics.registrations / visitorMetrics.gifts) * 100) : 0}%`
    : '—'
  const nextAssignment = personalAssignments[0]
  const viewerId = session?.user.id

  return <div className="animate-in space-y-5 text-[#161616]">
    <PageHeader icon={ChartNoAxesCombined} eyebrow="VISÃO GERAL · DADOS DO SUPABASE" title={`Bom dia, ${displayName ?? 'equipe'}`} description="Acolhimento e acompanhamento da comunidade." actions={
      <>
        <Button type="button" className="bg-[#8A6729] hover:bg-[#6B4F1D]" onClick={() => navigate('/visitantes?cadastro=1')}><Plus size={15}/> Cadastrar Visitante</Button>
        <Button type="button" variant="outline" onClick={() => navigate('/decisoes/nova')}><HeartHandshake size={16}/> Registrar nova decisão</Button>
      </>
    }/>
    {state?.decisionRegistered === true && <p role="status" className="status-positive rounded-lg border px-3 py-2 text-sm">Decisão registrada e pendência de primeiro contato criada.</p>}
    <div className="grid gap-3 lg:grid-cols-2">
      <article className={scheduleCardClassName}>
        <Link to={nextAssignment ? `/escala?schedule=${encodeURIComponent(nextAssignment.id)}` : '/escala'} aria-label="Minha próxima escala" className="flex items-start gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A6729] focus-visible:ring-offset-2">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#8A6729] text-white"><CalendarDays size={19}/></span>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#8A6729]">Minha próxima escala</p>
            {personalScheduleError ? <p className="mt-1 text-sm text-[#68645C]">A escala estará disponível após a configuração do banco de dados.</p> : nextAssignment ? <>
              <p className="mt-1 font-semibold capitalize">{new Date(`${nextAssignment.date}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })} · {nextAssignment.service}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {nextAssignment.roles.map((assignedRole, index) => <span key={`${assignedRole}-${index}`} className="rounded-full bg-white px-3 py-1 text-xs font-medium text-[#34322E]">{scheduleRoleNames[assignedRole] ?? assignedRole}</span>)}
              </div>
              <p className="mt-2 text-xs font-medium text-[#6B4F1D]">Abrir escala</p>
            </> : <p className="mt-1 text-sm text-[#68645C]">Você ainda não está escalado para um próximo culto.</p>}
          </div>
        </Link>
        {nextAssignment?.published && viewerId && <div className="mt-3 sm:pl-[52px]">
          <ScheduleReadingConfirmation key={`${viewerId}:${nextAssignment.id}`} scheduleId={nextAssignment.id} kind="service" volunteers={[{ id: viewerId, name: displayName ?? 'Você' }]} viewerId={viewerId} isAdmin={false} compact/>
        </div>}
      </article>
      <Link to="/pertencer?tab=agenda" aria-label="Escala do Projeto Pertencer" className={scheduleCardClassName}>
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#8A6729] text-white"><Coffee size={19}/></span>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#8A6729]">Escala do Projeto Pertencer</p>
            {pertencerSchedule.status === 'ready' ? <>
              <p className="mt-1 font-semibold">{pertencerSchedule.title} · {new Date(`${pertencerSchedule.date}T12:00:00`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })}</p>
              {pertencerSchedule.roles.length ? <ul aria-label="Minhas funções no próximo café" className="mt-2 flex flex-wrap gap-2">
                {pertencerSchedule.roles.map(role => <li key={role.sequence} className="rounded-full bg-white px-3 py-1 text-xs font-medium text-[#34322E]">{role.title}</li>)}
              </ul> : <p className="mt-1 text-sm text-[#68645C]">Você não tem funções atribuídas neste café.</p>}
            </> : <p className="mt-1 text-sm text-[#68645C]">
              {pertencerSchedule.status === 'loading' ? 'Carregando escala…'
                : pertencerSchedule.status === 'error' ? 'Não foi possível carregar a escala.'
                  : 'Nenhuma edição futura cadastrada.'}
            </p>}
            <p className="mt-2 text-xs font-medium text-[#6B4F1D]">Ver roteiro e equipe</p>
          </div>
        </div>
      </Link>
    </div>
    {pendingGiftClosures.length > 0 && <section aria-label="Ações da escala de hoje" className="flex flex-col gap-2 rounded-2xl border border-[#E5DDCF] bg-white p-4 sm:flex-row sm:flex-wrap sm:items-center">{pendingGiftClosures.map(service => <button key={service} type="button" onClick={() => navigate(`/visitantes?tab=gifts&register=1&date=${encodeURIComponent(localDateInput())}&service=${encodeURIComponent(service)}`)} className="inline-flex min-h-10 items-center rounded-lg border border-[#E8C49B] bg-[#FFF2E4] px-3 py-2 text-left text-sm font-medium text-[#8A4B16]">Alerta: faça o fechamento de mimos · {service}</button>)}</section>}
    {error && <p role="alert" className="status-pending rounded-lg border px-3 py-2 text-sm">{error}</p>}
    {loading && <p role="status" className="text-xs text-[#68645C]">Carregando indicadores…</p>}
    <section aria-label="Indicadores do ministério" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <SummaryCard icon={UsersRound} title="Visitantes neste mês" value={stats.visitorsThisMonth} subtitle="Contados pelos mimos entregues"/>
      <SummaryCard icon={HeartHandshake} title="Decisões neste mês" value={stats.decisionsThisMonth} subtitle="Aceitações e reconciliações"/>
      <SummaryCard icon={CalendarDays} title="Aguardando primeiro contato" value={stats.awaitingContact} subtitle="Pendências de acompanhamento"/>
      <SummaryCard icon={Coffee} title="Convidados na próxima edição" value={stats.invitations} subtitle={stats.nextEvent ? `Edição em ${new Date(`${stats.nextEvent}T12:00:00`).toLocaleDateString('pt-BR')}` : 'Nenhuma edição futura cadastrada'}/>
    </section>
    <section aria-label="Indicadores de visitantes" className="grid gap-2.5 sm:grid-cols-3">
      <MetricCard icon={Bookmark} label="Mimos reportados" value={visitorMetrics?.gifts ?? '—'} helper="Soma dos fechamentos de culto"/>
      <MetricCard icon={ClipboardList} label="Cadastros de visitantes" value={visitorMetrics?.registrations ?? '—'} helper="Registros de visita"/>
      <MetricCard icon={UsersRound} label="Taxa de Preenchimento" value={fillRate} helper="Cadastros ÷ mimos entregues"/>
      {visitorMetrics?.registrations === null && <p role="alert" className="text-xs text-[#68645C] sm:col-span-3">Não foi possível consultar o total de cadastros de visitantes.</p>}
    </section>
    {!loading && !error && <section aria-label="Comparativo de visitas e aceitações por culto" className="space-y-3 rounded-2xl border border-[#E5DDCF] bg-white p-4 shadow-[0_3px_12px_rgba(0,0,0,.035)] sm:p-5"><div><h2 className="text-base font-semibold">Domingo x Quinta-feira</h2><p className="mt-1 text-xs text-[#68645C]">Comparativo de visitas e aceitações em {stats.comparisonYear}. Domingo soma os cultos das 10h e 18h.</p></div><div className="grid gap-3 sm:grid-cols-2"><article className="rounded-xl border border-[#E5DDCF] bg-[#FBF9F4] p-4"><h3 className="font-semibold">Domingo</h3><div className="mt-3 grid grid-cols-2 gap-3"><div><p className="text-xs text-[#68645C]">Visitantes</p><p className="mt-1 text-2xl font-semibold">{stats.sundayVisitors}</p></div><div><p className="text-xs text-[#68645C]">Aceitações</p><p className="mt-1 text-2xl font-semibold">{stats.sundayAcceptances}</p></div></div></article><article className="rounded-xl border border-[#E5DDCF] bg-[#FBF9F4] p-4"><h3 className="font-semibold">Quinta-feira · 19h15</h3><div className="mt-3 grid grid-cols-2 gap-3"><div><p className="text-xs text-[#68645C]">Visitantes</p><p className="mt-1 text-2xl font-semibold">{stats.thursdayVisitors}</p></div><div><p className="text-xs text-[#68645C]">Aceitações</p><p className="mt-1 text-2xl font-semibold">{stats.thursdayAcceptances}</p></div></div></article></div></section>}
    {!loading && !error && <p className="text-xs text-[#68645C]">Indicadores consultados com sua conta e filtrados pelas permissões do perfil.</p>}
  </div>
}
