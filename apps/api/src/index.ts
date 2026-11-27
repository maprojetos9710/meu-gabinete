import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { z } from 'zod'
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import type { Context } from 'hono'
import { createOAuthState, exchangeGoogleCode, fetchGoogleUserInfo, googleAuthorizationUrl, hashOAuthState, verifyOAuthState } from './google'
import { consumeOAuthState, createModel, ensureDriveStructure, generateDocument, googleConnectionStatus, listDocuments, listModels, revokeGoogleConnection, saveGoogleConnection, saveOAuthState, type DocumentEnv } from './documents'
import { generateGeminiDraft, sanitizeDemandContext, type AiDraftType, type GeminiEnv } from './gemini'

type Env = DocumentEnv & GeminiEnv & { SUPABASE_URL: string; SUPABASE_ANON_KEY: string; SUPABASE_SERVICE_ROLE_KEY?: string; CORS_ORIGIN: string; WHATSAPP_JOB_TOKEN?: string; META_WHATSAPP_ACCESS_TOKEN?: string; META_WHATSAPP_PHONE_NUMBER_ID?: string; META_WHATSAPP_BUSINESS_ACCOUNT_ID?: string; META_WHATSAPP_VERIFY_TOKEN?: string; META_WHATSAPP_APP_SECRET?: string; META_WHATSAPP_API_VERSION?: string; META_WHATSAPP_WEBHOOK_URL?: string }
type AppContext = Context<{ Bindings: Env }>
type Role = 'administrador' | 'chefe_gabinete' | 'assessor_legislativo' | 'recepcao' | 'vereador'
type Authenticated = { client: SupabaseClient; user: User; role: Role; name: string }

const app = new Hono<{ Bindings: Env }>()
const requestCounts = new Map<string, { count: number; resetAt: number }>()
const roleSchema = z.enum(['administrador', 'chefe_gabinete', 'assessor_legislativo', 'recepcao', 'vereador'])

app.use('/v1/*', async (context, next) => {
  const origin = context.env.CORS_ORIGIN || ''
  await cors({ origin: origin || 'null', credentials: true, allowHeaders: ['Authorization', 'Content-Type'], allowMethods: ['GET', 'POST', 'PATCH', 'OPTIONS'] })(context, next)
})
app.use('/v1/*', async (context, next) => {
  const key = context.req.header('Authorization')?.slice(7) || context.req.header('CF-Connecting-IP') || 'anon'
  const now = Date.now(); const current = requestCounts.get(key)
  if (!current || current.resetAt <= now) requestCounts.set(key, { count: 1, resetAt: now + 60_000 })
  else if (current.count >= 120) return context.json({ error: 'muitas requisições; tente novamente em instantes' }, 429)
  else current.count += 1
  await next()
})
app.use('*', async (context, next) => { context.header('X-Content-Type-Options', 'nosniff'); context.header('Referrer-Policy', 'strict-origin-when-cross-origin'); context.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains'); context.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'"); await next() })

app.get('/health', (context) => context.json({ ok: true, service: 'gabinete-api', phase: 6 }))

async function authenticated(context: AppContext): Promise<Authenticated | null> {
  const header = context.req.header('Authorization')
  if (!header?.startsWith('Bearer ') || !context.env.SUPABASE_URL || !context.env.SUPABASE_ANON_KEY) return null
  const token = header.slice(7)
  const client = createClient(context.env.SUPABASE_URL, context.env.SUPABASE_ANON_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } })
  const { data: authData } = await client.auth.getUser(token)
  if (!authData.user) return null
  const { data: profile } = await client.from('usuarios').select('papel,nome,ativo').eq('id', authData.user.id).is('excluido_em', null).maybeSingle()
  const role = roleSchema.safeParse(profile?.papel)
  if (!profile?.ativo || !role.success) return null
  return { client, user: authData.user, role: role.data, name: profile.nome }
}

function serviceClient(env: Env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
}

const citizenSchema = z.object({ name: z.string().trim().min(2).max(160), phone: z.string().regex(/^\+55\d{10,11}$/), address: z.string().trim().min(2).max(180), number: z.string().trim().min(1).max(40), complement: z.string().trim().max(100).optional(), neighborhood: z.string().trim().min(2).max(100), email: z.string().email().max(180).optional().or(z.literal('')), observations: z.string().max(500).optional(), consentReturn: z.boolean(), consentInfo: z.boolean() })
const demandSchema = z.object({ citizenId: z.string().uuid(), themeId: z.string().uuid(), description: z.string().trim().min(5).max(4000), localAddress: z.string().trim().max(180).optional(), localNeighborhood: z.string().trim().max(100).optional(), sameCitizenAddress: z.boolean(), responsibleId: z.string().uuid().optional(), visitId: z.string().uuid().optional() })
const visitSchema = z.object({ citizenId: z.string().uuid(), reason: z.string().trim().min(2).max(180), generatedDemand: z.boolean().default(false) })

app.get('/v1/usuarios', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (auth.role !== 'administrador') return context.json({ error: 'apenas administradores podem gerenciar usuários' }, 403)
  const service = serviceClient(context.env)
  if (!service) return context.json({ error: 'service role do Supabase não configurado no Worker' }, 503)
  const [{ data: profiles, error: profileError }, { data: authUsers, error: authError }] = await Promise.all([
    service.from('usuarios').select('id,nome,papel,ativo,criado_em').is('excluido_em', null).order('criado_em', { ascending: false }),
    service.auth.admin.listUsers({ page: 1, perPage: 200 }),
  ])
  if (profileError || authError) return context.json({ error: 'não foi possível carregar usuários' }, 500)
  const emailById = new Map((authUsers?.users ?? []).map((user) => [user.id, user.email ?? '']))
  return context.json({ data: (profiles ?? []).map((profile: any) => ({ ...profile, email: emailById.get(profile.id) ?? '' })) })
})
app.post('/v1/usuarios', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (auth.role !== 'administrador') return context.json({ error: 'apenas administradores podem criar usuários' }, 403)
  const body = z.object({ email: z.string().email().max(180), password: z.string().min(12).max(200), name: z.string().trim().min(2).max(160), role: roleSchema }).safeParse(await context.req.json().catch(() => null))
  if (!body.success) return context.json({ error: 'informe nome, e-mail, papel e senha com pelo menos 12 caracteres' }, 400)
  const service = serviceClient(context.env)
  if (!service) return context.json({ error: 'service role do Supabase não configurado no Worker' }, 503)
  const { data: created, error: createError } = await service.auth.admin.createUser({ email: body.data.email, password: body.data.password, email_confirm: true })
  if (createError || !created.user) return context.json({ error: createError?.message || 'não foi possível criar a conta de autenticação' }, 400)
  const { data: profile, error: profileError } = await service.from('usuarios').insert({ id: created.user.id, nome: body.data.name, papel: body.data.role, ativo: true, criado_por: auth.user.id }).select('id,nome,papel,ativo,criado_em').single()
  if (profileError || !profile) { await service.auth.admin.deleteUser(created.user.id); return context.json({ error: 'a conta foi criada, mas não foi possível vincular o perfil do gabinete' }, 500) }
  return context.json({ data: { ...profile, email: body.data.email } }, 201)
})
app.get('/v1/me', async (context) => { const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401); return context.json({ id: auth.user.id, email: auth.user.email, role: auth.role, name: auth.name }) })
function configString(value: unknown) { if (typeof value === 'string') { try { const parsed = JSON.parse(value); return typeof parsed === 'string' ? parsed : '' } catch { return value } } if (value && typeof value === 'object' && 'value' in value) return String((value as { value?: unknown }).value ?? ''); return '' }
async function metaSettings(auth: Authenticated, env: Env) {
  const { data } = await auth.client.from('configuracoes').select('chave,valor').in('chave', ['meta_whatsapp_phone_number_id', 'meta_whatsapp_business_account_id', 'meta_whatsapp_display_phone', 'meta_whatsapp_webhook_url']).is('excluido_em', null)
  const values = Object.fromEntries((data ?? []).map((item: any) => [item.chave, configString(item.valor)])) as Record<string, string>
  const phoneNumberId = values.meta_whatsapp_phone_number_id || env.META_WHATSAPP_PHONE_NUMBER_ID || ''
  const businessAccountId = values.meta_whatsapp_business_account_id || env.META_WHATSAPP_BUSINESS_ACCOUNT_ID || ''
  return { provider: 'Meta WhatsApp Cloud API', configured: Boolean(phoneNumberId && businessAccountId), phoneNumberId, businessAccountId, displayPhone: values.meta_whatsapp_display_phone || '', webhookUrl: values.meta_whatsapp_webhook_url || env.META_WHATSAPP_WEBHOOK_URL || '/v1/webhooks/meta-whatsapp', hasAccessToken: Boolean(env.META_WHATSAPP_ACCESS_TOKEN) }
}
app.get('/v1/integracoes/meta-whatsapp/estado', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!['administrador', 'chefe_gabinete'].includes(auth.role)) return context.json({ error: 'papel não autorizado' }, 403)
  return context.json({ data: await metaSettings(auth, context.env) })
})
app.post('/v1/integracoes/meta-whatsapp/configurar', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (auth.role !== 'administrador') return context.json({ error: 'apenas administradores podem configurar a Meta' }, 403)
  const body = z.object({ phoneNumberId: z.string().trim().min(5).max(80), businessAccountId: z.string().trim().min(5).max(80), displayPhone: z.string().trim().max(40).optional(), webhookUrl: z.string().url().max(240).optional() }).safeParse(await context.req.json().catch(() => null))
  if (!body.success) return context.json({ error: 'informe Phone Number ID e WhatsApp Business Account ID válidos' }, 400)
  const rows = [
    { chave: 'meta_whatsapp_phone_number_id', valor: JSON.stringify(body.data.phoneNumberId), descricao: 'Phone Number ID da Meta Cloud API', criado_por: auth.user.id },
    { chave: 'meta_whatsapp_business_account_id', valor: JSON.stringify(body.data.businessAccountId), descricao: 'WhatsApp Business Account ID da Meta', criado_por: auth.user.id },
    { chave: 'meta_whatsapp_display_phone', valor: JSON.stringify(body.data.displayPhone || ''), descricao: 'Número exibido pelo WhatsApp Business', criado_por: auth.user.id },
    { chave: 'meta_whatsapp_webhook_url', valor: JSON.stringify(body.data.webhookUrl || ''), descricao: 'URL pública do webhook Meta', criado_por: auth.user.id },
  ]
  const { error } = await auth.client.from('configuracoes').upsert(rows, { onConflict: 'chave' })
  if (error) return context.json({ error: 'não foi possível salvar a configuração Meta' }, 500)
  return context.json({ data: await metaSettings(auth, context.env) })
})
app.get('/v1/webhooks/meta-whatsapp', async (context) => {
  const mode = context.req.query('hub.mode')
  const token = context.req.query('hub.verify_token')
  const challenge = context.req.query('hub.challenge')
  if (mode === 'subscribe' && token && token === context.env.META_WHATSAPP_VERIFY_TOKEN && challenge) return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
  return context.json({ error: 'verificação do webhook recusada' }, 403)
})
app.post('/v1/webhooks/meta-whatsapp', async (context) => {
  const raw = await context.req.text()
  const signature = context.req.header('x-hub-signature-256') || ''
  if (context.env.META_WHATSAPP_APP_SECRET) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(context.env.META_WHATSAPP_APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw))
    const expected = 'sha256=' + Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('')
    if (signature !== expected) return context.json({ error: 'assinatura inválida' }, 401)
  }
  const payload = JSON.parse(raw || '{}') as { object?: string }
  if (payload.object !== 'whatsapp_business_account') return context.json({ error: 'payload inválido' }, 400)
  // O processamento detalhado da fila deve ser idempotente; a resposta 200 evita reentregas da Meta enquanto o job registra o evento.
  return context.json({ ok: true })
})
app.get('/v1/temas', async (context) => { const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401); const { data, error } = await auth.client.from('temas').select('id,nome,prazo_padrao_dias').eq('ativo', true).is('excluido_em', null).order('nome'); if (error) return context.json({ error: 'não foi possível carregar temas' }, 500); return context.json({ data }) })
app.get('/v1/metrics', async (context) => { const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401); const { data, error } = await auth.client.rpc('indicadores_painel'); if (error) return context.json({ error: 'não foi possível carregar os indicadores' }, 500); return context.json({ data }) })
app.get('/v1/cidadaos', async (context) => { const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401); const { data, error } = await auth.client.from('cidadaos').select('id,nome_completo,telefone,logradouro,numero,complemento,bairro_outro,criado_em,bairros(nome),consentimentos(tipo,ativo,revogado_em)').is('excluido_em', null).order('criado_em', { ascending: false }).limit(250); if (error) return context.json({ error: 'não foi possível carregar cidadãos' }, 500); const mapped = (data ?? []).map((row: any) => ({ id: row.id, name: row.nome_completo, phone: row.telefone, neighborhood: row.bairros?.nome ?? row.bairro_outro ?? 'Outro', address: `${row.logradouro}, ${row.numero}${row.complemento ? `, ${row.complemento}` : ''}`, consentReturn: Boolean(row.consentimentos?.find((item: any) => item.tipo === 'retorno_whatsapp' && item.ativo && !item.revogado_em)), consentInfo: Boolean(row.consentimentos?.find((item: any) => item.tipo === 'informativo_whatsapp' && item.ativo && !item.revogado_em)), createdAt: row.criado_em.slice(0, 10) })); return context.json({ data: mapped }) })
app.get('/v1/demandas', async (context) => { const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401); const { data, error } = await auth.client.from('demandas').select('id,protocolo,descricao,status,prazo_atual,criado_em,local_logradouro,local_bairro_outro,cidadaos(nome_completo),temas(nome),bairros(nome)').is('excluido_em', null).order('criado_em', { ascending: false }).limit(250); if (error) return context.json({ error: 'não foi possível carregar demandas' }, 500); const mapped = (data ?? []).map((row: any) => ({ id: row.id, protocol: row.protocolo, citizen: row.cidadaos?.nome_completo ?? 'Cidadão', theme: row.temas?.nome ?? 'Outros', neighborhood: row.bairros?.nome ?? row.local_bairro_outro ?? 'Outro', description: row.descricao, status: ({ recebida: 'Recebida', em_analise: 'Em análise', protocolada: 'Protocolada', aguardando_prefeitura: 'Aguardando Prefeitura', atendida: 'Atendida', nao_atendida: 'Não atendida', arquivada: 'Arquivada' } as Record<string, string>)[row.status] ?? row.status, due: row.prazo_atual, responsible: 'Equipe do gabinete', createdAt: row.criado_em.slice(0, 10) })); return context.json({ data: mapped }) })
app.post('/v1/cidadaos', async (context) => { const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401); const parsed = citizenSchema.safeParse(await context.req.json().catch(() => null)); if (!parsed.success) return context.json({ error: 'dados inválidos', fields: parsed.error.flatten().fieldErrors }, 400); const { data, error } = await auth.client.rpc('cadastrar_cidadao_com_consentimentos', { p_nome_completo: parsed.data.name, p_telefone: parsed.data.phone, p_logradouro: parsed.data.address, p_numero: parsed.data.number, p_complemento: parsed.data.complement ?? null, p_bairro: parsed.data.neighborhood, p_email: parsed.data.email || null, p_observacoes: parsed.data.observations ?? null, p_consentimento_retorno: parsed.data.consentReturn, p_consentimento_informativo: parsed.data.consentInfo }); if (error) return context.json({ error: 'não foi possível salvar o cidadão' }, 500); return context.json({ data }, 201) })
app.post('/v1/visitas', async (context) => { const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401); const parsed = visitSchema.safeParse(await context.req.json().catch(() => null)); if (!parsed.success) return context.json({ error: 'dados inválidos' }, 400); const { data, error } = await auth.client.rpc('registrar_visita', { p_cidadao_id: parsed.data.citizenId, p_motivo: parsed.data.reason, p_gerou_demanda: parsed.data.generatedDemand }); if (error) return context.json({ error: 'não foi possível registrar a visita' }, 500); return context.json({ data }, 201) })
app.post('/v1/demandas', async (context) => { const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401); const parsed = demandSchema.safeParse(await context.req.json().catch(() => null)); if (!parsed.success) return context.json({ error: 'dados inválidos', fields: parsed.error.flatten().fieldErrors }, 400); const { data, error } = await auth.client.rpc('criar_demanda', { p_cidadao_id: parsed.data.citizenId, p_tema_id: parsed.data.themeId, p_descricao: parsed.data.description, p_local_logradouro: parsed.data.localAddress ?? null, p_local_bairro: parsed.data.localNeighborhood ?? null, p_mesmo_endereco: parsed.data.sameCitizenAddress, p_responsavel_id: parsed.data.responsibleId ?? null, p_visita_id: parsed.data.visitId ?? null }); if (error) return context.json({ error: 'não foi possível criar a demanda' }, 500); return context.json({ data }, 201) })
app.patch('/v1/demandas/:id/status', async (context) => { const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401); const body = z.object({ status: z.enum(['recebida', 'em_analise', 'protocolada', 'aguardando_prefeitura', 'atendida', 'nao_atendida', 'arquivada']), observacao: z.string().trim().min(1).max(1000).optional() }).safeParse(await context.req.json().catch(() => null)); if (!body.success) return context.json({ error: 'dados inválidos' }, 400); const { data, error } = await auth.client.rpc('alterar_status_demanda', { p_demanda_id: context.req.param('id'), p_novo_status: body.data.status, p_observacao: body.data.observacao ?? null }); if (error) return context.json({ error: 'não foi possível alterar o status' }, 500); return context.json({ data }) })
app.patch('/v1/demandas/:id/prazo', async (context) => { const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401); const body = z.object({ prazo: z.string().date(), justificativa: z.string().trim().min(3).max(1000) }).safeParse(await context.req.json().catch(() => null)); if (!body.success) return context.json({ error: 'prazo e justificativa são obrigatórios' }, 400); const { data, error } = await auth.client.rpc('alterar_prazo_demanda', { p_demanda_id: context.req.param('id'), p_novo_prazo: body.data.prazo, p_justificativa: body.data.justificativa }); if (error) return context.json({ error: 'não foi possível alterar o prazo' }, 500); return context.json({ data }) })
app.post('/v1/cidadaos/:id/revogar-consentimento', async (context) => { const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401); const body = z.object({ tipo: z.enum(['retorno_whatsapp', 'informativo_whatsapp']), forma: z.enum(['presencial_verbal', 'presencial_assinado', 'whatsapp']).default('presencial_verbal') }).safeParse(await context.req.json().catch(() => null)); if (!body.success) return context.json({ error: 'dados inválidos' }, 400); const { error } = await auth.client.rpc('revogar_consentimento', { p_cidadao_id: context.req.param('id'), p_tipo: body.data.tipo, p_forma: body.data.forma }); if (error) return context.json({ error: 'não foi possível revogar o consentimento' }, 500); return context.json({ ok: true }) })
app.patch('/v1/cidadaos/:id/consentimentos', async (context) => { const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401); const body = z.object({ consentReturn: z.boolean(), consentInfo: z.boolean() }).safeParse(await context.req.json().catch(() => null)); if (!body.success) return context.json({ error: 'dados inválidos' }, 400); const { error } = await auth.client.rpc('registrar_consentimentos_cidadao', { p_cidadao_id: context.req.param('id'), p_retorno: body.data.consentReturn, p_informativo: body.data.consentInfo }); if (error) return context.json({ error: 'não foi possível registrar os consentimentos' }, 400); return context.json({ ok: true }) })

function oauthPage(origin: string, success: boolean, message: string, clearCookie = false) {
  const safeOrigin = JSON.stringify(origin || 'null').replace(/</g, '\\u003c')
  const safeMessage = JSON.stringify(message).replace(/</g, '\\u003c')
  const payload = success ? `{ source: 'gabinete-google-oauth', ok: true }` : `{ source: 'gabinete-google-oauth', ok: false, message: ${safeMessage} }`
  const headers = new Headers({ 'Content-Type': 'text/html; charset=UTF-8', 'Cache-Control': 'no-store' })
  if (clearCookie) headers.set('Set-Cookie', 'gabinete_google_oauth_state=; Max-Age=0; Path=/v1/integracoes/google; HttpOnly; Secure; SameSite=Lax')
  return new Response(`<!doctype html><meta charset="utf-8"><title>Google — Gabinete</title><body style="font-family:system-ui;padding:32px;color:#18322f"><p>${success ? 'Conta Google conectada. Esta janela pode ser fechada.' : 'Não foi possível conectar a conta Google.'}</p><script>window.opener?.postMessage(${payload}, ${safeOrigin});window.setTimeout(() => window.close(), 700);</script>`, { headers })
}

function readCookie(header: string | undefined, name: string) { return header?.split(';').map((item) => item.trim()).find((item) => item.startsWith(`${name}=`))?.slice(name.length + 1) }

function documentError(context: AppContext, cause: unknown) {
  const message = cause instanceof Error ? cause.message : ''
  const safe = /conecte|configurad|modelo não encontrado|demanda não encontrada|documento não encontrado|refresh token|service role/i.test(message) ? message : 'não foi possível concluir a operação de documentos'
  return context.json({ error: safe }, 400)
}

app.get('/v1/integracoes/google/callback', async (context) => {
  const code = context.req.query('code')
  const state = context.req.query('state')
  const oauthError = context.req.query('error')
  if (oauthError || !code || !state || !context.env.GOOGLE_OAUTH_STATE_SECRET) return oauthPage(context.env.CORS_ORIGIN, false, 'autorização cancelada', true)
  const verified = await verifyOAuthState(state, context.env.GOOGLE_OAUTH_STATE_SECRET)
  const stateHash = await hashOAuthState(state)
  if (!verified || readCookie(context.req.header('Cookie'), 'gabinete_google_oauth_state') !== stateHash) return oauthPage(context.env.CORS_ORIGIN, false, 'estado OAuth inválido ou expirado', true)
  try {
    const userId = await consumeOAuthState(context.env, stateHash)
    if (!userId) return oauthPage(context.env.CORS_ORIGIN, false, 'estado OAuth já utilizado ou expirado', true)
    const token = await exchangeGoogleCode(context.env, code)
    const userInfo = await fetchGoogleUserInfo(token.access_token)
    await saveGoogleConnection(context.env, userId, token, userInfo)
    return oauthPage(context.env.CORS_ORIGIN, true, 'conta conectada', true)
  } catch {
    return oauthPage(context.env.CORS_ORIGIN, false, 'não foi possível concluir a autorização', true)
  }
})

app.get('/v1/integracoes/google/iniciar', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!context.env.GOOGLE_OAUTH_STATE_SECRET) return context.json({ error: 'OAuth do Google não configurado no Worker' }, 503)
  try {
    const state = await createOAuthState(context.env.GOOGLE_OAUTH_STATE_SECRET)
    await saveOAuthState(context.env, await hashOAuthState(state), auth.user.id)
    context.header('Set-Cookie', `gabinete_google_oauth_state=${await hashOAuthState(state)}; Max-Age=600; Path=/v1/integracoes/google; HttpOnly; Secure; SameSite=Lax`)
    return context.json({ authUrl: googleAuthorizationUrl(context.env, state) })
  } catch (cause) { return documentError(context, cause) }
})

app.get('/v1/integracoes/google/estado', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  try { return context.json({ data: await googleConnectionStatus(auth, context.env) }) } catch (cause) { return documentError(context, cause) }
})

app.post('/v1/integracoes/google/estrutura', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  try { return context.json({ data: await ensureDriveStructure(auth, context.env) }) } catch (cause) { return documentError(context, cause) }
})

app.post('/v1/integracoes/google/desconectar', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  try { await revokeGoogleConnection(context.env, auth.user.id); return context.json({ ok: true }) } catch (cause) { return documentError(context, cause) }
})

app.get('/v1/documentos/modelos', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  try { return context.json({ data: await listModels(auth) }) } catch (cause) { return documentError(context, cause) }
})

app.post('/v1/documentos/modelos', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  const body = z.object({ name: z.string().trim().min(2).max(120), type: z.string().trim().min(2).max(80), driveFileId: z.string().trim().min(10).max(180), driveFolderId: z.string().trim().max(180).optional(), placeholders: z.array(z.string().regex(/^[A-Z0-9_]{1,80}$/)).max(60).default([]) }).safeParse(await context.req.json().catch(() => null))
  if (!body.success) return context.json({ error: 'dados inválidos', fields: body.error.flatten().fieldErrors }, 400)
  try { return context.json({ data: await createModel(auth, context.env, body.data) }, 201) } catch (cause) { return documentError(context, cause) }
})

app.get('/v1/documentos', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  try { return context.json({ data: await listDocuments(auth) }) } catch (cause) { return documentError(context, cause) }
})

const documentInputSchema = z.object({ modelId: z.string().uuid(), demandId: z.string().uuid().optional(), title: z.string().trim().max(180).optional(), variables: z.record(z.string(), z.string().max(4000)).optional(), observation: z.string().trim().max(1000).optional() })

app.post('/v1/documentos', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  const body = documentInputSchema.safeParse(await context.req.json().catch(() => null))
  if (!body.success) return context.json({ error: 'dados inválidos', fields: body.error.flatten().fieldErrors }, 400)
  try { return context.json({ data: await generateDocument(auth, context.env, body.data) }, 201) } catch (cause) { return documentError(context, cause) }
})

app.post('/v1/documentos/:id/versoes', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  const body = z.object({ variables: z.record(z.string(), z.string().max(4000)).optional(), observation: z.string().trim().max(1000).optional() }).safeParse(await context.req.json().catch(() => ({})))
  if (!body.success) return context.json({ error: 'dados inválidos' }, 400)
  const { data: current, error } = await auth.client.from('documentos').select('modelo_id,demanda_id,titulo').eq('id', context.req.param('id')).is('excluido_em', null).maybeSingle()
  if (error || !current) return context.json({ error: 'documento não encontrado' }, 404)
  try { return context.json({ data: await generateDocument(auth, context.env, { modelId: current.modelo_id, demandId: current.demanda_id ?? undefined, title: current.titulo, documentId: context.req.param('id'), variables: body.data.variables, observation: body.data.observation }) }) } catch (cause) { return documentError(context, cause) }
})

const aiTypeSchema = z.enum(['resposta_cidadao', 'oficio_encaminhamento', 'resumo_interno'])
const aiPreviewInputSchema = z.object({ demandId: z.string().uuid(), type: aiTypeSchema, instruction: z.string().trim().max(600).optional() })
const aiRoles: Role[] = ['administrador', 'chefe_gabinete', 'assessor_legislativo', 'vereador']

function canUseAi(auth: Authenticated) { return aiRoles.includes(auth.role) }

function aiError(context: AppContext, cause: unknown) {
  const message = cause instanceof Error ? cause.message : ''
  const safe = /Gemini não configurado|pré-visualização Gemini|demanda não encontrada|não foi possível registrar/i.test(message) ? message : 'não foi possível gerar a pré-visualização'
  return context.json({ error: safe }, /configurado/i.test(safe) ? 503 : 400)
}

app.get('/v1/ia/geracoes', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!canUseAi(auth)) return context.json({ error: 'papel não autorizado para o Assistente IA' }, 403)
  const { data, error } = await auth.client.from('ia_geracoes').select('id,demanda_id,tipo,entrada_sanitizada,conteudo_gerado,modelo,status,erro,confirmado_em,criado_em,atualizado_em').is('excluido_em', null).order('criado_em', { ascending: false }).limit(50)
  if (error) return context.json({ error: 'não foi possível carregar as pré-visualizações' }, 500)
  return context.json({ data: data ?? [] })
})

app.post('/v1/ia/previsualizacoes', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!canUseAi(auth)) return context.json({ error: 'papel não autorizado para o Assistente IA' }, 403)
  const parsed = aiPreviewInputSchema.safeParse(await context.req.json().catch(() => null))
  if (!parsed.success) return context.json({ error: 'dados inválidos', fields: parsed.error.flatten().fieldErrors }, 400)
  const { data: demand, error: demandError } = await auth.client.from('demandas').select('id,descricao,status,local_bairro_outro,temas(nome),bairros(nome)').eq('id', parsed.data.demandId).is('excluido_em', null).maybeSingle()
  if (demandError || !demand) return context.json({ error: 'demanda não encontrada' }, 404)
  const row = demand as any
  const contextData = sanitizeDemandContext({ tipo: parsed.data.type as AiDraftType, tema: row.temas?.nome, descricao: row.descricao, bairro: row.bairros?.nome ?? row.local_bairro_outro, status: row.status, instrucao: parsed.data.instruction })
  const model = context.env.GEMINI_MODEL || 'gemini-2.5-flash'
  const writer = serviceClient(context.env)
  if (!writer) return context.json({ error: 'service role do Supabase não configurado no Worker' }, 503)
  const { data: createdId, error: insertError } = await writer.rpc('criar_ia_geracao', { p_usuario_id: auth.user.id, p_demanda_id: parsed.data.demandId, p_tipo: parsed.data.type, p_entrada_sanitizada: contextData, p_modelo: model })
  if (insertError || !createdId) return context.json({ error: 'não foi possível registrar a pré-visualização' }, 500)
  try {
    const generated = await generateGeminiDraft(context.env, contextData)
    const { error: updateError } = await writer.rpc('concluir_ia_geracao', { p_usuario_id: auth.user.id, p_geracao_id: createdId, p_conteudo: generated.text })
    const { data: updated } = await auth.client.from('ia_geracoes').select('id,demanda_id,tipo,entrada_sanitizada,conteudo_gerado,modelo,status,erro,confirmado_em,criado_em,atualizado_em').eq('id', createdId).single()
    if (updateError || !updated) throw new Error('não foi possível registrar a pré-visualização')
    return context.json({ data: updated }, 201)
  } catch (cause) {
    await writer.rpc('falhar_ia_geracao', { p_usuario_id: auth.user.id, p_geracao_id: createdId, p_erro: 'falha controlada na geração Gemini' })
    return aiError(context, cause)
  }
})

app.post('/v1/ia/previsualizacoes/:id/confirmar', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!canUseAi(auth)) return context.json({ error: 'papel não autorizado para o Assistente IA' }, 403)
  const writer = serviceClient(context.env)
  if (!writer) return context.json({ error: 'service role do Supabase não configurado no Worker' }, 503)
  const { error } = await writer.rpc('confirmar_ia_geracao', { p_usuario_id: auth.user.id, p_geracao_id: context.req.param('id') })
  const { data } = await auth.client.from('ia_geracoes').select('id,demanda_id,tipo,conteudo_gerado,modelo,status,confirmado_em,criado_em,atualizado_em').eq('id', context.req.param('id')).maybeSingle()
  if (error || !data) return context.json({ error: 'pré-visualização não encontrada ou já encerrada' }, 409)
  return context.json({ data })
})

app.post('/v1/ia/previsualizacoes/:id/descartar', async (context) => {
  const auth = await authenticated(context)
  if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!canUseAi(auth)) return context.json({ error: 'papel não autorizado para o Assistente IA' }, 403)
  const writer = serviceClient(context.env)
  if (!writer) return context.json({ error: 'service role do Supabase não configurado no Worker' }, 503)
  const { error } = await writer.rpc('descartar_ia_geracao', { p_usuario_id: auth.user.id, p_geracao_id: context.req.param('id') })
  const { data } = await auth.client.from('ia_geracoes').select('id,status,atualizado_em').eq('id', context.req.param('id')).maybeSingle()
  if (error || !data) return context.json({ error: 'pré-visualização não encontrada ou já encerrada' }, 409)
  return context.json({ data })
})

const whatsappMessageSchema = z.object({ audience: z.enum(['todos','bairro','cidadao']), neighborhood: z.string().trim().max(120).optional(), citizenId: z.string().uuid().optional(), title: z.string().trim().min(1).max(180), text: z.string().trim().min(1).max(4000), attachment: z.object({ nome: z.string().trim().min(1).max(180), mime: z.string().trim().max(120), data: z.string().max(7000000) }).nullable().optional(), idempotency: z.string().trim().min(8).max(180) })
app.get('/v1/whatsapp/mensagens', async (context) => {
  const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!['administrador','chefe_gabinete','assessor_legislativo','recepcao','vereador'].includes(auth.role)) return context.json({ error: 'papel não autorizado' }, 403)
  const { data, error } = await auth.client.from('whatsapp_mensagens').select('id,demanda_id,cidadao_id,tipo,titulo,texto,anexo,status,tentativa,erro_resumido,agendada_para,enviada_em,entregue_em,criado_em').is('excluido_em', null).order('criado_em', { ascending: false }).limit(100)
  if (error) return context.json({ error: 'não foi possível carregar a fila de mensagens' }, 500)
  return context.json({ data: data ?? [] })
})
app.post('/v1/whatsapp/mensagens', async (context) => {
  const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!['administrador','chefe_gabinete','assessor_legislativo'].includes(auth.role)) return context.json({ error: 'papel não autorizado para enfileirar mensagens' }, 403)
  const body = whatsappMessageSchema.safeParse(await context.req.json().catch(() => null)); if (!body.success) return context.json({ error: 'dados inválidos' }, 400)
  const { data, error } = await auth.client.rpc('enfileirar_whatsapp_publico', { p_publico: body.data.audience, p_bairro: body.data.neighborhood ?? null, p_cidadao_id: body.data.citizenId ?? null, p_titulo: body.data.title, p_texto: body.data.text, p_anexo: body.data.attachment ?? null, p_idempotencia: body.data.idempotency })
  if (error) return context.json({ error: /consentimento/i.test(error.message) ? 'não há consentimento ativo para retorno' : 'não foi possível enfileirar a mensagem' }, 400)
  return context.json({ data }, 201)
})
app.get('/v1/whatsapp/sessao', async (context) => {
  const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!['administrador','chefe_gabinete','assessor_legislativo','vereador'].includes(auth.role)) return context.json({ error: 'papel não autorizado' }, 403)
  const { data, error } = await auth.client.from('whatsapp_sessoes').select('nome,telefone,status,ultima_conexao_em,ultima_atividade_em,motivo_status,qr_code,qr_expira_em,codigo_acesso,codigo_expira_em,solicitacao_codigo_em').eq('nome', 'Baileys institucional').is('excluido_em', null).maybeSingle()
  if (error) return context.json({ error: 'não foi possível consultar a sessão WhatsApp' }, 500)
  const expired = !data?.qr_expira_em || new Date(data.qr_expira_em).getTime() <= Date.now()
  const pairingExpired = !data?.codigo_expira_em || new Date(data.codigo_expira_em).getTime() <= Date.now()
  return context.json({ data: data ? { name: data.nome, phone: data.telefone, status: data.status, lastConnectionAt: data.ultima_conexao_em, lastActivityAt: data.ultima_atividade_em, reason: data.motivo_status, qr: expired ? null : data.qr_code, qrExpiresAt: expired ? null : data.qr_expira_em, pairingCode: pairingExpired ? null : data.codigo_acesso, pairingCodeExpiresAt: pairingExpired ? null : data.codigo_expira_em, pairingRequestedAt: data.solicitacao_codigo_em } : { name: 'Baileys institucional', status: 'desconectada', qr: null, qrExpiresAt: null, pairingCode: null, pairingCodeExpiresAt: null } })
})
app.post('/v1/whatsapp/sessao/codigo', async (context) => {
  const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!['administrador','chefe_gabinete','assessor_legislativo','vereador'].includes(auth.role)) return context.json({ error: 'papel não autorizado' }, 403)
  const service = serviceClient(context.env); if (!service) return context.json({ error: 'service role do Supabase não configurado no Worker' }, 503)
  const now = new Date().toISOString()
  const { error } = await service.from('whatsapp_sessoes').upsert({ nome: 'Baileys institucional', status: 'aguardando_qr', solicitacao_codigo_em: now, codigo_acesso: null, codigo_expira_em: null, motivo_status: 'Solicitação de novo código enviada ao worker Baileys.' }, { onConflict: 'nome' })
  if (error) return context.json({ error: 'não foi possível solicitar um novo código de acesso' }, 500)
  return context.json({ data: { requestedAt: now, message: 'Solicitação registrada. O código aparecerá quando o worker Baileys responder.' } }, 202)
})
app.get('/v1/whatsapp/modelos', async (context) => {
  const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!['administrador','chefe_gabinete','assessor_legislativo','vereador'].includes(auth.role)) return context.json({ error: 'papel não autorizado' }, 403)
  const { data, error } = await auth.client.from('whatsapp_modelos_mensagem').select('id,evento,nome,ativo,atraso_minutos,texto,atualizado_em').order('evento')
  if (error) return context.json({ error: 'não foi possível carregar modelos de mensagens' }, 500)
  return context.json({ data: data ?? [] })
})
app.patch('/v1/whatsapp/modelos/:evento', async (context) => {
  const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!['administrador','chefe_gabinete'].includes(auth.role)) return context.json({ error: 'somente administradores podem configurar mensagens' }, 403)
  const evento = z.enum(['cadastro','visita','demanda_criada','demanda_status','prazo_3_dias','vencimento']).safeParse(context.req.param('evento'))
  const body = z.object({ name: z.string().trim().min(3).max(120), enabled: z.boolean(), delayMinutes: z.number().int().min(0).max(10080), text: z.string().trim().min(1).max(4000) }).safeParse(await context.req.json().catch(() => null))
  if (!evento.success || !body.success) return context.json({ error: 'configuração de mensagem inválida' }, 400)
  const { data, error } = await auth.client.rpc('salvar_modelo_whatsapp', { p_evento: evento.data, p_nome: body.data.name, p_ativo: body.data.enabled, p_atraso_minutos: body.data.delayMinutes, p_texto: body.data.text })
  if (error) return context.json({ error: 'não foi possível salvar o modelo de mensagem' }, 400)
  return context.json({ data })
})
app.post('/v1/whatsapp/webhook', async (context) => {
  const token = context.req.header('X-WhatsApp-Job-Token'); if (!context.env.WHATSAPP_JOB_TOKEN || token !== context.env.WHATSAPP_JOB_TOKEN) return context.json({ error: 'não autorizado' }, 401)
  const body = z.object({ event: z.enum(['status','optout']), phone: z.string().regex(/^\+55\d{10,11}$/), messageId: z.string().uuid().optional(), status: z.enum(['enviada','entregue','falha','cancelada']).optional(), providerId: z.string().max(200).optional(), error: z.string().max(300).optional() }).safeParse(await context.req.json().catch(() => null)); if (!body.success) return context.json({ error: 'evento inválido' }, 400)
  const writer = serviceClient(context.env); if (!writer) return context.json({ error: 'service role não configurado' }, 503)
  if (body.data.event === 'optout') { const { error } = await writer.rpc('registrar_optout_whatsapp', { p_telefone: body.data.phone }); if (error) return context.json({ error: 'não foi possível registrar opt-out' }, 400); return context.json({ ok: true }) }
  if (!body.data.messageId || !body.data.status) return context.json({ error: 'mensagem e status são obrigatórios' }, 400)
  const { error } = await writer.rpc('registrar_status_whatsapp', { p_mensagem_id: body.data.messageId, p_status: body.data.status, p_provider_id: body.data.providerId ?? null, p_erro: body.data.error ?? null }); if (error) return context.json({ error: 'não foi possível registrar status' }, 400)
  return context.json({ ok: true })
})
app.get('/v1/informativos', async (context) => {
  const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!['administrador','chefe_gabinete','assessor_legislativo','vereador'].includes(auth.role)) return context.json({ error: 'papel não autorizado' }, 403)
  const { data, error } = await auth.client.from('informativos').select('id,titulo,texto,status,agendado_para,checklist,motivo_bloqueio,aprovado_em,criado_em').is('excluido_em', null).order('criado_em', { ascending: false }).limit(50); if (error) return context.json({ error: 'não foi possível carregar informativos' }, 500); return context.json({ data: data ?? [] })
})
app.post('/v1/informativos', async (context) => {
  const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401)
  if (!['administrador','chefe_gabinete','assessor_legislativo','vereador'].includes(auth.role)) return context.json({ error: 'papel não autorizado' }, 403)
  const body = z.object({ title: z.string().trim().min(3).max(180), text: z.string().trim().min(20).max(4000) }).safeParse(await context.req.json().catch(() => null)); if (!body.success) return context.json({ error: 'dados inválidos' }, 400)
  const { data, error } = await auth.client.rpc('salvar_informativo', { p_titulo: body.data.title, p_texto: body.data.text, p_checklist: {} }); if (error) return context.json({ error: 'não foi possível salvar o informativo' }, 400); return context.json({ data }, 201)
})
app.post('/v1/informativos/:id/aprovar', async (context) => {
  const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401)
  const body = z.object({ checklist: z.object({ texto_institucional: z.boolean(), sem_pedido_voto: z.boolean(), sem_dados_pessoais: z.boolean(), revisao_juridica: z.boolean() }) }).safeParse(await context.req.json().catch(() => null)); if (!body.success) return context.json({ error: 'checklist inválido' }, 400)
  const { data, error } = await auth.client.rpc('aprovar_informativo', { p_id: context.req.param('id'), p_checklist: body.data.checklist }); if (error) return context.json({ error: /defeso/i.test(error.message) ? 'informativo bloqueado por período de defeso' : 'não foi possível aprovar o informativo' }, 400); return context.json({ data })
})
app.post('/v1/informativos/:id/agendar', async (context) => {
  const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401)
  const body = z.object({ scheduledFor: z.string().datetime() }).safeParse(await context.req.json().catch(() => null)); if (!body.success) return context.json({ error: 'data de agendamento inválida' }, 400)
  const { data, error } = await auth.client.rpc('agendar_informativo', { p_id: context.req.param('id'), p_agendado_para: body.data.scheduledFor }); if (error) return context.json({ error: 'não foi possível agendar o informativo' }, 400); return context.json({ data })
})
app.get('/v1/governanca/solicitacoes', async (context) => {
  const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401)
  const { data, error } = await auth.client.from('solicitacoes_titular').select('id,cidadao_id,tipo,descricao,status,prazo_resposta,atendida_em,criado_em').is('excluido_em', null).order('criado_em', { ascending: false }).limit(100); if (error) return context.json({ error: 'não foi possível carregar solicitações' }, 500); return context.json({ data: data ?? [] })
})
app.post('/v1/governanca/solicitacoes', async (context) => {
  const auth = await authenticated(context); if (!auth) return context.json({ error: 'não autenticado' }, 401)
  const body = z.object({ citizenId: z.string().uuid(), type: z.enum(['acesso','correcao','revogacao','exclusao','portabilidade']), description: z.string().trim().min(3).max(2000) }).safeParse(await context.req.json().catch(() => null)); if (!body.success) return context.json({ error: 'dados inválidos' }, 400)
  const { data, error } = await auth.client.rpc('registrar_solicitacao_titular', { p_cidadao_id: body.data.citizenId, p_tipo: body.data.type, p_descricao: body.data.description }); if (error) return context.json({ error: 'não foi possível registrar a solicitação' }, 400); return context.json({ data }, 201)
})
app.patch('/v1/governanca/solicitacoes/:id', async (context) => {
  const auth = await authenticated(context); if (!auth || !['administrador','chefe_gabinete'].includes(auth.role)) return context.json({ error: 'não autorizado' }, 403)
  const body = z.object({ status: z.enum(['recebida','em_analise','atendida','negada','cancelada']), observation: z.string().max(2000).optional() }).safeParse(await context.req.json().catch(() => null)); if (!body.success) return context.json({ error: 'dados inválidos' }, 400)
  const { error } = await auth.client.rpc('atualizar_solicitacao_titular', { p_id: context.req.param('id'), p_status: body.data.status, p_observacao: body.data.observation ?? null }); if (error) return context.json({ error: 'não foi possível atualizar a solicitação' }, 400); return context.json({ ok: true })
})
app.get('/v1/governanca/auditoria', async (context) => {
  const auth = await authenticated(context); if (!auth || !['administrador','chefe_gabinete'].includes(auth.role)) return context.json({ error: 'não autorizado' }, 403)
  const { data, error } = await auth.client.from('auditoria_eventos').select('id,usuario_id,acao,entidade,entidade_id,resultado,detalhes_minimos,criado_em').order('criado_em', { ascending: false }).limit(200); if (error) return context.json({ error: 'não foi possível carregar auditoria' }, 500); return context.json({ data: data ?? [] })
})
app.get('/v1/governanca/backups', async (context) => {
  const auth = await authenticated(context); if (!auth || !['administrador','chefe_gabinete'].includes(auth.role)) return context.json({ error: 'não autorizado' }, 403)
  const { data, error } = await auth.client.from('backup_execucoes').select('id,tipo,status,checksum,iniciado_em,concluido_em,erro_resumido,criado_em').order('criado_em', { ascending: false }).limit(50); if (error) return context.json({ error: 'não foi possível carregar backups' }, 500); return context.json({ data: data ?? [] })
})

export default app
