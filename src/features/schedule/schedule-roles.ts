export const primaryRoles = [
  ['portaria', 'Portaria'],
  ['seat_direction', 'Direcionamento de assentos'],
] as const
export const complementaryRoles = [
  ['leader', 'Líder'],
  ['support', 'Apoio'],
  ['media', 'Mídia'],
  ['opening_prayer', 'Oração inicial'],
  ['male_welcoming', 'Acolhimento masculino'],
  ['female_welcoming', 'Acolhimento feminino'],
  ['equipment_check', 'Conferência de placas e cavaletes'],
  ['app_closing', 'Fechamento no aplicativo'],
] as const
export const legacyRoles = [
  ['confession_prayer', 'Oração de Confissão'],
  ['reconciliation_word', 'Palavra de reconciliação'],
  ['closing_prayer', 'Oração Final'],
] as const

export const scheduleRoleLabels = new Map<string, string>([...primaryRoles, ...complementaryRoles, ...legacyRoles])
