from pathlib import Path
p=Path('/home/ubuntu/gabinete/apps/api/src/index.ts')
s=p.read_text()
needle="app.get('/v1/me', async (context) => {"
insert="""app.get('/v1/usuarios', async (context) => {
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
"""
if needle not in s: raise SystemExit('needle not found')
p.write_text(s.replace(needle,insert+needle,1))
print('updated',p)
