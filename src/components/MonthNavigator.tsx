import { useId, useRef, useState, type FormEvent } from 'react'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { formatCalendarMonth, monthsOfYear, shiftCalendarMonth } from '../lib/calendar-month'

type Props = {
  label: string
  value: string
  onChange: (month: string) => void
  options?: readonly string[]
  max?: string
  className?: string
}

const surface = 'h-11 rounded-xl border border-[#E5DDCF] bg-[#FAF9F7] hover:bg-[#F3EEE6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A6729]'
const arrow = `${surface} grid size-11 shrink-0 place-items-center text-[#534D44] disabled:opacity-40`

function CalendarMonthField({ value, labelId, max, onChange }: {
  value: string; labelId: string; max: string; onChange: Props['onChange']
}) {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const valueId = useId()
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState('')
  const [month, setMonth] = useState('')
  const selected = `${year.padStart(4, '0')}-${month}`
  const valid = /^\d{1,4}$/.test(year) && Number(year) >= 1 && selected <= max

  function choose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!valid) return
    onChange(selected)
    setOpen(false)
    buttonRef.current?.focus()
  }

  return <div className="relative min-w-0" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }} onKeyDown={event => {
    if (event.key !== 'Escape' || !open) return
    event.stopPropagation()
    setOpen(false)
    buttonRef.current?.focus()
  }}>
    <button ref={buttonRef} type="button" aria-labelledby={`${labelId} ${valueId}`} aria-expanded={open} aria-controls={open ? panelId : undefined}
      className={`${surface} flex w-full min-w-0 items-center gap-2 px-2.5 text-left font-semibold sm:px-3 sm:text-base`} onClick={() => {
        if (!open) {
          const [selectedYear, selectedMonth] = value.split('-')
          setYear(selectedYear)
          setMonth(selectedMonth)
        }
        setOpen(!open)
      }}>
      <CalendarDays aria-hidden="true" size={17} className="shrink-0 text-[#7B571F]"/>
      <span id={valueId} className="min-w-0 flex-1 truncate">{formatCalendarMonth(value)}</span>
      <ChevronDown aria-hidden="true" size={15} className="shrink-0 text-[#81796D]"/>
    </button>

    {open && <form id={panelId} aria-label="Selecionar mês e ano" onSubmit={choose}
      className="absolute top-full left-1/2 z-20 mt-1.5 grid w-64 max-w-[calc(100vw-2rem)] grid-cols-[minmax(0,1fr)_4.75rem] -translate-x-1/2 gap-2 rounded-xl border border-[#E5DDCF] bg-white p-3 shadow-lg">
      <label className="min-w-0 text-xs font-medium">Mês
        <select className="mt-1 h-9 w-full min-w-0 rounded-lg border border-[#E5DDCF] bg-white px-2 text-control max-sm:min-h-0"
          value={month} onChange={event => setMonth(event.target.value)}>
          {monthsOfYear.map(value => <option key={value} value={value}>{formatCalendarMonth(value)}</option>)}
        </select>
      </label>
      <label className="min-w-0 text-xs font-medium">Ano
        <input type="number" min="1" max={Number(max.slice(0, 4))} required inputMode="numeric" value={year}
          onChange={event => setYear(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-[#E5DDCF] bg-white px-2 text-control"/>
      </label>
      <button type="submit" disabled={!valid} className="col-span-2 min-h-9 rounded-lg bg-[#8A6729] px-3 text-sm font-semibold text-white hover:bg-[#6B4F1D] disabled:opacity-50">Aplicar mês</button>
    </form>}
  </div>
}

export function MonthNavigator({ label, value, onChange, options, max = '9999-12', className = '' }: Props) {
  const labelId = useId()
  const available = options ? [...options].sort() : null
  const index = available?.indexOf(value) ?? -1
  const previous = available ? (index > 0 ? available[index - 1] : undefined) : shiftCalendarMonth(value, -1)
  const next = available ? (index >= 0 ? available[index + 1] : undefined) : shiftCalendarMonth(value, 1)
  const canMoveBack = Boolean(previous && (available || previous >= '0001-01'))
  const canMoveAhead = Boolean(next && (available || value < max))

  return <div className={`min-w-0 rounded-2xl border border-[#EAE3D8] bg-white p-3 shadow-[0_2px_8px_rgba(65,46,19,.05)] sm:p-4 ${className}`}>
    <p id={labelId} className="mb-2 text-xs font-medium uppercase tracking-wide text-[#68645C] sm:text-sm">{label}</p>
    <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
      <button type="button" aria-label="Mês anterior" className={arrow} disabled={!canMoveBack} onClick={() => { if (previous && canMoveBack) onChange(previous) }}><ChevronLeft aria-hidden="true" size={18}/></button>
      {available ? <div className="relative min-w-0">
        <CalendarDays aria-hidden="true" size={17} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[#7B571F]"/>
        <select aria-labelledby={labelId} disabled={!available.length} value={value} onChange={event => onChange(event.target.value)}
          className={`${surface} w-full min-w-0 appearance-none truncate pr-8 pl-9 text-control font-semibold disabled:opacity-50 sm:text-base`}>
          {!available.length && <option value="">Nenhum mês disponível</option>}
          {available.map(value => <option key={value} value={value}>{formatCalendarMonth(value)}</option>)}
        </select>
        <ChevronDown aria-hidden="true" size={15} className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[#81796D]"/>
      </div> : <CalendarMonthField value={value} labelId={labelId} max={max} onChange={onChange}/>}
      <button type="button" aria-label="Próximo mês" className={arrow} disabled={!canMoveAhead} onClick={() => { if (next && canMoveAhead) onChange(next) }}><ChevronRight aria-hidden="true" size={18}/></button>
    </div>
  </div>
}
