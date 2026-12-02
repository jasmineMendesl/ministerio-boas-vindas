export const scheduleDressCode = 'Vestimento: saia preta ou calça preta, blusa do ministério!'

export function additionalScheduleObservation(observation: string | null): string {
  const text = observation?.trim() ?? ''
  return text === scheduleDressCode ? '' : text
}
