import { useEffect, useState } from 'react'
import { ClipboardCopy, QrCode } from 'lucide-react'
import QRCode from 'qrcode'
import { Button } from '../../components/ui/button'
import { buildPublicVisitorUrl } from '../visitors/visitor-data'

export function VisitorFormCard() {
  const visitorFormUrl = buildPublicVisitorUrl(window.location.origin, import.meta.env.BASE_URL)
  const [qrImage, setQrImage] = useState('')
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')

  useEffect(() => {
    let active = true
    QRCode.toDataURL(visitorFormUrl, { width: 144, margin: 1, errorCorrectionLevel: 'H', color: { dark: '#8A6729', light: '#ffffff' } })
      .then(image => { if (active) setQrImage(image) })
      .catch(() => { if (active) setQrImage('') })
    return () => { active = false }
  }, [visitorFormUrl])

  useEffect(() => {
    if (copyStatus !== 'copied') return
    const timeout = window.setTimeout(() => setCopyStatus('idle'), 2200)
    return () => window.clearTimeout(timeout)
  }, [copyStatus])

  async function copyVisitorLink() {
    try {
      await navigator.clipboard.writeText(visitorFormUrl)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('error')
    }
  }

  return <section aria-labelledby="visitor-qr-title" className="rounded-xl border border-[#E5DDCF] bg-white p-3.5 shadow-[0_2px_7px_rgba(0,0,0,.025)] sm:p-4">
    <h2 id="visitor-qr-title" className="sr-only">Formulário de visitantes</h2>
    <div className="mx-auto flex max-w-sm flex-col items-center py-2 text-center sm:py-3">
      <div className="grid size-[138px] place-items-center rounded-xl border border-[#E5DDCF] bg-white p-2 shadow-sm">
        {qrImage ? <img src={qrImage} alt="QR Code do formulário de visitantes" width={120} height={120}/> : <QrCode size={45} className="text-[#8A6729]"/>}
      </div>
      <a className="mt-3 max-w-full break-all font-mono text-sm text-[#8A6729] underline underline-offset-2" href={visitorFormUrl} target="_blank" rel="noreferrer">{visitorFormUrl}</a>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={copyVisitorLink} className="h-9 rounded-lg bg-[#F0E6D2] px-3 text-sm"><ClipboardCopy size={14}/>{copyStatus === 'copied' ? 'Link copiado' : 'Copiar link'}</Button>
        <a className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#8A6729] px-3 text-sm font-medium text-white hover:bg-[#6B4F1D]" href={visitorFormUrl} target="_blank" rel="noreferrer">Abrir formulário <span aria-hidden="true" className="text-xs">↗</span></a>
      </div>
      {copyStatus === 'error' && <p role="alert" className="mt-3 text-sm text-muted">Não foi possível copiar automaticamente. Selecione e copie o endereço exibido.</p>}
    </div>
  </section>
}
