import { Pencil, Send, Trash2, UsersRound } from 'lucide-react'

type Props = {
  date: string
  service: string
  published: boolean
  saving: boolean
  onView: () => void
  onEdit?: () => void
  onPublish?: () => void
  onDelete?: () => void
}

export function MobileScheduleCardHeader({ date, service, published, saving, onView, onEdit, onPublish, onDelete }: Props) {
  const serviceDate = new Date(`${date}T12:00:00`)
  const weekday = serviceDate.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')
  const day = date.slice(-2)
  const title = service.replace(/h$/, 'h00')
  const actionClass = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-control font-medium disabled:opacity-60'

  return <header className="px-3 pb-2 pt-3">
    <div className="flex items-center gap-2.5 pb-2.5">
      <time dateTime={date} aria-label={serviceDate.toLocaleDateString('pt-BR', { dateStyle: 'full' })}
        className={`grid size-10 shrink-0 place-content-center rounded-xl text-center uppercase ${published ? 'bg-[#F3EEE3] text-[#765820]' : 'bg-[#FFF2E2] text-[#A7540B]'}`}>
        <span className="text-xs font-medium leading-none">{weekday}</span>
        <span className="text-sm font-semibold leading-none">{day}</span>
      </time>
      <h3 className="min-w-0 flex-1 text-sm font-semibold leading-tight text-[#22201D]">{title}</h3>
      <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold uppercase ${published ? 'status-positive' : 'status-pending'}`}>
        {published ? 'Publicada' : 'Em rascunho'}
      </span>
    </div>
    <div className="flex flex-wrap justify-end gap-1.5 border-t border-[#EEE8DC] pt-1.5">
      {published
        ? <button type="button" aria-label={`Ver equipe de ${service}`} onClick={onView} className={`${actionClass} bg-[#F7F3EB] text-[#765820]`}><UsersRound size={14} aria-hidden="true"/>Ver equipe</button>
        : <>
          {onEdit && <button type="button" aria-label={`Editar escala de ${service}`} disabled={saving} onClick={onEdit} className={`${actionClass} bg-[#F7F3EB] text-[#765820]`}><Pencil size={14} aria-hidden="true"/>Editar</button>}
          {onPublish && <button type="button" aria-label={`Publicar escala de ${service}`} disabled={saving} onClick={onPublish} className={`${actionClass} bg-[#765820] text-white`}><Send size={14} aria-hidden="true"/>Publicar</button>}
        </>}
      {onDelete && <button type="button" aria-label={`Excluir escala de ${service} em ${serviceDate.toLocaleDateString('pt-BR')}`} disabled={saving} onClick={onDelete} className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#FFF2EF] text-[#9B3B32] disabled:opacity-60"><Trash2 size={15} aria-hidden="true"/></button>}
    </div>
  </header>
}
