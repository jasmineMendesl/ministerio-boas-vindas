import { useEffect, useState } from 'react'
import { ArrowRight, ClipboardList, Coffee, Gift, HeartHandshake, Lightbulb, PieChart, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { MonthNavigator } from '../../components/MonthNavigator'
import { formatCalendarMonth, shiftCalendarMonth } from '../../lib/calendar-month'
import { churchDate } from '../../lib/church-date'
import { getServiceDay } from '../../lib/service-day'
import { supabase } from '../../lib/supabase'

export type GiftReportDay = { service_date: string; gifts_delivered: number }
export type DashboardEvent = { title: string; date: string; invitations: number | null }
type MonthlyCounts = { registrations: number | null; decisions: number | null; sundayAcceptances: number | null; thursdayAcceptances: number | null }

const panel = 'rounded-2xl border border-[#EAE3D8] bg-white shadow-[0_2px_8px_rgba(65,46,19,.05)]'
const percentage = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 })

function datesForService(firstDay: string, end: string, service: 'sunday' | 'thursday') {
  const date = new Date(`${firstDay}T12:00:00Z`)
  const days = []
  for (let day = firstDay; day < end; day = date.toISOString().slice(0, 10)) {
    if (getServiceDay(day) === service) days.push(day)
    date.setUTCDate(date.getUTCDate() + 1)
  }
  return days
}

function MonthlyMetric({ label, value, icon: Icon, tone, ratio, detail }: {
  label: string; value: number | string | null; icon: LucideIcon; tone: string; ratio?: number; detail?: string
}) {
  return <article className={`${panel} flex min-h-22 min-w-0 flex-col justify-between p-3`}>
    <div className="flex items-start justify-between gap-1">
      <h3 className="min-w-0 text-xs font-medium leading-tight text-[#534D44]">{label}</h3>
      <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-lg ${tone}`}><Icon size={14}/></span>
    </div>
    <div className="mt-2">
      <div className="flex flex-wrap items-baseline gap-x-1.5">
        <p className="text-2xl font-bold leading-none tracking-tight">{value ?? '—'}</p>
        {detail && <span className="whitespace-nowrap rounded bg-[#FFF0CF] px-1 text-xs font-semibold text-[#84561F]">{detail}</span>}
      </div>
      {ratio !== undefined && <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#F0EEEB]" aria-hidden="true">
        <div className="h-full rounded-full bg-[#8A6729]" style={{ width: `${Math.min(ratio * 100, 100)}%` }}/>
      </div>}
    </div>
  </article>
}

function ServiceFlow({ label, gifts, acceptances, total, color }: {
  label: string; gifts: number | null; acceptances: number | null; total: number | null; color: string
}) {
  const share = gifts !== null && total ? gifts / total : null
  return <article className="rounded-xl border border-[#EEEAE4] bg-[#FAF9F7] p-2.5">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold"><span aria-hidden="true" className="size-1.5 rounded-full" style={{ backgroundColor: color }}/>{label}</h3>
      {share !== null && <span className="rounded-full bg-[#F0ECE4] px-1.5 text-xs font-medium text-[#614725]">{percentage.format(share)} do fluxo</span>}
    </div>
    <dl className="mt-2 grid grid-cols-2 gap-2">
      <div><dt className="text-xs text-[#70695F]">Visitantes</dt><dd className="text-sm font-semibold">{gifts ?? '—'}</dd></div>
      <div><dt className="text-xs text-[#70695F]">Aceitações</dt><dd className="text-sm font-semibold">{acceptances ?? '—'}</dd></div>
    </dl>
    {share !== null && <div aria-hidden="true" className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#E8E3DE]">
      <div className="h-full rounded-full" style={{ width: `${share * 100}%`, backgroundColor: color }}/>
    </div>}
  </article>
}

export function MobileDashboardOverview({ userId, giftReports, event }: {
  userId: string | undefined; giftReports: GiftReportDay[] | null; event: DashboardEvent | null
}) {
  const currentMonth = churchDate().slice(0, 7)
  const [month, setMonth] = useState(currentMonth)
  const [counts, setCounts] = useState<{ month: string; userId: string; data: MonthlyCounts } | null>(null)
  const firstDay = `${month}-01`
  const end = `${shiftCalendarMonth(month, 1)}-01`

  useEffect(() => {
    const client = supabase
    if (!client || !userId) return
    const controller = new AbortController()
    const { signal } = controller
    const countAcceptances = (service: 'sunday' | 'thursday') => client.from('decisions').select('id', { count: 'exact', head: true })
      .eq('decision_type', 'acceptance').in('decided_on', datesForService(firstDay, end, service)).abortSignal(signal)
    void Promise.all([
      client.from('visitors').select('id', { count: 'exact', head: true }).gte('visited_on', firstDay).lt('visited_on', end).abortSignal(signal),
      client.from('decisions').select('id', { count: 'exact', head: true }).gte('decided_on', firstDay).lt('decided_on', end).abortSignal(signal),
      countAcceptances('sunday'),
      countAcceptances('thursday'),
    ]).then(([registrations, decisions, sunday, thursday]) => {
      if (signal.aborted) return
      setCounts({ month, userId, data: {
        registrations: registrations.error ? null : registrations.count ?? 0,
        decisions: decisions.error ? null : decisions.count ?? 0,
        sundayAcceptances: sunday.error ? null : sunday.count ?? 0,
        thursdayAcceptances: thursday.error ? null : thursday.count ?? 0,
      } })
    })
    return () => controller.abort()
  }, [end, firstDay, month, userId])

  const monthly = counts?.month === month && counts.userId === userId ? counts.data : null
  const reports = giftReports?.filter(report => report.service_date >= firstDay && report.service_date < end)
  const gifts = reports?.reduce((total, row) => total + row.gifts_delivered, 0) ?? null
  const giftsFor = (service: 'sunday' | 'thursday') => reports?.reduce((total, row) =>
    getServiceDay(row.service_date) === service ? total + row.gifts_delivered : total, 0) ?? null
  const sunday = giftsFor('sunday')
  const thursday = giftsFor('thursday')
  const flowTotal = sunday !== null && thursday !== null ? sunday + thursday : null
  const dominantShare = flowTotal && sunday !== null && thursday !== null && sunday !== thursday ? Math.max(sunday, thursday) / flowTotal : null
  const registrations = monthly?.registrations ?? null
  const conversion = gifts !== null && registrations !== null
    ? (gifts > 0 ? registrations / gifts : 0) : undefined
  const selectedMonth = formatCalendarMonth(month)

  return <div className="min-w-0 space-y-3 sm:hidden">
    <MonthNavigator label="Mês dos indicadores" value={month} onChange={setMonth} max={currentMonth}/>

    <section aria-label="Indicadores mensais" className="grid grid-cols-2 gap-2">
      <MonthlyMetric label="Mimos entregues" value={gifts} icon={Gift} tone="bg-[#F4EFE5] text-[#795522]"/>
      <MonthlyMetric label="Cadastros de visitantes" value={registrations} icon={ClipboardList} tone="bg-[#FFF3D8] text-[#985421]"/>
      <MonthlyMetric label="Taxa de conversão" value={conversion !== undefined ? percentage.format(conversion) : null} icon={PieChart} tone="bg-[#FFF0DF] text-[#A5441D]"
        ratio={conversion} detail={gifts && registrations !== null ? `${registrations} de ${gifts}` : undefined}/>
      <MonthlyMetric label="Decisões no mês" value={monthly?.decisions ?? null} icon={HeartHandshake} tone="bg-[#FDEDEF] text-[#A33850]"/>
    </section>

    <section aria-label="Comparativo mensal por culto" className={`${panel} space-y-2.5 p-3`}>
      <div>
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-lg font-semibold leading-tight">Comparativo mensal (Domingo x Quinta)</h2>
          <span className="shrink-0 rounded-xl bg-[#F3F0EB] px-2 py-1 text-xs capitalize text-[#62574B]">{selectedMonth}</span>
        </div>
      </div>
      <ServiceFlow label="Domingo (10h e 18h)" gifts={sunday} acceptances={monthly?.sundayAcceptances ?? null} total={flowTotal} color="#87622B"/>
      <ServiceFlow label="Quinta-feira (19h15)" gifts={thursday} acceptances={monthly?.thursdayAcceptances ?? null} total={flowTotal} color="#B55708"/>
      {dominantShare !== null && sunday !== null && thursday !== null && <p className="flex items-center gap-1.5 rounded-lg border border-[#F0E6D3] bg-[#FCF9F2] p-2 text-xs text-[#62574B]">
        <Lightbulb aria-hidden="true" size={14} className="shrink-0 text-[#87622B]"/>
        <span><strong>{sunday > thursday ? 'Domingo' : 'Quinta-feira'}</strong> concentrou <strong>{percentage.format(dominantShare)}</strong> das recepções nestes cultos.</span>
      </p>}
    </section>

    <Link to="/pertencer" className={`${panel} flex min-w-0 items-center gap-2.5 p-3`}>
      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-xl bg-[#FFF0DF] text-[#A5441D]"><Coffee size={17}/></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          <h2 className="text-xs font-semibold">Projeto Pertencer</h2>
          {event && <span className="rounded bg-[#F3F0EB] px-1 text-xs text-[#62574B]">{event.title}</span>}
        </div>
        <p className="text-xs text-[#62574B]">{event
          ? <>{event.invitations != null && <><strong>{event.invitations} {event.invitations === 1 ? 'convidado' : 'convidados'}</strong> na </>}{event.invitations == null ? 'Próxima edição' : 'próxima edição'} ({event.date.slice(8, 10)}/{event.date.slice(5, 7)})</>
          : 'Consulte as próximas edições e os convidados.'}</p>
      </div>
      <ArrowRight aria-hidden="true" size={15} className="shrink-0 text-[#62574B]"/>
    </Link>
  </div>
}
