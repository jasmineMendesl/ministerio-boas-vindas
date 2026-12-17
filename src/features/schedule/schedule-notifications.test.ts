import { describe, expect, it } from 'vitest'
import { groupVolunteerRoles, scheduleNotification } from '../../../supabase/functions/_shared/schedule-notifications'

describe('schedule notification messages', () => {
  it('includes the service, time and volunteer role', () => {
    expect(scheduleNotification({ kind: 'service', date: '2026-12-20', name: 'Domingo às 10h', roles: ['portaria'] })).toEqual({
      title: 'Portaria · 20/12/2026', body: 'Você está escalado no dia 20/12/2026 (Domingo às 10h). Função: Portaria.',
    })
  })
  it('highlights leadership even when another role comes first', () => {
    expect(scheduleNotification({ kind: 'service', date: '2026-12-17', name: 'Quinta às 19h15', roles: ['portaria', 'leader', 'opening_prayer'], observation: 'Chegar antes' })).toEqual({
      title: 'LÍDER · 17/12/2026',
      body: 'Você está escalado para ser LÍDER no dia 17/12/2026 (Quinta às 19h15). Funções adicionais: Portaria, Oração inicial. Atenção: essa escala tem observação.',
    })
  })
  it('omits empty observations and extra duties for a leader alone', () => {
    expect(scheduleNotification({ kind: 'service', date: '2026-12-20', name: 'Domingo às 18h', roles: ['leader'], observation: '  ' }).body)
      .toBe('Você está escalado para ser LÍDER no dia 20/12/2026 (Domingo às 18h).')
  })
  it('uses the extra schedule title and time', () => {
    expect(scheduleNotification({ kind: 'extra', name: 'Encontro especial', time: '17:30:00' })).toEqual({
      title: 'Escala extra publicada', body: 'Você está escalado para Encontro especial às 17:30. Acesse para ver.',
    })
  })
  it('includes the assigned role for Projeto Pertencer', () => {
    expect(scheduleNotification({ kind: 'pertencer', roles: ['Recepção'] })).toEqual({
      title: 'Nova escala publicada', body: 'Você está escalado para o Projeto Pertencer, na função Recepção. Acesse para ver.',
    })
  })
  it('groups each person’s own roles once without mixing recipients or including unassigned items', () => {
    const groups = groupVolunteerRoles([
      { volunteer_profile_id: 'a', role: 'portaria' }, { volunteer_profile_id: 'b', role: 'media' },
      { volunteer_profile_id: 'a', role: 'leader' }, { volunteer_profile_id: 'a', role: 'portaria' },
      { volunteer_profile_id: null, role: 'support' },
    ])
    expect([...groups]).toEqual([['a', ['portaria', 'leader']], ['b', ['media']]])
  })
})
