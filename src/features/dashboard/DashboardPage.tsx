import { useEffect, useState } from 'react'
import { Bookmark, CalendarDays, ChartNoAxesCombined, ClipboardList, Coffee, HeartHandshake, Plus, UsersRound, type LucideIcon } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { PageHeader } from '../../components/PageHeader'
import { useAuth } from '../../app/AuthProvider'
import { supabase } from '../../lib/supabase'
import { churchDate } from '../../lib/church-date'
import { getServiceDay } from '../../lib/service-day'
import { useMobileLayout } from '../../lib/use-mobile-layout'
import { DashboardScheduleList } from './DashboardScheduleList'
import { MobileDashboardOverview, type DashboardEvent, type GiftReportDay } from './MobileDashboardOverview'

type Stats = { visitorsThisMonth: number; decisionsThisMonth: number; awaitingContact: number; invitations: number; nextEvent: string; sundayVisitors: number; thursdayVisitors: number; sundayAcceptances: number; thursdayAcceptances: number; comparisonYear: number }
type VisitorMetrics = { gifts: number | null; registrations: number | null }
const emptyStats: Stats = { visitorsThisMonth: 0, decisionsThisMonth: 0, awaitingContact: 0, invitations: 0, nextEvent: '', sundayVisitors: 0, thursdayVisitors: 0, sundayAcceptances: 0, thursdayAcceptances: 0, comparisonYear: new Date().getFullYear() }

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
  const isMobile = useMobileLayout()
  const [stats, setStats] = useState(emptyStats)
  const [visitorMetrics, setVisitorMetrics] = useState<VisitorMetrics | null>(null)
  const [giftReports, setGiftReports] = useState<GiftReportDay[] | null>(null)
  const [dashboardEvent, setDashboardEvent] = useState<DashboardEvent | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      setVisitorMetrics(null)
      setGiftReports(null)
      setDashboardEvent(null)
      if (!supabase || !session?.user.id) { setError('Entre com uma conta autorizada para consultar o painel.'); setLoading(false); return }
      setLoading(true); setError('')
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
      setGiftReports(giftReportDays)
      setVisitorMetrics({
        gifts: giftReportDays?.reduce((total, report) => total + report.gifts_delivered, 0) ?? null,
        registrations: visitorRegistrations.error ? null : visitorRegistrations.count ?? 0,
      })
      const upcoming = event.data?.[0]
      const invitationsResult = upcoming ? await supabase.from('event_invitations')
        .select('id', { count: 'exact', head: true }).eq('event_id', upcoming.id) : null
      if (!active) return
      const invitations = invitationsResult?.error ? null : invitationsResult?.count ?? 0
      if (upcoming) setDashboardEvent({ title: upcoming.title, date: upcoming.event_date, invitations })
      const failed = giftReportDays === null || decisions.error || followUps.error || event.error || acceptanceDays.error
      if (failed) { setError('Não foi possível carregar todos os indicadores. Verifique a conexão e as permissões.'); setStats(emptyStats) }
      else {
        if (invitationsResult?.error) setError('Indicadores carregados parcialmente: não foi possível contar os convites.')
        if (!active) return
        const annualGiftReports = (giftReportDays ?? []).filter(report => report.service_date >= yearStart && report.service_date < nextYearStart)
        setStats({
          visitorsThisMonth: annualGiftReports.filter(row => row.service_date >= firstDay && row.service_date <= today).reduce((total, row) => total + row.gifts_delivered, 0),
          decisionsThisMonth: decisions.count ?? 0,
          awaitingContact: followUps.count ?? 0,
          invitations: invitations ?? 0,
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
  const viewerId = session?.user.id

  return <div className="animate-in flex flex-col gap-3 text-[#161616] sm:gap-5">
    <div className="max-sm:order-last max-sm:[&_header]:border-0 max-sm:[&_header]:pb-0 max-sm:[&_header>div:first-child]:sr-only">
    <PageHeader icon={ChartNoAxesCombined} eyebrow="VISÃO GERAL · DADOS DO SUPABASE" title={`Bom dia, ${displayName ?? 'equipe'}`} description="Acolhimento e acompanhamento da comunidade." actions={
      <>
        <Button type="button" className="bg-[#8A6729] hover:bg-[#6B4F1D]" onClick={() => navigate('/visitantes?cadastro=1')}><Plus size={15}/> Cadastrar Visitante</Button>
        <Button type="button" variant="outline" onClick={() => navigate('/decisoes/nova')}><HeartHandshake size={16}/> Registrar nova decisão</Button>
      </>
    }/>
    </div>
    {state?.decisionRegistered === true && <p role="status" className="status-positive rounded-lg border px-3 py-2 text-sm">Decisão registrada e pendência de primeiro contato criada.</p>}
    <DashboardScheduleList viewerId={viewerId}/>
    {isMobile && <MobileDashboardOverview userId={viewerId} giftReports={giftReports} event={dashboardEvent}/>}
    {error && <p role="alert" className="status-pending rounded-lg border px-3 py-2 text-sm">{error}</p>}
    {!isMobile && <>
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
    </>}
  </div>
}
