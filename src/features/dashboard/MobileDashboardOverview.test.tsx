import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { MobileDashboardOverview } from './MobileDashboardOverview'

const { from } = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('../../lib/supabase', () => ({ supabase: { from } }))

afterEach(() => { cleanup(); vi.useRealTimers() })

it('troca o período dos indicadores e do comparativo mensal', async () => {
  vi.setSystemTime(new Date('2026-12-15T15:00:00Z'))
  const tables: Record<string, Record<string, string | number>[]> = {
    visitors: [{ visited_on: '2026-12-06' }, { visited_on: '2026-11-08' }, { visited_on: '2026-11-12' }],
    decisions: [
      { decision_type: 'acceptance', decided_on: '2026-12-06' },
      { decision_type: 'reconciliation', decided_on: '2026-12-03' },
      { decision_type: 'acceptance', decided_on: '2026-11-12' },
    ],
  }
  from.mockImplementation((table: string) => {
    let rows = tables[table]
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => { rows = rows.filter(row => row[column] === value); return query },
      gte: (column: string, value: string) => { rows = rows.filter(row => String(row[column]) >= value); return query },
      lt: (column: string, value: string) => { rows = rows.filter(row => String(row[column]) < value); return query },
      in: (column: string, values: string[]) => { rows = rows.filter(row => values.includes(String(row[column]))); return query },
      abortSignal: () => Promise.resolve({ count: rows.length, error: null }),
    }
    return query
  })

  render(<MemoryRouter><MobileDashboardOverview userId="team" event={{ title: 'Café de dezembro', date: '2026-12-20', invitations: 7 }} giftReports={[
    { service_date: '2026-12-06', gifts_delivered: 30 },
    { service_date: '2026-12-03', gifts_delivered: 10 },
    { service_date: '2026-11-12', gifts_delivered: 10 },
  ]}/></MemoryRouter>)

  const metrics = within(screen.getByRole('region', { name: 'Indicadores mensais' }))
  const metric = (label: string) => within(metrics.getByRole('heading', { name: label }).closest('article')!)
  const comparison = within(screen.getByRole('region', { name: 'Comparativo mensal por culto' }))
  expect(metric('Mimos entregues').getByText('40')).toBeTruthy()
  expect(await metric('Decisões no mês').findByText('2')).toBeTruthy()
  expect(metric('Taxa de conversão').getByText(/2,5\s*%/)).toBeTruthy()
  expect(comparison.getByText(/75\s*% do fluxo/)).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Fila de primeiro contato' })).toBeNull()
  expect(screen.getByRole('link', { name: /Projeto Pertencer/ }).textContent).toContain('7 convidados')

  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Próximo mês' }).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Mês dos indicadores Dezembro de 2026' }))
  const monthPicker = within(screen.getByRole('form', { name: 'Selecionar mês e ano' }))
  fireEvent.change(monthPicker.getByLabelText('Mês'), { target: { value: '11' } })
  fireEvent.click(monthPicker.getByRole('button', { name: 'Aplicar mês' }))
  expect(screen.getByRole('button', { name: 'Mês dos indicadores Novembro de 2026' }).getAttribute('aria-expanded')).toBe('false')
  expect(metric('Mimos entregues').getByText('10')).toBeTruthy()
  expect(await metric('Cadastros de visitantes').findByText('2')).toBeTruthy()
  expect(metric('Taxa de conversão').getByText(/20\s*%/)).toBeTruthy()
  const thursday = comparison.getByRole('heading', { name: 'Quinta-feira (19h15)' }).closest('article')!
  expect(within(thursday).getByText('Aceitações').nextElementSibling?.textContent).toBe('1')
})
