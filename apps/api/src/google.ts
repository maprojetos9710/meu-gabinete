const encoder = new TextEncoder()

export const GOOGLE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/documents',
]

export type GoogleEnv = {
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  GOOGLE_REDIRECT_URI?: string
  GOOGLE_OAUTH_STATE_SECRET?: string
  GOOGLE_TOKEN_ENCRYPTION_KEY?: string
}

export type GoogleTokenResponse = {
  access_token: string
  expires_in?: number
  refresh_token?: string
  scope?: string
  token_type?: string
}

export type GoogleUserInfo = {
  email?: string
  name?: string
  sub?: string
}

export type DriveFile = {
  id: string
  name?: string
  mimeType?: string
  webViewLink?: string
  parents?: string[]
}

function base64Url(bytes: Uint8Array) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function fromBase64Url(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)
  const binary = atob(normalized)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

async function hmac(value: string, secret: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return base64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value))))
}

async function constantTimeEqual(left: string, right: string) {
  const a = encoder.encode(left)
  const b = encoder.encode(right)
  if (a.length !== b.length) return false
  let result = 0
  for (let index = 0; index < a.length; index += 1) result |= a[index] ^ b[index]
  return result === 0
}

export async function createOAuthState(secret: string) {
  const nonce = base64Url(crypto.getRandomValues(new Uint8Array(32)))
  return `${nonce}.${await hmac(nonce, secret)}`
}

export async function verifyOAuthState(value: string, secret: string) {
  const [nonce, signature] = value.split('.')
  return Boolean(nonce && signature && await constantTimeEqual(signature, await hmac(nonce, secret)))
}

export async function hashOAuthState(value: string) {
  return base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))))
}

async function encryptionKey(secret: string) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(secret))
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export async function encryptSecret(value: string, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await encryptionKey(secret), encoder.encode(value))
  return `${base64Url(iv)}.${base64Url(new Uint8Array(encrypted))}`
}

export async function decryptSecret(value: string, secret: string) {
  const [ivValue, encryptedValue] = value.split('.')
  if (!ivValue || !encryptedValue) throw new Error('segredo cifrado inválido')
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64Url(ivValue) }, await encryptionKey(secret), fromBase64Url(encryptedValue))
  return new TextDecoder().decode(decrypted)
}

export function googleAuthorizationUrl(env: GoogleEnv, state: string) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_REDIRECT_URI) throw new Error('OAuth do Google não configurado')
  const params = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: env.GOOGLE_REDIRECT_URI, response_type: 'code', access_type: 'offline', prompt: 'consent', scope: GOOGLE_SCOPES.join(' '), state })
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
}

export async function exchangeGoogleCode(env: GoogleEnv, code: string) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REDIRECT_URI) throw new Error('OAuth do Google não configurado')
  const response = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: env.GOOGLE_REDIRECT_URI, grant_type: 'authorization_code' }) })
  const body = await response.json().catch(() => ({})) as GoogleTokenResponse & { error?: string }
  if (!response.ok || !body.access_token) throw new Error('não foi possível concluir a autorização Google')
  return body
}

export async function refreshGoogleAccessToken(env: GoogleEnv, refreshToken: string) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) throw new Error('OAuth do Google não configurado')
  const response = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: refreshToken, grant_type: 'refresh_token' }) })
  const body = await response.json().catch(() => ({})) as GoogleTokenResponse & { error?: string }
  if (!response.ok || !body.access_token) throw new Error('não foi possível renovar a autorização Google')
  return body.access_token
}

export async function fetchGoogleUserInfo(accessToken: string) {
  const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${accessToken}` } })
  const body = await response.json().catch(() => ({})) as GoogleUserInfo
  if (!response.ok || !body.email) throw new Error('não foi possível identificar a conta Google')
  return body
}

export class GoogleApiError extends Error {
  constructor(public readonly operation: string, public readonly status: number) {
    super(`operação Google não concluída: ${operation}`)
  }
}

export async function googleJson<T>(accessToken: string, url: string, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...(init.headers || {}) } })
  if (!response.ok) throw new GoogleApiError(url.split('?')[0], response.status)
  return await response.json() as T
}

export async function googleBinary(accessToken: string, url: string) {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } })
  if (!response.ok) throw new GoogleApiError(url.split('?')[0], response.status)
  return await response.arrayBuffer()
}

export async function uploadGooglePdf(accessToken: string, folderId: string, fileName: string, bytes: ArrayBuffer) {
  const boundary = `gabinete_${crypto.randomUUID().replace(/-/g, '')}`
  const metadata = JSON.stringify({ name: fileName, mimeType: 'application/pdf', parents: [folderId] })
  const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`, bytes, `\r\n--${boundary}--`])
  return googleJson<DriveFile>(accessToken, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body })
}

export function googleFileUrl(fileId: string) {
  return `https://drive.google.com/open?id=${encodeURIComponent(fileId)}`
}
