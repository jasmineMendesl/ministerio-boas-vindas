import { CheckCircle2, Clock } from 'lucide-react'
import { scheduleRoleLabels } from './schedule-roles'

type Assignment = {
  volunteer_profile_id: string
  ministry_role: string
  volunteer?: { display_name: string }
}

export function groupScheduleTeam(assignments: Assignment[]) {
  const team = new Map<string, { id: string; name: string; roles: Set<string> }>()
  for (const { volunteer_profile_id: id, volunteer, ministry_role } of assignments) {
    const person = team.get(id) ?? { id, name: volunteer?.display_name ?? 'Voluntário', roles: new Set<string>() }
    person.roles.add(ministry_role)
    team.set(id, person)
  }
  return [...team.values()]
}

type Props = {
  volunteers: ReturnType<typeof groupScheduleTeam>
  confirmedIds?: ReadonlySet<string> | null
  viewerId?: string
  isAdmin?: boolean
}

export function ScheduleTeam({ volunteers, confirmedIds, viewerId, isAdmin }: Props) {
  if (!volunteers.length) return <p className="p-3 text-sm text-[#68645C]">Nenhum voluntário escalado para este culto.</p>

  return <ul aria-label="Equipe escalada" className="divide-y divide-[#EAE4D9] rounded-xl border border-[#EAE4D9] bg-[#FFFEFC]">
    {volunteers.map(({ id, name, roles }) => {
      const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('pt-BR')
      const ordered = [...roles].sort((a, b) => Number(b === 'leader') - Number(a === 'leader'))
      return <li key={id} className="flex items-start gap-3 px-3 py-3">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-[#F1E8D4] text-xs font-semibold text-[#765820]">{initials}</span>
        <div className="min-w-0 space-y-1.5 text-sm">
          <p className="break-words font-semibold">{name}</p>
          <div className="flex flex-wrap gap-1.5">
            {ordered.map(role => <span key={role} className={role === 'leader'
              ? 'rounded-lg bg-[#684624] px-2 py-1 text-xs font-semibold text-white'
              : 'rounded-lg bg-[#F5F0E6] px-2 py-1 text-xs text-[#514A3D]'}>
              {scheduleRoleLabels.get(role) ?? role}
            </span>)}
          </div>
          {confirmedIds && (isAdmin || id === viewerId) && (confirmedIds.has(id)
            ? <p className="flex items-center gap-1.5 text-xs text-[#2F6B53]"><CheckCircle2 size={13} aria-hidden="true"/>Confirmado</p>
            : <p className="flex items-center gap-1.5 text-xs text-[#765820]"><Clock size={13} aria-hidden="true"/>Leitura pendente</p>)}
        </div>
      </li>
    })}
  </ul>
}
