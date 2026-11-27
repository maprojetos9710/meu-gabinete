import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import { decryptSecret, encryptSecret, googleBinary, googleFileUrl, googleJson, refreshGoogleAccessToken, uploadGooglePdf, type DriveFile, type GoogleEnv, type GoogleTokenResponse, type GoogleUserInfo } from './google'

export type DocumentEnv = GoogleEnv & {
  SUPABASE_URL?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
}

export type DocumentAuth = {
  client: SupabaseClient
  user: User
  role: string
  name: string
}

type FolderKey = 'raiz' | 'modelos' | 'gerados'
type FolderRow = { chave: FolderKey; drive_id: string; nome: string }

type ModelRow = {
  id: string
  nome: string
  tipo_documento: string
  drive_file_id: string
  drive_folder_id: string | null
  placeholders: unknown
  ativo: boolean
}

type DemandRow = {
  id: string
  protocolo: string
  descricao: string
  local_logradouro: string
  local_bairro_outro: string | null
  prazo_atual: string
  status: string
  cidadaos?: { nome_completo: string; telefone: string; logradouro: string; numero: string; complemento: string | null; email: string | null; bairros?: { nome: string } | null } | null
  temas?: { nome: string } | null
  bairros?: { nome: string } | null
}

function adminClient(env: DocumentEnv) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('service role do Supabase não configurado')
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
}

function googleConfigured(env: DocumentEnv) {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REDIRECT_URI && env.GOOGLE_OAUTH_STATE_SECRET && env.GOOGLE_TOKEN_ENCRYPTION_KEY)
}

export async function saveGoogleConnection(env: DocumentEnv, userId: string, token: GoogleTokenResponse, userInfo: GoogleUserInfo) {
  if (!env.GOOGLE_TOKEN_ENCRYPTION_KEY) throw new Error('cifra do Google não configurada')
  const client = adminClient(env)
  const { data: user } = await client.from('usuarios').select('id,ativo,excluido_em').eq('id', userId).maybeSingle()
  if (!user?.ativo || user.excluido_em) throw new Error('usuário do gabinete inativo')
  const encryptedRefreshToken = token.refresh_token ? await encryptSecret(token.refresh_token, env.GOOGLE_TOKEN_ENCRYPTION_KEY) : null
  const { data: current } = await client.from('google_conexoes').select('refresh_token_cifrado').eq('usuario_id', userId).is('excluido_em', null).maybeSingle()
  const refreshToken = encryptedRefreshToken || current?.refresh_token_cifrado
  if (!refreshToken) throw new Error('o Google não retornou refresh token; autorize novamente')
  const { error } = await client.from('google_conexoes').upsert({ usuario_id: userId, conta_email: userInfo.email, refresh_token_cifrado: refreshToken, escopos: token.scope?.split(' ') ?? [], conectado_em: new Date().toISOString(), revogado_em: null, excluido_em: null }, { onConflict: 'usuario_id' })
  if (error) throw new Error('não foi possível guardar a conexão Google')
}

export async function saveOAuthState(env: DocumentEnv, stateHash: string, userId: string) {
  await adminClient(env).from('google_oauth_states').insert({ state_hash: stateHash, usuario_id: userId, expira_em: new Date(Date.now() + 10 * 60 * 1000).toISOString() })
}

export async function consumeOAuthState(env: DocumentEnv, stateHash: string) {
  const { data, error } = await adminClient(env).rpc('consumir_google_oauth_state', { p_state_hash: stateHash })
  if (error) throw new Error('não foi possível validar o estado OAuth')
  return data as string | null
}

export async function googleConnectionStatus(auth: DocumentAuth, env: DocumentEnv) {
  const { data } = await adminClient(env).from('google_conexoes').select('conta_email,conectado_em,ultimo_uso_em,revogado_em').eq('usuario_id', auth.user.id).is('excluido_em', null).maybeSingle()
  return data ? { connected: !data.revogado_em, email: data.conta_email, connectedAt: data.conectado_em, lastUsedAt: data.ultimo_uso_em } : { connected: false }
}

export async function googleAccessToken(auth: DocumentAuth, env: DocumentEnv) {
  if (!googleConfigured(env) || !env.GOOGLE_TOKEN_ENCRYPTION_KEY) throw new Error('integração Google não configurada no Worker')
  const { data: connection } = await adminClient(env).from('google_conexoes').select('refresh_token_cifrado').eq('usuario_id', auth.user.id).is('excluido_em', null).maybeSingle()
  if (!connection?.refresh_token_cifrado) throw new Error('conecte uma conta Google antes de usar documentos')
  const refreshToken = await decryptSecret(connection.refresh_token_cifrado, env.GOOGLE_TOKEN_ENCRYPTION_KEY)
  const accessToken = await refreshGoogleAccessToken(env, refreshToken)
  try { await adminClient(env).from('google_conexoes').update({ ultimo_uso_em: new Date().toISOString() }).eq('usuario_id', auth.user.id) } catch { /* a operação principal não depende do indicador de uso */ }
  return accessToken
}

export async function revokeGoogleConnection(env: DocumentEnv, userId: string) {
  const client = adminClient(env)
  const { data: connection } = await client.from('google_conexoes').select('refresh_token_cifrado').eq('usuario_id', userId).is('excluido_em', null).maybeSingle()
  if (connection?.refresh_token_cifrado && env.GOOGLE_TOKEN_ENCRYPTION_KEY) {
    try {
      const refreshToken = await decryptSecret(connection.refresh_token_cifrado, env.GOOGLE_TOKEN_ENCRYPTION_KEY)
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refreshToken)}`, { method: 'POST' })
    } catch { /* mesmo revogado no Google, o registro local deve ser encerrado */ }
  }
  await client.from('google_conexoes').update({ revogado_em: new Date().toISOString(), excluido_em: new Date().toISOString() }).eq('usuario_id', userId)
}

async function ensureDriveFolder(accessToken: string, name: string, parentId?: string) {
  const parentClause = parentId ? `'${parentId}' in parents and ` : ''
  const query = `${parentClause}name = '${name.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  const list = await googleJson<{ files: DriveFile[] }>(accessToken, `https://www.googleapis.com/drive/v3/files?${new URLSearchParams({ q: query, spaces: 'drive', pageSize: '1', fields: 'files(id,name,mimeType,webViewLink)' }).toString()}`)
  if (list.files?.[0]?.id) return list.files[0]
  return googleJson<DriveFile>(accessToken, 'https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,webViewLink', { method: 'POST', body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', ...(parentId ? { parents: [parentId] } : {}) }) })
}

export async function ensureDriveStructure(auth: DocumentAuth, env: DocumentEnv) {
  const accessToken = await googleAccessToken(auth, env)
  const client = adminClient(env)
  const names: Record<FolderKey, string> = { raiz: 'Gabinete — Documentos', modelos: 'Modelos', gerados: 'Gerados' }
  const result: FolderRow[] = []
  const root = await ensureDriveFolder(accessToken, names.raiz)
  result.push({ chave: 'raiz', drive_id: root.id, nome: names.raiz })
  const modelos = await ensureDriveFolder(accessToken, names.modelos, root.id)
  result.push({ chave: 'modelos', drive_id: modelos.id, nome: names.modelos })
  const gerados = await ensureDriveFolder(accessToken, names.gerados, root.id)
  result.push({ chave: 'gerados', drive_id: gerados.id, nome: names.gerados })
  for (const folder of result) await client.from('google_pastas').upsert({ usuario_id: auth.user.id, chave: folder.chave, drive_id: folder.drive_id, nome: folder.nome, criado_por: auth.user.id, excluido_em: null }, { onConflict: 'usuario_id,chave' })
  return result
}

async function validateModelFile(accessToken: string, fileId: string, modelsFolderId: string) {
  const file = await googleJson<DriveFile & { trashed?: boolean }>(accessToken, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?${new URLSearchParams({ fields: 'id,name,mimeType,parents,trashed', supportsAllDrives: 'false' }).toString()}`)
  if (file.trashed || file.mimeType !== 'application/vnd.google-apps.document' || !file.parents?.includes(modelsFolderId)) throw new Error('o modelo precisa ser um Google Docs ativo dentro da pasta Modelos')
  return file
}

async function actualPlaceholders(accessToken: string, model: ModelRow) {
  const document = await googleJson<unknown>(accessToken, `https://docs.googleapis.com/v1/documents/${encodeURIComponent(model.drive_file_id)}`)
  const found = [...new Set(Array.from(JSON.stringify(document).matchAll(/\{\{([A-Z0-9_]{1,80})\}\}/g), (match) => match[1]))]
  const expected = Array.isArray(model.placeholders) ? model.placeholders.filter((item): item is string => typeof item === 'string' && /^[A-Z0-9_]{1,80}$/.test(item)) : []
  return found.length ? found : expected
}

async function generatedFolder(auth: DocumentAuth, env: DocumentEnv, year = new Date().getFullYear()) {
  const accessToken = await googleAccessToken(auth, env)
  const client = adminClient(env)
  const { data: generated } = await client.from('google_pastas').select('drive_id').eq('usuario_id', auth.user.id).eq('chave', 'gerados').is('excluido_em', null).maybeSingle()
  const parentId = generated?.drive_id || (await ensureDriveStructure(auth, env)).find((folder) => folder.chave === 'gerados')?.drive_id
  if (!parentId) throw new Error('pasta Gerados não encontrada no Google Drive')
  const annual = await ensureDriveFolder(accessToken, String(year), parentId)
  await client.from('google_pastas').upsert({ usuario_id: auth.user.id, chave: `gerados_${year}`, drive_id: annual.id, nome: `Gerados/${year}`, criado_por: auth.user.id, excluido_em: null }, { onConflict: 'usuario_id,chave' })
  return annual.id
}

function jsonValue(value: unknown) {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  return String(value)
}

async function demandVariables(auth: DocumentAuth, env: DocumentEnv, demandId: string | undefined) {
  const variables: Record<string, string> = { DATA_GERACAO: new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date()) }
  if (!demandId) return variables
  const { data, error } = await auth.client.from('demandas').select('id,protocolo,descricao,local_logradouro,local_bairro_outro,prazo_atual,status,cidadaos(nome_completo,telefone,logradouro,numero,complemento,email,bairros(nome)),temas(nome),bairros(nome)').eq('id', demandId).is('excluido_em', null).maybeSingle()
  if (error || !data) throw new Error('demanda não encontrada para gerar o documento')
  const demand = data as unknown as DemandRow
  const citizen = demand.cidadaos
  const fullName = citizen?.nome_completo ?? ''
  const localNeighborhood = demand.bairros?.nome ?? demand.local_bairro_outro ?? 'Outro'
  Object.assign(variables, {
    NOME_CIDADAO: fullName,
    PRIMEIRO_NOME: fullName.split(/\s+/)[0] ?? '',
    TELEFONE_CIDADAO: citizen?.telefone ?? '',
    ENDERECO_CIDADAO: citizen ? `${citizen.logradouro}, ${citizen.numero}${citizen.complemento ? `, ${citizen.complemento}` : ''}` : '',
    EMAIL_CIDADAO: citizen?.email ?? '',
    PROTOCOLO: demand.protocolo,
    TEMA: demand.temas?.nome ?? 'Outros',
    DESCRICAO: demand.descricao,
    LOCAL_PROBLEMA: demand.local_logradouro,
    BAIRRO_LOCAL: localNeighborhood,
    PRAZO: new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(`${demand.prazo_atual}T12:00:00Z`)),
    STATUS: demand.status,
  })
  const { data: config } = await auth.client.from('configuracoes').select('chave,valor').in('chave', ['nome_camara', 'nome_vereador', 'cidade', 'telefone_gabinete', 'email_gabinete']).is('excluido_em', null)
  for (const item of config ?? []) variables[item.chave.toUpperCase()] = jsonValue(item.valor).replace(/^"|"$/g, '')
  return variables
}

function validateVariables(input: Record<string, unknown> | undefined) {
  const output: Record<string, string> = {}
  for (const [key, value] of Object.entries(input ?? {})) {
    if (!/^[A-Z0-9_]{1,80}$/.test(key) || Object.keys(output).length >= 60) continue
    const normalized = jsonValue(value)
    output[key] = normalized.slice(0, 4000)
  }
  return output
}

async function copyAndFill(accessToken: string, model: ModelRow, title: string, folderId: string, variables: Record<string, string>) {
  const copy = await googleJson<DriveFile>(accessToken, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(model.drive_file_id)}/copy?fields=id,name,mimeType,webViewLink`, { method: 'POST', body: JSON.stringify({ name: title, parents: [folderId] }) })
  const requests = Object.entries(variables).map(([key, value]) => ({ replaceAllText: { containsText: { text: `{{${key}}}`, matchCase: true }, replaceText: value } }))
  if (requests.length > 0) await googleJson(accessToken, `https://docs.googleapis.com/v1/documents/${encodeURIComponent(copy.id)}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests }) })
  const pdfBytes = await googleBinary(accessToken, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(copy.id)}/export?mimeType=application/pdf`)
  const pdf = await uploadGooglePdf(accessToken, folderId, `${title}.pdf`, pdfBytes)
  return { copy, pdf }
}

export async function listModels(auth: DocumentAuth) {
  const { data, error } = await auth.client.from('documentos_modelos').select('id,nome,tipo_documento,drive_file_id,drive_folder_id,placeholders,ativo,criado_em').is('excluido_em', null).order('nome')
  if (error) throw new Error('não foi possível carregar modelos')
  return data ?? []
}

export async function listDocuments(auth: DocumentAuth) {
  const { data, error } = await auth.client.from('documentos').select('id,titulo,tipo_documento,drive_doc_id,drive_pdf_id,status,versao_atual,criado_em,atualizado_em,modelo_id,demanda_id,cidadao_id,documentos_modelos(nome),demandas(protocolo)').is('excluido_em', null).order('criado_em', { ascending: false }).limit(100)
  if (error) throw new Error('não foi possível carregar documentos')
  return (data ?? []).map((row: any) => ({ ...row, drive_doc_url: googleFileUrl(row.drive_doc_id), drive_pdf_url: row.drive_pdf_id ? googleFileUrl(row.drive_pdf_id) : null, modelo_nome: row.documentos_modelos?.nome ?? 'Modelo', protocolo: row.demandas?.protocolo ?? null }))
}

export async function createModel(auth: DocumentAuth, env: DocumentEnv, input: { name: string; type: string; driveFileId: string; driveFolderId?: string; placeholders: string[] }) {
  const accessToken = await googleAccessToken(auth, env)
  const folders = await ensureDriveStructure(auth, env)
  const modelsFolderId = folders.find((folder) => folder.chave === 'modelos')?.drive_id as string
  const file = await validateModelFile(accessToken, input.driveFileId, modelsFolderId)
  const { data, error } = await auth.client.from('documentos_modelos').insert({ nome: input.name, tipo_documento: input.type, drive_file_id: input.driveFileId, drive_folder_id: input.driveFolderId || modelsFolderId, placeholders: input.placeholders, criado_por: auth.user.id }).select('id,nome,tipo_documento,drive_file_id,drive_folder_id,placeholders,ativo,criado_em').single()
  if (error || !data) throw new Error('não foi possível cadastrar o modelo')
  return { ...data, drive_file_name: file.name }
}

export async function generateDocument(auth: DocumentAuth, env: DocumentEnv, input: { modelId: string; demandId?: string; title?: string; variables?: Record<string, unknown>; documentId?: string; observation?: string }) {
  const { data: model, error: modelError } = await auth.client.from('documentos_modelos').select('id,nome,tipo_documento,drive_file_id,drive_folder_id,placeholders,ativo').eq('id', input.modelId).is('excluido_em', null).maybeSingle()
  if (modelError || !model?.ativo) throw new Error('modelo não encontrado ou inativo')
  const accessToken = await googleAccessToken(auth, env)
  const folders = await ensureDriveStructure(auth, env)
  const folderId = await generatedFolder(auth, env, new Date().getFullYear())
  const modelsFolderId = folders.find((folder) => folder.chave === 'modelos')?.drive_id as string
  await validateModelFile(accessToken, model.drive_file_id, modelsFolderId)
  const defaults = await demandVariables(auth, env, input.demandId)
  const placeholders = await actualPlaceholders(accessToken, model as ModelRow)
  const allVariables = { ...defaults, ...validateVariables(input.variables) }
  const variables = Object.fromEntries(placeholders.map((key) => [key, allVariables[key] ?? '']))
  const title = (input.title?.trim() || `${model.nome} — ${variables.PROTOCOLO || new Date().toISOString().slice(0, 10)}`).slice(0, 180)
  let documentId = input.documentId
  let version = 1
  if (documentId) {
    const { data: current, error } = await auth.client.from('documentos').select('id').eq('id', documentId).is('excluido_em', null).maybeSingle()
    if (error || !current) throw new Error('documento não encontrado')
    const { data, error: reserveError } = await auth.client.rpc('iniciar_versao_documento', { p_documento_id: documentId })
    if (reserveError || typeof data !== 'number') throw new Error('não foi possível reservar a nova versão')
    version = data
    const { error: pendingError } = await auth.client.from('documento_versoes').insert({ documento_id: documentId, numero: version, variaveis: variables, observacao: input.observation || null, criado_por: auth.user.id, status: 'gerando' })
    if (pendingError) throw new Error('não foi possível iniciar a nova versão')
  } else {
    const { data: demand } = input.demandId ? await auth.client.from('demandas').select('cidadao_id').eq('id', input.demandId).maybeSingle() : { data: null }
    const { data: created, error } = await auth.client.from('documentos').insert({ modelo_id: model.id, demanda_id: input.demandId || null, cidadao_id: demand?.cidadao_id || null, titulo: title, tipo_documento: model.tipo_documento, drive_folder_id: folderId, status: 'gerando', versao_atual: 1, criado_por: auth.user.id }).select('id').single()
    if (error || !created) throw new Error('não foi possível iniciar o documento')
    documentId = created.id
    const { error: pendingError } = await auth.client.from('documento_versoes').insert({ documento_id: documentId, numero: 1, variaveis: variables, observacao: input.observation || null, criado_por: auth.user.id, status: 'gerando' })
    if (pendingError) throw new Error('não foi possível iniciar a versão inicial')
  }
  try {
    const { copy, pdf } = await copyAndFill(accessToken, model as ModelRow, title, folderId, variables)
    const { error: versionError } = await auth.client.from('documento_versoes').update({ drive_doc_id: copy.id, drive_pdf_id: pdf.id, status: 'gerada', erro: null }).eq('documento_id', documentId).eq('numero', version)
    if (versionError) throw new Error('não foi possível registrar a versão gerada')
    const { data: updated, error: updateError } = await auth.client.from('documentos').update({ drive_doc_id: copy.id, drive_pdf_id: pdf.id, drive_folder_id: folderId, status: 'gerado' }).eq('id', documentId).select('id,titulo,tipo_documento,drive_doc_id,drive_pdf_id,status,versao_atual,criado_em,atualizado_em').single()
    if (updateError || !updated) throw new Error('não foi possível atualizar o documento')
    return { ...updated, drive_doc_url: googleFileUrl(copy.id), drive_pdf_url: googleFileUrl(pdf.id), version }
  } catch (cause) {
    const message = cause instanceof Error ? cause.message.slice(0, 500) : 'falha na geração'
    await auth.client.from('documento_versoes').update({ status: 'erro', erro: message }).eq('documento_id', documentId).eq('numero', version)
    await auth.client.from('documentos').update({ status: 'erro' }).eq('id', documentId)
    throw cause
  }
}
