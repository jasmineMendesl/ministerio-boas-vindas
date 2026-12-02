import { useState } from 'react'
import { Check, Search } from 'lucide-react'

export type VolunteerReport = {
  id: string
  name: string
  roles: Set<string>
  services: number
  presences: number
  absences: number
}

type Filter = 'all' | 'present' | 'absent'
const filters = [
  { id: 'all', label: 'Todos' },
  { id: 'present', label: 'Presentes' },
  { id: 'absent', label: 'Faltas' },
] as const
const normalizeSearch = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLocaleLowerCase('pt-BR')

export function MobileAttendanceList({ rows }: { rows: VolunteerReport[] }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const search = normalizeSearch(query)
  const matching = rows.filter(person => !search || normalizeSearch(person.name).includes(search)
    || [...person.roles].some(role => normalizeSearch(role).includes(search)))
  const byStatus = {
    all: matching,
    present: matching.filter(person => person.presences > 0),
    absent: matching.filter(person => person.absences > 0),
  }
  const people = byStatus[filter]

  return <div className="space-y-3 sm:hidden">
    <label className="relative block">
      <span className="sr-only">Buscar por voluntário ou função</span>
      <Search aria-hidden="true" size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[#81796D]"/>
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar por voluntário ou função..."
        className="h-9 w-full rounded-xl border border-[#E5DDCF] bg-white pr-3 pl-9 text-control outline-none focus-visible:ring-2 focus-visible:ring-[#C2A35E]"/>
    </label>

    <div role="group" aria-label="Filtrar presença dos voluntários" className="flex flex-wrap gap-1.5">
      {filters.map(({ id, label }) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
        className={`min-h-8 rounded-full border px-2.5 text-xs font-medium ${filter === id ? 'border-[#795822] bg-[#795822] text-white' : 'border-[#EAE3D8] bg-white text-[#625A50] hover:bg-[#F7F2E8]'}`}>
        {label} ({byStatus[id].length})
      </button>)}
    </div>

    {people.length ? <ul aria-label="Presenças e faltas da equipe" className="space-y-2">
      {people.map((person, index) => {
        const [first, ...rest] = person.name.trim().split(/\s+/)
        const initials = `${first?.[0] ?? ''}${rest[rest.length - 1]?.[0] ?? ''}`.toLocaleUpperCase('pt-BR')
        return <li key={person.id} className="flex min-w-0 items-center gap-2.5 rounded-2xl border border-[#EAE3D8] bg-white px-3 py-2.5 shadow-[0_2px_5px_rgba(65,46,19,.04)]">
          <span aria-hidden="true" className={`grid size-9 shrink-0 place-items-center rounded-xl border text-xs font-semibold ${index % 2 === 0 ? 'border-[#F3E2A7] bg-[#FFF5D5] text-[#795822]' : 'border-[#E7E4DF] bg-[#F5F4F2] text-[#534D44]'}`}>{initials}</span>
          <p className="min-w-0 flex-1 break-words text-sm font-semibold leading-tight">{person.name}</p>
          <div className="shrink-0 space-y-0.5 text-right">
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${person.presences ? 'border-[#C2F0DA] bg-[#EBFAF2] text-[#007357]' : 'border-[#E7E4DF] bg-[#F5F4F2] text-[#625A50]'}`}>
              {person.presences > 0 && <Check aria-hidden="true" size={12}/>}
              {person.presences}/{person.services} {person.presences === 1 ? 'presença' : 'presenças'}
            </span>
            <p className={`text-xs ${person.absences ? 'text-[#A53749]' : 'text-[#70695F]'}`}>{person.absences} {person.absences === 1 ? 'falta' : 'faltas'}</p>
          </div>
        </li>
      })}
    </ul> : <p role="status" className="rounded-xl border border-[#EAE3D8] bg-white p-4 text-center text-sm text-[#68645C]">Nenhum voluntário encontrado com estes filtros.</p>}
  </div>
}
