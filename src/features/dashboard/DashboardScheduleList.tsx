import { useEffect, useState } from 'react'
import { CalendarDays, CalendarPlus, ChevronRight, Coffee } from 'lucide-react'
import { Link } from 'react-router-dom'
import { churchDate } from '../../lib/church-date'
import { supabase } from '../../lib/supabase'
import { ScheduleReadingConfirmation, type ScheduleKind } from '../schedule/ScheduleReadingConfirmation'

type Schedule = { id: string; kind: ScheduleKind; date: string; time: string | null }
type WeeklyAssignment = { ministry_role: string; schedule: { id: string; service_date: string; service_label: string; published_at: string | null } }
type Event = { id: string; event_date: string; event_time: string | null }
type PertencerAssignment = { event: Event }
type ScheduleResult = { viewerId: string; schedules: Schedule[]; hasError: boolean; giftClosures: string[] }

const scheduleTypes = {
  service: { label: 'Escala semanal', icon: CalendarDays, route: '/escala?schedule=' },
  extra: { label: 'Escala extra', icon: CalendarPlus, route: '/escala?tab=extra&schedule=' },
  pertencer: { label: 'Projeto Pertencer', icon: Coffee, route: '/pertencer?tab=agenda&event=' },
} as const
const weeklyTimes: Record<string, string> = { 'Domingo às 10h': '10:00', 'Domingo às 18h': '18:00', 'Quinta às 19h15': '19:15' }
const weekdayFormat = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' })

async function allRows<T>(fetchPage: (start: number, end: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[] | null> {
  const pageSize = 500
  const rows: T[] = []
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await fetchPage(start, start + pageSize - 1)
    if (error) return null
    const page = (data ?? []) as T[]
    rows.push(...page)
    if (page.length < pageSize) return rows
  }
}

async function loadSchedules(client: NonNullable<typeof supabase>, viewerId: string) {
  const today = churchDate()
  const [weekly, extras, editions] = await Promise.all([
    allRows<WeeklyAssignment>((start, end) => client.from('ministry_schedule_assignments')
      .select('ministry_role,schedule:ministry_schedules!inner(id,service_date,service_label,published_at)')
      .eq('volunteer_profile_id', viewerId).gte('schedule.service_date', today).order('id').range(start, end)),
    allRows<Event>((start, end) => client.from('ministry_extra_schedules')
      .select('id,event_date,event_time').contains('member_ids', [viewerId]).gte('event_date', today).order('id').range(start, end)),
    allRows<PertencerAssignment>((start, end) => client.from('pertencer_agenda_items')
      .select('event:pertencer_events!inner(id,event_date,event_time)')
      .eq('volunteer_profile_id', viewerId).gte('event.event_date', today).is('event.closed_at', null).order('id').range(start, end)),
  ])
  const schedules = new Map<string, Schedule>()
  for (const { schedule } of weekly ?? []) {
    if (!schedule.published_at) continue
    schedules.set(`service:${schedule.id}`, {
      id: schedule.id, kind: 'service', date: schedule.service_date, time: weeklyTimes[schedule.service_label] ?? null,
    })
  }
  for (const extra of extras ?? []) {
    schedules.set(`extra:${extra.id}`, { id: extra.id, kind: 'extra', date: extra.event_date, time: extra.event_time })
  }
  for (const { event } of editions ?? []) {
    schedules.set(`pertencer:${event.id}`, { id: event.id, kind: 'pertencer', date: event.event_date, time: event.event_time })
  }

  const leaderServices = [...new Set((weekly ?? [])
    .filter(({ ministry_role, schedule }) => ministry_role === 'leader' && schedule.service_date === today)
    .map(({ schedule }) => schedule.service_label))]
  const reports = leaderServices.length ? await client.from('visitor_service_gift_reports')
    .select('service_label').eq('service_date', today).in('service_label', leaderServices) : null

  return {
    viewerId,
    schedules: [...schedules.values()].sort((a, b) => a.date.localeCompare(b.date)
      || (a.time ?? '99:99').slice(0, 5).localeCompare((b.time ?? '99:99').slice(0, 5))
      || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id)),
    hasError: weekly === null || extras === null || editions === null,
    giftClosures: reports?.error ? [] : leaderServices.filter(service => !reports?.data?.some(report => report.service_label === service)),
  }
}

function ScheduleCard({ schedule, viewerId }: { schedule: Schedule; viewerId: string }) {
  const { label, icon: Icon, route } = scheduleTypes[schedule.kind]
  const weekday = weekdayFormat.format(new Date(`${schedule.date}T12:00:00Z`))
  const date = `${weekday.charAt(0).toLocaleUpperCase('pt-BR')}${weekday.slice(1)}, ${schedule.date.slice(8, 10)}/${schedule.date.slice(5, 7)}`
  const time = schedule.time
  const hour = time ? `${time.slice(0, 2)}h${time.slice(3, 5) === '00' ? '' : time.slice(3, 5)}` : 'Horário a definir'

  return <article className="space-y-2 rounded-xl border border-[#E5DDCF] bg-[#FBF9F4] px-3 py-2.5 shadow-[0_2px_6px_rgba(65,46,19,.04)]">
    <Link to={route + encodeURIComponent(schedule.id)} aria-label={`Ver detalhes de ${label} · ${date} · ${hour}`} className="flex min-h-10 items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A6729]">
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#F0E6D2] text-[#8A6729]"><Icon size={17}/></span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium uppercase sm:text-[11px] text-[#795822]">{label}</span>
        <span className="block text-sm font-semibold">{date} · {hour}</span>
      </span>
      <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-[#8A6729]"/>
    </Link>
    <ScheduleReadingConfirmation scheduleId={schedule.id} kind={schedule.kind} viewerId={viewerId} isAdmin={false}
      volunteers={[{ id: viewerId, name: 'Você' }]} compact/>
  </article>
}

export function DashboardScheduleList({ viewerId }: { viewerId?: string }) {
  const [result, setResult] = useState<ScheduleResult | null>(null)
  useEffect(() => {
    const client = supabase
    if (!client || !viewerId) return
    let active = true
    void loadSchedules(client, viewerId).then(data => {
      if (active) setResult(data)
    }).catch(() => {
      if (active) setResult({ viewerId, schedules: [], giftClosures: [], hasError: true })
    })
    return () => { active = false }
  }, [viewerId])

  if (!viewerId) return null
  if (result?.viewerId !== viewerId) return <p role="status" className="text-xs text-[#68645C]">Carregando suas escalas…</p>

  return <>
    <section aria-label="Minhas próximas escalas" className="space-y-2">
      {result.schedules.map(schedule => <ScheduleCard key={`${viewerId}:${schedule.kind}:${schedule.id}`} schedule={schedule} viewerId={viewerId}/>)}
      {result.hasError ? <p role="alert" className="text-sm text-[#9B3B32]">Não foi possível carregar todas as suas escalas.</p>
        : !result.schedules.length && <p className="text-sm text-[#68645C]">Você não está escalado esta semana.</p>}
    </section>
    {result.giftClosures.length > 0 && <section aria-label="Ações da escala de hoje" className="flex flex-wrap gap-2 rounded-xl border border-[#E5DDCF] bg-white p-3">
      {result.giftClosures.map(service => <Link key={service} to={`/visitantes?tab=gifts&register=1&date=${churchDate()}&service=${encodeURIComponent(service)}`} className="inline-flex min-h-10 items-center rounded-lg border border-[#E8C49B] bg-[#FFF2E4] px-3 py-2 text-sm font-medium text-[#8A4B16]">Alerta: faça o fechamento de mimos · {service}</Link>)}
    </section>}
  </>
}
