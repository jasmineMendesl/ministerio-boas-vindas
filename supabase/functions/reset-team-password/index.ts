import { isTeamPassword, serveAdminTeamRequest } from '../_shared/admin-team-request.ts'

serveAdminTeamRequest('Somente administradores podem redefinir senhas.', async (client, body, json) => {
  const { user_id: userId, password } = body
  if (typeof userId !== 'string' || userId.length !== 36 || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(userId)) {
    return json({ error: 'Selecione um usuário válido.' }, 400)
  }
  if (!isTeamPassword(password)) {
    return json({ error: 'A senha deve conter exatamente 8 dígitos de 0 a 9.' }, 400)
  }

  const { data: profile, error: profileError } = await client.from('profiles').select('id').eq('id', userId).maybeSingle()
  if (profileError) return json({ error: 'Não foi possível localizar o cadastro.' }, 503)
  if (!profile) return json({ error: 'Usuário não encontrado.' }, 404)

  const { error } = await client.auth.admin.updateUserById(userId, { password })
  if (error?.code === 'user_not_found') return json({ error: 'Usuário não encontrado.' }, 404)
  if (error?.code === 'weak_password') {
    return json({ error: 'Essa senha foi recusada pelo sistema. Escolha outra sequência de 8 dígitos.' }, 400)
  }
  if (error) return json({ error: 'Não foi possível redefinir a senha. Tente novamente.' }, 500)
  return json({ success: true }, 200)
})
