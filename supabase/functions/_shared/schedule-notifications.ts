const roleNames: Record<string, string> = {
  portaria: 'Portaria', seat_direction: 'Direcionamento de assentos', leader: 'Líder',
  support: 'Apoio', media: 'Mídia', opening_prayer: 'Oração inicial',
  male_welcoming: 'Acolhimento masculino', female_welcoming: 'Acolhimento feminino',
  equipment_check: 'Conferência de placas e cavaletes', app_closing: 'Fechamento no aplicativo',
  confession_prayer: 'Oração de Confissão', reconciliation_word: 'Palavra de reconciliação', closing_prayer: 'Oração Final',
}

export function groupVolunteerRoles(assignments: { volunteer_profile_id: string | null; role: string }[]) {
  const grouped = new Map<string, string[]>()
  for (const item of assignments) {
    if (!item.volunteer_profile_id) continue
    const roles = grouped.get(item.volunteer_profile_id) ?? []
    if (!roles.includes(item.role)) roles.push(item.role)
    grouped.set(item.volunteer_profile_id, roles)
  }
  return grouped
}

type ScheduleNotification = {
  roles?: string[]
  observation?: string | null
} & (
  | { kind: 'service'; date: string; name: string }
  | { kind: 'extra'; name: string; time: string }
  | { kind: 'pertencer' }
)

export function scheduleNotification(input: ScheduleNotification) {
  const roles = [...new Set((input.roles ?? []).map(role => roleNames[role] ?? role))]
  const alert = input.observation?.trim() ? ' Atenção: essa escala tem observação.' : ''
  if (input.kind === 'service') {
    const date = input.date.split('-').reverse().join('/')
    const isLeader = input.roles?.includes('leader')
    const duties = roles.filter(role => role !== 'Líder')
    const assignment = isLeader ? 'Você está escalado para ser LÍDER' : 'Você está escalado'
    const label = isLeader
      ? (duties.length === 1 ? 'Função adicional' : 'Funções adicionais')
      : (duties.length === 1 ? 'Função' : 'Funções')
    const details = duties.length ? ` ${label}: ${duties.join(', ')}.` : ''
    return {
      title: `${isLeader ? 'LÍDER' : roles[0] ?? 'Nova escala'} · ${date}`,
      body: `${assignment} no dia ${date} (${input.name}).${details}${alert}`,
    }
  }
  const roleText = roles.length ? `, na função ${roles.join(', ')}` : ''
  const subject = input.kind === 'pertencer' ? 'o Projeto Pertencer' : `${input.name} às ${input.time.slice(0, 5)}`
  return {
    title: input.kind === 'extra' ? 'Escala extra publicada' : 'Nova escala publicada',
    body: `Você está escalado para ${subject}${input.kind === 'extra' ? '' : roleText}. Acesse para ver.${alert}`,
  }
}
