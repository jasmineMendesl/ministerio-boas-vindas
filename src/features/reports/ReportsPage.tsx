import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, Check, ClipboardList, Star, UsersRound, X, type LucideIcon } from 'lucide-react'
import { useAuth } from '../../app/AuthProvider'
import { MonthNavigator } from '../../components/MonthNavigator'
import { PageHeader } from '../../components/PageHeader'
import { churchDate } from '../../lib/church-date'
import { supabase } from '../../lib/supabase'
import { scheduleRoleLabels } from '../schedule/schedule-roles'
import { MobileAttendanceList, type VolunteerReport } from './MobileAttendanceList'

type ScheduleRow = { id: string; service_date: string }
type AssignmentRow = { schedule_id: string; volunteer_profile_id: string; ministry_role: string }
type AttendanceRow = { schedule_id: string; volunteer_profile_id: string; was_absent: boolean }
type ProfileRow = { id: string; display_name: string }

const attendancePercent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 })
const metricStyles = {
  neutral: { card: 'border-[#EAE3D8] bg-white', text: 'text-[#332A20]', icon: 'border-[#F3E7CD] bg-[#FFFAEE] text-[#886225]' },
  positive: { card: 'border-[#BFE8D6] bg-[#F0F9F4]', text: 'text-[#007357]', icon: 'border-[#D2F4E4] bg-[#D2F4E4] text-[#007357]' },
  negative: { card: 'border-[#F2D8DC] bg-[#FFF5F6]', text: 'text-[#A53749]', icon: 'border-[#FCE7EB] bg-[#FCE7EB] text-[#A53749]' },
}

function lastDayOfMonth(month: string) {
  const date = new Date(`${month}-01T12:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + 1, 0)
  return date.getUTCDate()
}

function AttendanceMetric({ label, value, detail, tone, icon: Icon }: {
  label: string; value: number | null; detail: string; tone: keyof typeof metricStyles; icon: LucideIcon
}) {
  const style = metricStyles[tone]
  return <article className={`${style.card} ${style.text} flex min-h-28 min-w-0 flex-col justify-between gap-2 rounded-2xl border p-3 shadow-[0_2px_6px_rgba(65,46,19,.035)] sm:p-4`}>
    <div className="flex min-w-0 items-start justify-between gap-1">
      <h3 className="max-w-32 text-xs font-medium leading-tight sm:text-sm">{label}</h3>
      <span aria-hidden="true" className={`${style.icon} grid size-7 shrink-0 place-items-center rounded-xl border`}><Icon size={15}/></span>
    </div>
    <div>
      <p className={`text-2xl font-bold leading-none tracking-tight ${tone === 'positive' ? 'text-[#007357]' : 'text-[#211C18]'}`}>{value ?? '—'}</p>
      <p className="mt-1.5 text-xs leading-snug">{value === null ? '—' : detail}</p>
    </div>
  </article>
}

export function ReportsPage() {
  const { role } = useAuth()
  const [month, setMonth] = useState(() => churchDate().slice(0, 7))
  const [report, setReport] = useState<{ rows: VolunteerReport[]; scheduleCount: number }>({ rows: [], scheduleCount: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const client = supabase
    if (role !== 'admin') return
    if (!client) {
      setError('Supabase não está configurado.')
      setLoading(false)
      return
    }
    let active = true

    async function load(client: NonNullable<typeof supabase>) {
      setLoading(true)
      setError('')
      const startDate = `${month}-01`
      const endDate = `${month}-${String(lastDayOfMonth(month)).padStart(2, '0')}`
      const { data: scheduleData, error: scheduleError } = await client
        .from('ministry_schedules')
        .select('id,service_date')
        .gte('service_date', startDate)
        .lte('service_date', endDate)
      if (!active) return

      if (scheduleError) {
        setError('Não foi possível carregar as escalas deste mês.')
        setReport({ rows: [], scheduleCount: 0 })
        setLoading(false)
        return
      }

      const schedules = (scheduleData ?? []) as ScheduleRow[]
      if (!schedules.length) {
        setReport({ rows: [], scheduleCount: 0 })
        setLoading(false)
        return
      }
      const scheduleIds = schedules.map(schedule => schedule.id)
      const [assignmentResult, attendanceResult, profileResult] = await Promise.all([
        client.from('ministry_schedule_assignments').select('schedule_id,volunteer_profile_id,ministry_role').in('schedule_id', scheduleIds),
        client.from('ministry_schedule_attendance').select('schedule_id,volunteer_profile_id,was_absent').in('schedule_id', scheduleIds),
        client.from('profiles').select('id,display_name'),
      ])
      if (!active) return

      if (assignmentResult.error || attendanceResult.error || profileResult.error) {
        setError('Não foi possível carregar presenças e faltas. Confira se a migration de presença está aplicada e se o perfil tem acesso de administrador.')
        setReport({ rows: [], scheduleCount: 0 })
        setLoading(false)
        return
      }

      const assignments = (assignmentResult.data ?? []) as AssignmentRow[]
      const attendance = (attendanceResult.data ?? []) as AttendanceRow[]
      const profiles = (profileResult.data ?? []) as ProfileRow[]
      const names = new Map(profiles.map(profile => [profile.id, profile.display_name]))
      const attendanceByPersonAndSchedule = new Map(
        attendance.map(item => [`${item.schedule_id}:${item.volunteer_profile_id}`, item.was_absent]),
      )
      const countedAssignments = new Set<string>()
      const reportByVolunteer = new Map<string, VolunteerReport>()
      for (const assignment of assignments) {
        const volunteer = reportByVolunteer.get(assignment.volunteer_profile_id) ?? {
          id: assignment.volunteer_profile_id,
          name: names.get(assignment.volunteer_profile_id) ?? 'Voluntário sem perfil ativo',
          roles: new Set<string>(),
          services: 0,
          presences: 0,
          absences: 0,
        }
        if (assignment.ministry_role) volunteer.roles.add(scheduleRoleLabels.get(assignment.ministry_role) ?? assignment.ministry_role)
        const key = `${assignment.schedule_id}:${assignment.volunteer_profile_id}`
        if (!countedAssignments.has(key)) {
          countedAssignments.add(key)
          volunteer.services += 1
          if (attendanceByPersonAndSchedule.get(key) === true) volunteer.absences += 1
          else volunteer.presences += 1
        }
        reportByVolunteer.set(assignment.volunteer_profile_id, volunteer)
      }

      setReport({ rows: [...reportByVolunteer.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')), scheduleCount: schedules.length })
      setLoading(false)
    }
    void load(client)
    return () => { active = false }
  }, [month, role])

  const { rows, scheduleCount } = report
  const totals = useMemo(() => rows.reduce((result, row) => ({
    volunteers: result.volunteers + 1,
    assignments: result.assignments + row.services,
    presences: result.presences + row.presences,
    absences: result.absences + row.absences,
  }), { volunteers: 0, assignments: 0, presences: 0, absences: 0 }), [rows])
  const summaryAvailable = !loading && !error
  const attendanceRate = summaryAvailable && totals.assignments > 0 ? totals.presences / totals.assignments : null
  const attendanceLabel = attendanceRate === null ? '—' : attendancePercent.format(attendanceRate)
  const absenceLabel = totals.absences === 1 ? '1 ausência registrada' : `${totals.absences} ausências registradas`
  const assignmentLabel = totals.assignments === 1 ? '1 convocação' : `${totals.assignments} convocações`

  if (role !== 'admin') return null

  return <div className="animate-in space-y-5">
    <PageHeader icon={ClipboardList} eyebrow="MINISTÉRIO DE BOAS-VINDAS" title="Relatório de presença" description="Acompanhe presenças e faltas da equipe por mês."/>

    <MonthNavigator label="Mês do relatório" value={month} onChange={setMonth} className="sm:max-w-md"/>

    {error && <p role="alert" className="status-negative rounded-lg border px-3 py-2 text-sm">{error}</p>}

    <section aria-label="Resumo mensal" className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
      <article className="col-span-full space-y-2 rounded-2xl border border-[#F1D993] bg-[#FFFDF5] p-3 shadow-[0_2px_6px_rgba(65,46,19,.035)] sm:p-4">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-[#D2F4E4] text-[#007357]"><Star size={14} fill="currentColor"/></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-xs font-medium uppercase tracking-wide text-[#625A50]">Assiduidade geral</h2>
            <p className="text-sm font-semibold leading-tight">{attendanceRate === null ? 'Presença no mês' : `${attendanceLabel} de presença no mês`}</p>
          </div>
          <p className="shrink-0 text-lg font-bold text-[#007357]">{attendanceLabel}</p>
        </div>
        {attendanceRate === null ? <div aria-hidden="true" className="h-2 rounded-full bg-[#EAE7DF]"/> :
          <div role="progressbar" aria-label="Percentual de presença" aria-valuenow={attendanceRate * 100} aria-valuetext={attendanceLabel}
            className="h-2 overflow-hidden rounded-full bg-[#EAE7DF]">
            <div className="h-full rounded-full bg-[#07996C]" style={{ width: `${attendanceRate * 100}%` }}/>
          </div>}
        <p className="text-xs leading-snug text-[#625A50]">
          {loading ? 'Carregando presenças…' : error ? 'Resumo indisponível.' : totals.assignments === 0 ? 'Nenhuma convocação no período.'
            : `${totals.absences === 0 ? 'Nenhuma ausência registrada' : absenceLabel} em ${assignmentLabel}.`}
        </p>
      </article>
      <AttendanceMetric label="Voluntários escalados" value={summaryAvailable ? totals.volunteers : null} detail="Equipe no período" tone="neutral" icon={UsersRound}/>
      <AttendanceMetric label="Presenças" value={summaryAvailable ? totals.presences : null} detail={attendanceRate === null ? 'Sem convocações' : `${attendanceLabel} de adesão`} tone="positive" icon={Check}/>
      <AttendanceMetric label="Faltas" value={summaryAvailable ? totals.absences : null} detail={totals.absences ? 'Ausências registradas' : 'Nenhuma ausência'} tone="negative" icon={X}/>
      <AttendanceMetric label="Escalas no mês" value={summaryAvailable ? scheduleCount : null} detail="Turnos no período" tone="neutral" icon={CalendarDays}/>
    </section>

    <section aria-labelledby="attendance-team-title" className="min-w-0 space-y-3 sm:space-y-0 sm:overflow-hidden sm:rounded-2xl sm:border sm:border-[#E5DDCF] sm:bg-white sm:shadow-[0_3px_12px_rgba(0,0,0,.035)]">
      <header className="sm:border-b sm:border-[#EEE8DC] sm:bg-[#FBF9F4] sm:px-5 sm:py-4">
        <h2 id="attendance-team-title" className="text-lg font-semibold">Presenças e faltas por voluntário</h2>
        <p className="mt-1 hidden text-xs text-[#68645C] sm:block">Cada pessoa conta uma vez por culto, mesmo que tenha mais de uma função.</p>
      </header>

      {loading ? <p role="status" className="px-4 py-8 text-center text-sm text-[#68645C]">Carregando relatório...</p>
        : !rows.length ? <p className="px-4 py-8 text-center text-sm text-[#68645C]">Nenhum voluntário foi escalado neste mês.</p>
        : <>
          <MobileAttendanceList rows={rows}/>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead className="bg-white text-xs text-[#68645C]">
                <tr>
                  <th scope="col" className="px-5 py-3 font-medium">Voluntário</th>
                  <th scope="col" className="px-4 py-3 text-center font-medium">Cultos escalados</th>
                  <th scope="col" className="px-4 py-3 text-center font-medium">Presenças</th>
                  <th scope="col" className="px-4 py-3 text-center font-medium">Faltas</th>
                </tr>
              </thead>
              <tbody>{rows.map(person => <tr key={person.id} className="border-t border-[#EEE8DC]">
                <td className="px-5 py-3 font-medium">{person.name}</td>
                <td className="px-4 py-3 text-center">{person.services}</td>
                <td className="px-4 py-3 text-center"><span className="status-positive inline-flex min-w-9 justify-center rounded-full border px-2 py-1 text-xs font-semibold">{person.presences}</span></td>
                <td className="px-4 py-3 text-center"><span className={person.absences ? 'status-negative inline-flex min-w-9 justify-center rounded-full border px-2 py-1 text-xs font-semibold' : 'inline-flex min-w-9 justify-center rounded-full border border-[#E5DDCF] bg-[#F8F8F5] px-2 py-1 text-xs font-semibold text-[#68645C]'}>{person.absences}</span></td>
              </tr>)}</tbody>
            </table>
          </div>
        </>}
    </section>
  </div>
}
