import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
}

type JsonResponse = (body: unknown, status: number) => Response
type AdminTeamHandler = (client: SupabaseClient, body: Record<string, unknown>, json: JsonResponse, adminId: string) => Promise<Response>

export function isTeamPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length === 8 && /^[0-9]+$/.test(value)
}

export function serveAdminTeamRequest(deniedMessage: string, handler: AdminTeamHandler) {
  Deno.serve(async request => {
    const json: JsonResponse = (body, status) => Response.json(body, { status, headers: cors })
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (request.method !== 'POST') return json({ error: 'Método não permitido.' }, 405)

    const token = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
    if (!token) return json({ error: 'Sessão inválida. Entre novamente.' }, 401)

    const url = Deno.env.get('SUPABASE_URL')
    const secrets = Deno.env.get('SUPABASE_SECRET_KEYS')
    let serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    try {
      if (secrets) serviceKey = (JSON.parse(secrets) as Record<string, string>).default ?? serviceKey
    } catch {
      return json({ error: 'O gerenciamento de usuários está indisponível.' }, 503)
    }
    if (!url || !serviceKey) return json({ error: 'O gerenciamento de usuários está indisponível.' }, 503)

    const client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data: auth, error: authError } = await client.auth.getUser(token)
    if (authError || !auth.user) return json({ error: 'Sessão inválida. Entre novamente.' }, 401)

    const { data: profile, error: profileError } = await client.from('profiles').select('role,active').eq('id', auth.user.id).maybeSingle()
    if (profileError) return json({ error: 'Não foi possível verificar suas permissões.' }, 503)
    if (!profile?.active || profile.role !== 'admin') return json({ error: deniedMessage }, 403)

    let body: Record<string, unknown>
    try {
      const value: unknown = await request.json()
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error()
      body = value as Record<string, unknown>
    } catch {
      return json({ error: 'Solicitação inválida.' }, 400)
    }

    return handler(client, body, json, auth.user.id)
  })
}
