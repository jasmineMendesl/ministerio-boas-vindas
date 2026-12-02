export const monthsOfYear = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'))

const months = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' })
const monthsWithYear = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export function formatCalendarMonth(value: string) {
  const hasYear = value.length > 2
  const date = new Date(`${hasYear ? value : `2020-${value}`}-01T12:00:00Z`)
  const label = (hasYear ? monthsWithYear : months).format(date)
  return label.charAt(0).toLocaleUpperCase('pt-BR') + label.slice(1)
}

export function shiftCalendarMonth(value: string, offset: number) {
  const [year, month] = value.split('-').map(Number)
  const index = year * 12 + month - 1 + offset
  const nextYear = Math.floor(index / 12)
  const nextMonth = index - nextYear * 12 + 1
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`
}
