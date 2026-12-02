import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/button'
import { supabase } from '../../lib/supabase'
import { visitorFollowUpMessages } from './visitor-follow-up-config'

export function VisitorFollowUpMessageEditor() {
  const [step, setStep] = useState(1)
  const [savedBodies, setSavedBodies] = useState<Record<number, string>>({})
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<'saved' | 'error' | 'conflict' | null>(null)
  const savedBody = savedBodies[step] ?? visitorFollowUpMessages[step - 1]
  const draft = drafts[step] ?? savedBody

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(false)
    try {
      if (!supabase) throw new Error('Supabase unavailable')
      const { data, error } = await supabase.from('visitor_follow_up_messages').select('step,body')
      if (error) throw error
      setSavedBodies(Object.fromEntries((data ?? []).map(row => [row.step, row.body])))
      setDrafts({})
      setFeedback(null)
    } catch {
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = draft.trim()
    if (!supabase || loading || loadError || saving || !body || body === savedBody) return
    setSaving(true)
    setFeedback(null)
    try {
      const { data, error } = await supabase.rpc('save_visitor_follow_up_message', {
        p_step: step,
        p_body: body,
        p_expected_body: savedBodies[step] ?? null,
      })
      if (error?.code === 'P0409') { setFeedback('conflict'); return }
      if (error || typeof data !== 'string') throw error ?? new Error('Missing saved message')
      setSavedBodies(current => ({ ...current, [step]: data }))
      setDrafts(current => ({ ...current, [step]: data }))
      setFeedback('saved')
    } catch {
      setFeedback('error')
    } finally {
      setSaving(false)
    }
  }

  return <section id="visitor-follow-up-message-editor" aria-label="Editor de mensagens de acompanhamento" className="rounded-xl border border-[#E5DDCF] bg-white p-4">
    {loading ? <p role="status" className="text-sm text-muted">Carregando mensagens…</p>
      : loadError ? <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className="text-sm">Não foi possível carregar as mensagens.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void load()}>Tentar novamente</Button>
      </div> : <form className="space-y-3" onSubmit={save}>
        <label className="block max-w-xs text-sm font-medium">Mensagem da etapa
          <select className="form-input mt-1" value={step} disabled={saving} onChange={event => { setStep(Number(event.target.value)); setFeedback(null) }}>
            {visitorFollowUpMessages.map((_, index) => <option key={index + 1} value={index + 1}>Etapa {index + 1}</option>)}
          </select>
        </label>
        <p className="text-sm text-muted">A saudação “Oi, [nome]! Tudo bem?” é incluída automaticamente.</p>
        <label className="block text-sm font-medium">Texto da mensagem
          <textarea className="form-input form-textarea mt-1" rows={4} required disabled={saving} value={draft} onChange={event => {
            const body = event.target.value
            setDrafts(current => ({ ...current, [step]: body }))
            if (feedback !== 'conflict') setFeedback(null)
          }}/>
        </label>
        {feedback === 'saved' && <p role="status" className="text-sm text-[#2F6B3A]">Mensagem salva.</p>}
        {feedback === 'error' && <p role="alert" className="text-sm text-[#9B3B32]">Não foi possível salvar a mensagem.</p>}
        {feedback === 'conflict' && <p role="alert" className="text-sm text-[#9B3B32]">Outra edição foi salva nesta etapa. Recarregue os textos para ver a versão atual.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={saving || feedback === 'conflict' || !draft.trim() || draft.trim() === savedBody}>{saving ? 'Salvando…' : 'Salvar mensagem'}</Button>
          {feedback === 'conflict' && <Button type="button" variant="outline" size="sm" onClick={() => void load()}>Recarregar mensagens</Button>}
        </div>
      </form>}
  </section>
}
