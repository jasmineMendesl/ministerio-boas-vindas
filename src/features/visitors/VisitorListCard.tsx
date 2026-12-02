import { Eye, MessageCircle, MessageSquare, Pencil, Phone, Trash2, UserRound } from 'lucide-react'
import { formatVisitorPhone, type VisitorPerson, type VisitorVisit } from './visitor-data'

const churchTimeZone = 'America/Sao_Paulo'
const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: churchTimeZone })
const timeFormat = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: churchTimeZone })
const actionClass = 'grid size-8 shrink-0 place-items-center rounded-md transition-colors hover:bg-[#F4EBDC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A6729]'
export const visitorListColumns = 'sm:grid-cols-[minmax(140px,1.5fr)_minmax(95px,1fr)_minmax(86px,.9fr)_minmax(110px,1fr)_140px]'

function latestConsent(visits: VisitorVisit[]) {
  return visits.reduce<VisitorVisit | undefined>((latest, visit) => {
    if (!latest) return visit
    const difference = Date.parse(visit.registeredAt) - Date.parse(latest.registeredAt)
    return difference > 0 || (difference === 0 && visit.id > latest.id) ? visit : latest
  }, undefined)?.contactConsent === true
}

export function VisitorListCard({ person, visit, onDetails, onNote, onEdit, onDelete }: {
  person: VisitorPerson; visit?: VisitorVisit; onDetails: () => void; onNote: () => void; onEdit?: () => void; onDelete?: () => void
}) {
  const { fullName, phoneNormalized } = person
  const phone = formatVisitorPhone(phoneNormalized)
  const sentAt = visit ? new Date(visit.registeredAt) : null
  const serviceDate = visit?.visitedOn ? new Date(`${visit.visitedOn}T12:00:00Z`) : sentAt
  const canOpenWhatsApp = /^\+[1-9][0-9]{7,14}$/.test(phoneNormalized) && latestConsent(person.visits)

  return <article aria-label={fullName} className={`grid min-w-0 grid-cols-2 items-center gap-2 rounded-2xl border border-[#EAE3D8] bg-white p-3 shadow-[0_2px_6px_rgba(65,46,19,.04)] sm:gap-1.5 sm:rounded-none sm:border-0 sm:border-t sm:border-[#F1ECE4] sm:py-2.5 sm:shadow-none ${visitorListColumns}`}>
    <div className="col-span-2 flex min-w-0 items-start gap-2.5 border-b border-[#F1ECE4] pb-2.5 sm:col-span-1 sm:items-center sm:border-0 sm:pb-0">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full border border-[#EAE3D8] bg-[#FAF6EE] text-[#684624] sm:size-8 sm:rounded-lg"><UserRound size={17}/></span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
          <h3 className="break-words text-sm font-semibold sm:text-xs">{fullName}</h3>
          {visit && <span className="rounded-md border border-[#EFE8DD] bg-[#FAF6EE] px-1.5 py-0.5 text-xs leading-tight text-[#684624] sm:max-w-full sm:truncate sm:border-0 sm:bg-transparent sm:px-0 sm:text-[10px]">
            {visit.source === 'qr' ? 'Cadastro antigo por QR Code' : 'Cadastro da equipe'}
          </span>}
        </div>
        <p className="mt-1 flex items-center gap-1 text-xs text-[#534D44] sm:hidden"><Phone aria-hidden="true" size={12} className="shrink-0 text-[#00765A]"/>{phone}</p>
      </div>
      {canOpenWhatsApp && <a href={`https://wa.me/${phoneNormalized.slice(1)}`} target="_blank" rel="noreferrer"
        aria-label={`Abrir WhatsApp de ${fullName}`} className="grid size-8 shrink-0 place-items-center rounded-full bg-[#EAFBF3] text-[#00765A] hover:bg-[#D8F4E7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00765A] sm:hidden"><MessageCircle aria-hidden="true" size={15}/></a>}
    </div>

    <span className="hidden text-xs text-[#6B4F1D] sm:block">{phone}</span>
    <div className="min-w-0 rounded-xl bg-[#FAF9F7] px-2.5 py-2 sm:bg-transparent sm:p-0">
      <span className="block text-xs font-medium uppercase tracking-wide text-[#726A60] sm:sr-only">Culto registrado</span>
      <p className="text-xs font-medium leading-snug sm:text-xs">{serviceDate ? dateFormat.format(serviceDate) : '—'}</p>
    </div>
    <div className="min-w-0 rounded-xl bg-[#FAF9F7] px-2.5 py-2 sm:bg-transparent sm:p-0">
      <span className="block text-xs font-medium uppercase tracking-wide text-[#726A60] sm:sr-only">Data e envio</span>
      <p className="text-xs leading-snug sm:text-xs">{sentAt ? <>
        <span className="whitespace-nowrap sm:block">{timeFormat.format(sentAt)}</span><span className="sm:hidden"> · </span><span className="text-[#625A50]">{dateFormat.format(sentAt)}</span>
      </> : '—'}</p>
    </div>

    <div className="col-span-2 flex items-center justify-between gap-1 pt-1 sm:col-span-1 sm:justify-center sm:pt-0">
      <span className="text-xs text-[#726A60] sm:hidden">Ações da equipe</span>
      <div className="flex items-center gap-0.5">
        <button type="button" aria-label={`Ver detalhes de ${fullName}`} title="Ver detalhes e pedido de oração" onClick={onDetails} className={`${actionClass} text-[#684624]`}><Eye aria-hidden="true" size={15}/></button>
        <button type="button" aria-label={`Adicionar informação para ${fullName}`} title="Adicionar informação" onClick={onNote} className={`${actionClass} text-[#534D44]`}><MessageSquare aria-hidden="true" size={14}/></button>
        {onEdit && <button type="button" aria-label={`Editar visitante ${fullName}`} title="Editar visitante" onClick={onEdit} className={`${actionClass} text-[#534D44]`}><Pencil aria-hidden="true" size={14}/></button>}
        {onDelete && <button type="button" aria-label={`Excluir visitante ${fullName}`} title="Excluir visitante" onClick={onDelete} className={`${actionClass} text-[#AC3A44] hover:bg-[#FCE8E6]`}><Trash2 aria-hidden="true" size={14}/></button>}
      </div>
    </div>
  </article>
}
