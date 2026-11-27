import { createClient } from '@supabase/supabase-js'
import { makeWASocket, DisconnectReason, useMultiFileAuthState, type WASocket } from '@whiskeysockets/baileys'
import fs from 'node:fs/promises'
import path from 'node:path'

/** Worker persistente: mantém a sessão Baileys e consome a fila do gabinete. */
type Env = { SUPABASE_URL: string; SUPABASE_SERVICE_ROLE_KEY: string; WHATSAPP_API_URL: string; WHATSAPP_JOB_TOKEN: string; BAILEYS_AUTH_DIR?: string; WHATSAPP_PAIRING_PHONE?: string }
const env = process.env as unknown as Env
for (const key of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'WHATSAPP_API_URL', 'WHATSAPP_JOB_TOKEN']) if (!env[key as keyof Env]) throw new Error(`variável obrigatória ausente: ${key}`)
const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const sessionName = 'Baileys institucional'
const authDir = env.BAILEYS_AUTH_DIR || path.resolve(process.cwd(), '.baileys-auth')
let socket: WASocket | null = null
let reconnecting = false
let lastPairingRequest = ''

type QueueJob = { id: string; telefone_destino: string; titulo?: string | null; texto: string; anexo?: { nome?: string; mime?: string; data?: string } | null }
async function notify(event: unknown) { await fetch(`${env.WHATSAPP_API_URL}/v1/whatsapp/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WhatsApp-Job-Token': env.WHATSAPP_JOB_TOKEN }, body: JSON.stringify(event) }) }
async function updateSession(patch: Record<string, unknown>) { const { error } = await supabase.from('whatsapp_sessoes').upsert({ nome: sessionName, ...patch }, { onConflict: 'nome' }); if (error) console.error('falha ao atualizar sessão', error.message) }
async function clearPairingCode() { await supabase.from('whatsapp_sessoes').update({ codigo_acesso: null, codigo_expira_em: null }).eq('nome', sessionName) }
async function sendJob(job: QueueJob) {
  if (!socket) throw new Error('sessão Baileys não conectada')
  const jid = `${job.telefone_destino.replace(/\D/g, '')}@s.whatsapp.net`
  const title = job.titulo ? `*${job.titulo}*\n\n` : ''
  if (!job.anexo?.data) { const result = await socket.sendMessage(jid, { text: `${title}${job.texto}` }); return result?.key?.id }
  const buffer = Buffer.from(job.anexo.data, 'base64')
  if (job.anexo.mime?.startsWith('image/')) { const result = await socket.sendMessage(jid, { image: buffer, caption: `${title}${job.texto}`, mimetype: job.anexo.mime }); return result?.key?.id }
  const result = await socket.sendMessage(jid, { document: buffer, mimetype: job.anexo.mime || 'application/octet-stream', fileName: job.anexo.nome || 'anexo', caption: `${title}${job.texto}` }); return result?.key?.id
}
async function processQueue() {
  try {
    if (socket) {
      const { data, error } = await supabase.rpc('reivindicar_fila_whatsapp', { p_limite: 20 }); if (error) throw error
      for (const job of (data || []) as QueueJob[]) { try { const providerId = await sendJob(job); await notify({ event: 'status', phone: job.telefone_destino, messageId: job.id, status: 'enviada', providerId, provider: 'baileys' }) } catch (cause) { await notify({ event: 'status', phone: job.telefone_destino, messageId: job.id, status: 'falha', error: cause instanceof Error ? cause.message : 'falha no Baileys', provider: 'baileys' }) } }
    }
  } catch (cause) { console.error('falha ao consultar fila', cause) }
  setTimeout(() => void processQueue(), 3000)
}
async function handlePairingRequest(sock: WASocket, requestAt: string) {
  if (requestAt <= lastPairingRequest) return
  lastPairingRequest = requestAt
  const phone = (env.WHATSAPP_PAIRING_PHONE || '').replace(/\D/g, '')
  if (!phone) { await updateSession({ status: 'erro', motivo_status: 'Configure WHATSAPP_PAIRING_PHONE para gerar o código de acesso.' }); return }
  try { const code = await sock.requestPairingCode(phone); await updateSession({ status: 'aguardando_qr', telefone: `+${phone}`, codigo_acesso: code, codigo_expira_em: new Date(Date.now() + 5 * 60_000).toISOString(), motivo_status: 'Digite este código no WhatsApp do telefone do gabinete.' }) } catch (cause) { await updateSession({ status: 'erro', motivo_status: cause instanceof Error ? cause.message : 'Não foi possível gerar o código de acesso.' }) }
}
async function watchPairingRequests(sock: WASocket) {
  try { const { data } = await supabase.from('whatsapp_sessoes').select('solicitacao_codigo_em').eq('nome', sessionName).maybeSingle(); if (data?.solicitacao_codigo_em) await handlePairingRequest(sock, data.solicitacao_codigo_em) } catch (cause) { console.error('falha ao consultar solicitação de pareamento', cause) }
  setTimeout(() => void watchPairingRequests(sock), 2000)
}
async function startSocket(): Promise<void> {
  if (reconnecting) return
  reconnecting = true
  try {
    await fs.mkdir(authDir, { recursive: true })
    const { state, saveCreds } = await useMultiFileAuthState(authDir)
    const next = makeWASocket({ auth: state, printQRInTerminal: false, markOnlineOnConnect: false })
    socket = next
    next.ev.on('creds.update', saveCreds)
    next.ev.on('connection.update', async ({ connection, lastDisconnect }) => {
      if (connection === 'open') { reconnecting = false; await updateSession({ status: 'conectada', telefone: next.user?.id?.split(':')[0] ? `+${next.user.id.split(':')[0]}` : undefined, ultima_conexao_em: new Date().toISOString(), ultima_atividade_em: new Date().toISOString(), motivo_status: null }); await clearPairingCode() }
      if (connection === 'close') { socket = null; const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode; const loggedOut = statusCode === DisconnectReason.loggedOut; await updateSession({ status: loggedOut ? 'desconectada' : 'erro', motivo_status: loggedOut ? 'Sessão encerrada. Gere um novo código de acesso.' : 'Sessão desconectada; tentando reconectar.' }); reconnecting = false; if (!loggedOut) setTimeout(() => void startSocket(), 3000) }
    })
    void watchPairingRequests(next)
  } catch (cause) { reconnecting = false; await updateSession({ status: 'erro', motivo_status: cause instanceof Error ? cause.message : 'Falha ao iniciar Baileys.' }); setTimeout(() => void startSocket(), 5000) }
}
await updateSession({ status: 'desconectada', motivo_status: 'Aguardando conexão da sessão Baileys.' })
void startSocket()
void processQueue()
