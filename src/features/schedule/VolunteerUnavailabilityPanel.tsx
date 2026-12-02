import { useState, type FormEvent } from 'react'
import { CalendarX, ChevronDown, Plus, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'

export type VolunteerUnavailability = { volunteer_profile_id: string; unavailable_on: string }
type Volunteer = { id: string; display_name: string }
type Props = {
  volunteers: Volunteer[]
  entries: VolunteerUnavailability[]
  today: string
  loading: boolean
  loadError: boolean
  onSaved: (entry: VolunteerUnavailability) => void
  onRemoved: (entry: VolunteerUnavailability) => void
}

export function VolunteerUnavailabilityPanel({ volunteers, entries, today, loading, loadError, onSaved, onRemoved }: Props) {
  const [volunteerId, setVolunteerId] = useState('')
  const [date, setDate] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const upcomingEntries = entries.filter(entry => entry.unavailable_on >= today).sort((a, b) => a.unavailable_on.localeCompare(b.unavailable_on))

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || saving || loading || loadError || !volunteerId || !date || date < today) return
    const entry = { volunteer_profile_id: volunteerId, unavailable_on: date }
    setSaving(true); setError(''); setNotice('')
    try {
      const { error: saveError } = await supabase.from('ministry_schedule_unavailability')
        .upsert(entry, { onConflict: 'unavailable_on,volunteer_profile_id', ignoreDuplicates: true })
      if (saveError) throw saveError
      onSaved(entry)
      setVolunteerId(''); setDate(''); setNotice('Indisponibilidade registrada.')
    } catch {
      setError('Não foi possível registrar a indisponibilidade. Tente novamente.')
    } finally { setSaving(false) }
  }

  async function remove(entry: VolunteerUnavailability) {
    if (!supabase || saving) return
    setSaving(true); setError(''); setNotice('')
    try {
      const { error: removeError } = await supabase.from('ministry_schedule_unavailability').delete()
        .eq('unavailable_on', entry.unavailable_on).eq('volunteer_profile_id', entry.volunteer_profile_id)
      if (removeError) throw removeError
      onRemoved(entry)
      setNotice('Indisponibilidade removida.')
    } catch {
      setError('Não foi possível remover a indisponibilidade. Tente novamente.')
    } finally { setSaving(false) }
  }

  return <details className="group rounded-xl border border-[#E5DDCF] bg-white">
    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-[#5E4824] [&::-webkit-details-marker]:hidden">
      <span className="flex items-center gap-2"><CalendarX size={17}/>Indisponibilidade de voluntários{upcomingEntries.length > 0 && <span className="rounded-full bg-[#F0E6D2] px-2 text-xs">{upcomingEntries.length}</span>}</span>
      <ChevronDown size={16} className="shrink-0 transition-transform group-open:rotate-180"/>
    </summary>
    <div className="space-y-3 border-t border-[#EEE8DC] p-4">
      <form onSubmit={save} aria-label="Registrar indisponibilidade" className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="text-sm font-medium">Voluntário
          <select className="form-input mt-1.5 h-11" required value={volunteerId} onChange={event => setVolunteerId(event.target.value)}>
            <option value="">Selecione</option>
            {volunteers.map(volunteer => <option key={volunteer.id} value={volunteer.id}>{volunteer.display_name}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">Data da indisponibilidade
          <input className="form-input mt-1.5 h-11" type="date" min={today} required value={date} onChange={event => setDate(event.target.value)}/>
        </label>
        <button type="submit" disabled={saving || loading || loadError} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#8A6729] px-4 text-sm font-semibold text-white disabled:opacity-50"><Plus size={16}/>Registrar indisponibilidade</button>
      </form>
      {loadError && <p role="alert" className="text-sm text-[#9B3B32]">Não foi possível carregar as indisponibilidades.</p>}
      {error && <p role="alert" className="text-sm text-[#9B3B32]">{error}</p>}
      {notice && <p role="status" className="text-sm text-[#2F6B3A]">{notice}</p>}
      {!loading && !loadError && (upcomingEntries.length === 0 ? <p className="text-sm text-[#68645C]">Nenhuma indisponibilidade cadastrada para os próximos dias.</p> :
        <ul className="divide-y divide-[#EEE8DC] rounded-lg border border-[#EEE8DC]">
          {upcomingEntries.map(entry => {
            const name = volunteers.find(volunteer => volunteer.id === entry.volunteer_profile_id)?.display_name ?? 'Voluntário inativo'
            const day = new Date(`${entry.unavailable_on}T12:00:00`).toLocaleDateString('pt-BR')
            return <li key={`${entry.unavailable_on}-${entry.volunteer_profile_id}`} className="flex items-center justify-between gap-3 px-3 py-1.5 text-sm">
              <span className="min-w-0 break-words"><strong>{name}</strong> · {day}</span>
              <button type="button" aria-label={`Remover indisponibilidade de ${name} em ${day}`} disabled={saving} onClick={() => void remove(entry)} className="grid size-10 shrink-0 place-items-center rounded-lg text-[#9B3B32] hover:bg-[#FFF1EF] disabled:opacity-50"><X size={17}/></button>
            </li>
          })}
        </ul>)}
    </div>
  </details>
}
