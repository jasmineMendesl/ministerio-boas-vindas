import type { ReactNode } from 'react'
import { BellRing, Pencil, UsersRound } from 'lucide-react'
import { ScheduleReadingConfirmation } from './ScheduleReadingConfirmation'
import { groupScheduleTeam, ScheduleTeam } from './ScheduleTeam'
import { additionalScheduleObservation, scheduleDressCode } from './schedule-observation'

type Props = {
  schedule: {
    id: string
    service_date: string
    service_label: string
    published_at: string | null
    special_observation: string | null
    assignments: { id: string; volunteer_profile_id: string; ministry_role: string; volunteer?: { display_name: string } }[]
  }
  viewerId?: string
  isAdmin: boolean
  saving: boolean
  onNotify: () => void
  onEdit: () => void
  onPublish: () => void
}

export function MobileScheduleDetails({ schedule, viewerId, isAdmin, saving, onNotify, onEdit, onPublish }: Props) {
  const volunteers = groupScheduleTeam(schedule.assignments)
  const leaders = schedule.assignments.filter(item => item.ministry_role === 'leader' && item.volunteer)
    .map(item => item.volunteer?.display_name).join(', ')
  const date = new Date(`${schedule.service_date}T12:00:00`)
  const observation = additionalScheduleObservation(schedule.special_observation)

  function renderLayout(controls: ReactNode, confirmedIds: ReadonlySet<string> | null) {
    const confirmedCount = confirmedIds && isAdmin
      ? volunteers.filter(volunteer => confirmedIds.has(volunteer.id)).length
      : null

    return <>
      <section className="space-y-3 rounded-2xl bg-[#F0EBE1] p-4" aria-label="Resumo do culto">
        <div className="flex items-start gap-3">
          <time dateTime={schedule.service_date} className="grid size-12 shrink-0 place-content-center rounded-lg bg-[#FFFEFC] text-center leading-none text-[#765820]">
            <span className="text-lg font-semibold leading-none">{date.getDate().toString().padStart(2, '0')}</span>
            <span className="mt-0.5 text-xs uppercase">{date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</span>
          </time>
          <h1 className="min-w-0 flex-1 self-center text-base font-semibold leading-tight">{schedule.service_label.replace(/^Quinta(?= )/, 'Quinta-feira')}</h1>
          <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${schedule.published_at ? 'status-positive' : 'status-pending'}`}>
            <span aria-hidden="true" className="size-1.5 rounded-full bg-current"/>{schedule.published_at ? 'Publicada' : 'Rascunho'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#514A3D]">
          <span className="inline-flex items-center gap-1.5"><UsersRound size={14} aria-hidden="true"/>
            {confirmedCount === null
              ? `${volunteers.length} ${volunteers.length === 1 ? 'voluntário escalado' : 'voluntários escalados'}`
              : `${confirmedCount}/${volunteers.length} ${volunteers.length === 1 ? 'voluntário confirmado' : 'voluntários confirmados'}`}
          </span>
          {leaders && <span>Líder: {leaders}</span>}
        </div>
        {confirmedCount !== null && volunteers.length > 0 && <progress aria-label="Confirmações de leitura da equipe" value={confirmedCount} max={volunteers.length} className="block h-2 w-full accent-[#2F6B53]"/>}
        {controls && <section aria-label="Confirmação de leitura" className="space-y-1">{controls}</section>}
      </section>

      <ScheduleTeam volunteers={volunteers} confirmedIds={confirmedIds} viewerId={viewerId} isAdmin={isAdmin}/>

      <details className="rounded-xl border border-[#E5DDCF] bg-[#FFFEFC] px-3 py-2 text-sm">
        <summary className="cursor-pointer font-medium text-[#765820]">Observação desta escala</summary>
        <p className="mt-2 text-[#514A3D]">{scheduleDressCode}</p>
        {observation && <p className="mt-2 whitespace-pre-wrap break-words text-[#514A3D]">{observation}</p>}
      </details>

      {isAdmin && <div className="grid gap-2">
        {volunteers.length > 0 && <button type="button" disabled={saving} onClick={schedule.published_at ? onNotify : onPublish} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#765820] px-3 text-control font-semibold text-white disabled:opacity-60">
          <BellRing size={16} aria-hidden="true"/>{schedule.published_at ? 'Notificar toda a equipe do culto' : 'Publicar escala'}
        </button>}
        <button type="button" disabled={saving} onClick={onEdit} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#F0EBE1] px-3 text-control font-semibold text-[#5F491E] disabled:opacity-60">
          <Pencil size={16} aria-hidden="true"/>Editar escala deste culto
        </button>
      </div>}
    </>
  }

  return <article className="space-y-3">
    {schedule.published_at && viewerId
      ? <ScheduleReadingConfirmation key={schedule.id} scheduleId={schedule.id} kind="service" volunteers={volunteers} viewerId={viewerId} isAdmin={isAdmin} compact renderLayout={renderLayout}/>
      : renderLayout(null, null)}
  </article>
}
