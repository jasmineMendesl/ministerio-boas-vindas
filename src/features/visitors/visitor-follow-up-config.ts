export const visitorFollowUpMessages = [
  'Ficamos muito felizes com a sua visita à nossa igreja. Esperamos encontrar você novamente!',
  'Foi muito bom receber você. Se precisar de alguma informação sobre nossos cultos, estamos à disposição.',
  'Passando para saber como você e sua família estão. Se quiser compartilhar um pedido de oração, pode contar com a gente.',
  'Queremos convidar você para estar conosco em um próximo culto. Será uma alegria receber você novamente!',
  'Se quiser conhecer melhor nossa comunidade ou tirar alguma dúvida, nossa equipe está à disposição para conversar.',
  'Obrigado pelo tempo que compartilhou conosco. Você é sempre bem-vindo à nossa igreja. Conte com a gente quando precisar!',
] as const

export function visitorFollowUpWhatsAppUrl(step: number, name: string, normalizedPhone: string, body: string = visitorFollowUpMessages[step - 1]) {
  const message = `Oi, ${name}! Tudo bem? ${body}`
  return `https://wa.me/${normalizedPhone.replace(/\D/g, '')}?text=${encodeURIComponent(message)}`
}
