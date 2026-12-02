import { Trash2 } from 'lucide-react'
import { Button } from '../../components/ui/button'

type Props = {
  personName: string
  decisionDetails: string
  deleting: boolean
  error: string
  onCancel: () => void
  onConfirm: () => void
}

export function DeleteDecisionDialog({ personName, decisionDetails, deleting, error, onCancel, onConfirm }: Props) {
  return <div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4">
    <section role="alertdialog" aria-modal="true" aria-labelledby="delete-decision-title" aria-describedby="delete-decision-description" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#FFF1EF] text-[#9B3B32]"><Trash2 size={18}/></span>
        <div>
          <h2 id="delete-decision-title" className="text-lg font-semibold">Excluir esta decisão?</h2>
          <p className="mt-1 break-words text-sm font-medium">{personName} · {decisionDetails}</p>
          <p id="delete-decision-description" className="mt-1 text-sm text-[#68645C]">A decisão e os registros de acompanhamento, convites e presenças vinculados serão excluídos. O cadastro da pessoa será mantido.</p>
        </div>
      </div>
      {error && <p role="alert" className="status-negative mt-3 rounded-lg border px-3 py-2 text-sm">{error}</p>}
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" autoFocus disabled={deleting} onClick={onCancel} className="min-h-10 px-4 text-sm">Cancelar</Button>
        <Button type="button" disabled={deleting} onClick={onConfirm} className="min-h-10 bg-[#9B3B32] px-4 text-sm hover:bg-[#812F28]">{deleting ? 'Excluindo...' : 'Confirmar exclusão'}</Button>
      </div>
    </section>
  </div>
}
