import { serveAdminTeamRequest } from '../_shared/admin-team-request.ts'

serveAdminTeamRequest('Somente administradores podem excluir usuários.', async (client, body, json, adminId) => {
  const id = body.user_id
  if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return json({ error: 'Selecione um usuário válido.' }, 400)
  }
  if (id.toLowerCase() === adminId.toLowerCase()) {
    return json({ error: 'Você não pode excluir sua própria conta.' }, 403)
  }
  const { data: profile, error: lookupError } = await client.from('profiles').select('id').eq('id', id).maybeSingle()
  if (lookupError) return json({ error: 'Não foi possível consultar o cadastro.' }, 503)
  if (!profile) return json({ error: 'Usuário não encontrado.' }, 404)

  // Keep the profile referenced by attendance and schedule history.
  const { error } = await client.auth.admin.deleteUser(profile.id, true)
  if (error) return json({ error: 'Não foi possível excluir o usuário. Tente novamente.' }, 500)
  return json({ success: true }, 200)
})
