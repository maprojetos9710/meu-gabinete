import { describe, expect, it } from 'vitest'
import { calcularPrazo, consentimentoPodeEnviar, normalizarTelefoneBrasil, situacaoPrazo } from './rules'

describe('regras de atendimento', () => {
  it('normaliza telefone brasileiro para E.164', () => {
    expect(normalizarTelefoneBrasil('(11) 99876-1234')).toBe('+5511998761234')
    expect(normalizarTelefoneBrasil('+55 11 99876-1234')).toBe('+5511998761234')
    expect(normalizarTelefoneBrasil('123')).toBeNull()
  })

  it('bloqueia envio depois da revogação', () => {
    expect(consentimentoPodeEnviar(true)).toBe(true)
    expect(consentimentoPodeEnviar(false)).toBe(false)
    expect(consentimentoPodeEnviar(true, '2026-11-24T12:00:00Z')).toBe(false)
  })

  it('calcula prazo em dias corridos', () => {
    const base = new Date('2026-11-24T00:00:00Z')
    expect(calcularPrazo(base, 10).toISOString()).toBe('2026-12-04T00:00:00.000Z')
  })

  it('classifica a situação do prazo', () => {
    const hoje = new Date('2026-11-24T00:00:00Z')
    expect(situacaoPrazo(new Date('2026-11-20T00:00:00Z'), hoje)).toBe('vencida')
    expect(situacaoPrazo(new Date('2026-11-30T00:00:00Z'), hoje)).toBe('a_vencer_7_dias')
    expect(situacaoPrazo(new Date('2026-12-20T00:00:00Z'), hoje)).toBe('no_prazo')
  })
})
