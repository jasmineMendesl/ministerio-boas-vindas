import { useEffect, useState } from 'react'
import { CheckCheck } from 'lucide-react'
import { supabase } from '../../lib/supabase'

type Props = {
  scheduleId: string
  kind: 'service' | 'extra'
  volunteers: { id: string; name: string }[]
  viewerId: string
  isAdmin: boolean
  compact?: boolean
}

type Confirmation = { volunteer_profile_id: string; confirmed_at: string }

export function ScheduleReadingConfirmation({ scheduleId, kind, volunteers, viewerId, isAdmin, compact = false }: Props) {
  const [confirmations, setConfirmations] = useState<Confirmation[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const scheduleColumn = kind === 'service' ? 'schedule_id' : 'extra_schedule_id'
  const canConfirm = volunteers.some(volunteer => volunteer.id === viewerId)
  const confirmed = confirmations.some(item => item.volunteer_profile_id === viewerId)

  useEffect(() => {
    const client = supabase
    if (!client || (!canConfirm && !isAdmin)) return
    let active = true
    async function load(client: NonNullable<typeof supabase>) {
      setLoading(true); setLoadError(false); setSaveError(''); setConfirmations([])
      try {
        let query = client.from('ministry_schedule_read_confirmations').select('volunteer_profile_id,confirmed_at').eq(scheduleColumn, scheduleId)
        if (!isAdmin) query = query.eq('volunteer_profile_id', viewerId)
        const { data, error } = await query
        if (error) throw error
        if (active) setConfirmations(data ?? [])
      } catch {
        if (active) setLoadError(true)
      } finally {
        if (active) setLoading(false)
      }
    }
    void load(client)
    return () => { active = false }
  }, [scheduleId, scheduleColumn, viewerId, isAdmin, canConfirm])

  async function confirm() {
    if (!supabase || !canConfirm || confirmed || loading || saving) return
    setSaving(true); setSaveError('')
    try {
      const { data, error } = await supabase.rpc('confirm_ministry_schedule_reading',
        kind === 'service' ? { p_schedule_id: scheduleId } : { p_extra_schedule_id: scheduleId })
      if (error || typeof data !== 'string') throw error ?? new Error('Missing confirmation')
      setConfirmations(current => [...current.filter(item => item.volunteer_profile_id !== viewerId), { volunteer_profile_id: viewerId, confirmed_at: data }])
    } catch {
      setSaveError('Não foi possível confirmar a leitura. Atualize a página ou tente novamente.')
    } finally { setSaving(false) }
  }

  if (!volunteers.length || (!canConfirm && !isAdmin)) return null
  const confirmedIds = new Set(confirmations.map(item => item.volunteer_profile_id))
  const confirmedCount = volunteers.filter(volunteer => confirmedIds.has(volunteer.id)).length

  return <section aria-label="Confirmação de leitura" className={compact ? 'space-y-2' : 'space-y-3 rounded-xl border border-[#E5DDCF] bg-[#FBF9F4] p-3.5 sm:p-4'}>
    {canConfirm && (confirmed
      ? <p role="status" className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[#2F6B3A]"><CheckCheck size={17}/>Leitura confirmada</p>
      : <button type="button" disabled={loading || saving} onClick={() => void confirm()} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#8A6729] px-4 text-sm font-semibold text-white hover:bg-[#6B4F1D] disabled:opacity-60 sm:w-auto"><CheckCheck size={17}/>{saving ? 'Confirmando…' : 'Confirmar leitura'}</button>)}
    {saveError && <p role="alert" className="text-sm text-[#9B3B32]">{saveError}</p>}
    {loadError && <p className="text-sm text-[#9B3B32]">Não foi possível consultar as confirmações de leitura.</p>}
    {isAdmin && !loadError && <details className="text-sm">
      <summary className="min-h-9 cursor-pointer py-2 font-semibold text-[#6B4F1D]">{loading ? 'Carregando confirmações…' : `${confirmedCount} de ${volunteers.length} confirmaram a leitura`}</summary>
      {!loading && <ul className="divide-y divide-[#EEE8DC]">
        {volunteers.map(volunteer => <li key={volunteer.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span>{volunteer.name}</span>
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${confirmedIds.has(volunteer.id) ? 'status-positive' : 'status-pending'}`}>{confirmedIds.has(volunteer.id) ? 'Confirmada' : 'Pendente'}</span>
        </li>)}
      </ul>}
    </details>}
  </section>
}
