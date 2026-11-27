from pathlib import Path
p=Path('/home/ubuntu/gabinete/apps/api/src/index.ts')
s=p.read_text()
s=s.replace("type Env = DocumentEnv & GeminiEnv & { SUPABASE_URL: string; SUPABASE_ANON_KEY: string; SUPABASE_SERVICE_ROLE_KEY?: string; CORS_ORIGIN: string; WHATSAPP_JOB_TOKEN?: string }", "type Env = DocumentEnv & GeminiEnv & { SUPABASE_URL: string; SUPABASE_ANON_KEY: string; SUPABASE_SERVICE_ROLE_KEY?: string; CORS_ORIGIN: string; WHATSAPP_JOB_TOKEN?: string; META_WHATSAPP_ACCESS_TOKEN?: string; META_WHATSAPP_PHONE_NUMBER_ID?: string; META_WHATSAPP_BUSINESS_ACCOUNT_ID?: string; META_WHATSAPP_VERIFY_TOKEN?: string; META_WHATSAPP_APP_SECRET?: string; META_WHATSAPP_API_VERSION?: string; META_WHATSAPP_WEBHOOK_URL?: string }")
needle="app.get('/v1/temas', async (context) => {"
insert=r'''function configString(value: unknown) { if (typeof value === 'string') { try { const parsed = JSON.parse(value); return typeof parsed === 'string' ? parsed : '' } catch { return value } } if (value && typeof value === 'object' && 'value' in value) return String((value as { value?: unknown }).value ?? ''); return '' }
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
  const payload = await context.req.json().catch(() => null)
  if (!payload || payload.object !== 'whatsapp_business_account') return context.json({ error: 'payload inválido' }, 400)
  // O processamento detalhado da fila deve ser idempotente; a resposta 200 evita reentregas da Meta enquanto o job registra o evento.
  return context.json({ ok: true })
})
'''
if needle not in s: raise SystemExit('needle not found')
s=s.replace(needle,insert+needle,1)
p.write_text(s)
print('updated',p)
