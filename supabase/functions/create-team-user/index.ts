import { isTeamPassword, serveAdminTeamRequest } from '../_shared/admin-team-request.ts'

function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

serveAdminTeamRequest('Somente administradores podem cadastrar usuários.', async (client, body, json) => {
  const name = typeof body.display_name === 'string' ? body.display_name.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = body.password
  const phone = typeof body.phone === 'string' ? body.phone : ''
  const birthDate = typeof body.birth_date === 'string' ? body.birth_date : ''
  const serviceStartDate = typeof body.service_start_date === 'string' ? body.service_start_date : ''
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format()

  if (!name || name.length > 120 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'Preencha o nome e informe um e-mail válido.' }, 400)
  }
  if (!isTeamPassword(password)) {
    return json({ error: 'A senha deve conter exatamente 8 dígitos de 0 a 9.' }, 400)
  }
  if (!/^\+?[0-9]{8,15}$/.test(phone)) return json({ error: 'Informe um telefone válido com DDD.' }, 400)
  if (!isDate(birthDate) || !isDate(serviceStartDate) || birthDate > today || serviceStartDate > today) {
    return json({ error: 'Confira o aniversário e a data de início no ministério.' }, 400)
  }

  const { data, error } = await client.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { team_registration: true },
    user_metadata: { display_name: name, team_registration: { phone, birth_date: birthDate, service_start_date: serviceStartDate } },
  })

  if (error?.code === 'email_exists' || error?.code === 'user_already_exists') {
    return json({ error: 'Já existe uma conta com esse e-mail.' }, 409)
  }
  if (error?.code === 'weak_password') return json({ error: 'A senha inicial não atende aos requisitos do sistema.' }, 400)
  if (error || !data.user) return json({ error: 'Não foi possível cadastrar o usuário.' }, 500)
  return json({ id: data.user.id }, 201)
})
