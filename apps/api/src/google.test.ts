import { describe, expect, it } from 'vitest'
import { createOAuthState, decryptSecret, encryptSecret, verifyOAuthState } from './google'

describe('integração Google', () => {
  it('assina e valida o state OAuth', async () => {
    const state = await createOAuthState('segredo-de-teste')
    await expect(verifyOAuthState(state, 'segredo-de-teste')).resolves.toBe(true)
    await expect(verifyOAuthState(`${state}x`, 'segredo-de-teste')).resolves.toBe(false)
    await expect(verifyOAuthState(state, 'outro-segredo')).resolves.toBe(false)
  })

  it('cifra e decifra o refresh token sem texto puro', async () => {
    const encrypted = await encryptSecret('refresh-token-ficticio', 'chave-de-teste')
    expect(encrypted).not.toContain('refresh-token-ficticio')
    await expect(decryptSecret(encrypted, 'chave-de-teste')).resolves.toBe('refresh-token-ficticio')
    await expect(decryptSecret(encrypted, 'chave-incorreta')).rejects.toThrow()
  })
})
