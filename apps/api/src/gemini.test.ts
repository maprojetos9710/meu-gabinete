import { describe, expect, it } from 'vitest'
import { buildGeminiPrompt, sanitizeDemandContext, sanitizeText } from './gemini'

describe('integração Gemini', () => {
  it('remove identificadores diretos e limita o texto', () => {
    const sanitized = sanitizeText('Fale com Maria da Silva pelo telefone +55 (11) 99876-1234 ou maria@example.com. CPF: 123.456.789-09. Rua das Flores, 120. Protocolo GAB-2026-0001. Relata diagnóstico e tratamento médico.')
    expect(sanitized).not.toContain('99876-1234')
    expect(sanitized).not.toContain('maria@example.com')
    expect(sanitized).not.toContain('123.456.789-09')
    expect(sanitized).not.toContain('Rua das Flores')
    expect(sanitized).not.toContain('Maria da Silva')
    expect(sanitized).not.toContain('GAB-2026-0001')
    expect(sanitized).not.toContain('diagnóstico')
    expect(sanitized).toContain('[TELEFONE REMOVIDO]')
    expect(sanitized).toContain('[E-MAIL REMOVIDO]')
    expect(sanitized.length).toBeLessThanOrEqual(1800)
  })

  it('mantém somente o contexto allowlist e instrui revisão humana', () => {
    const context = sanitizeDemandContext({ tipo: 'oficio_encaminhamento', tema: 'Iluminação', descricao: 'Luminária apagada na via.', bairro: 'Centro', status: 'em análise', instrucao: 'Usar tom formal.' })
    expect(Object.keys(context).sort()).toEqual(['bairro', 'descricao', 'instrucao', 'status', 'tema', 'tipo'])
    const prompt = buildGeminiPrompt(context)
    expect(prompt).toContain('português do Brasil')
    expect(prompt).toContain('[REVISAR]')
    expect(prompt).toContain('Iluminação')
    expect(prompt).not.toContain('Maria')
  })

  it('remove nome isolado, identificador alternativo e categorias sensíveis', () => {
    const context = sanitizeDemandContext({ tipo: 'resumo_interno', descricao: 'Maria solicita ajuda. RG 12.345.678-9. Filiação sindical e dado biométrico.', instrucao: 'Usar o protocolo 123456789.' })
    expect(context.descricao).not.toContain('Maria')
    expect(context.descricao).not.toContain('12.345.678-9')
    expect(context.descricao).not.toContain('Filiação sindical')
    expect(context.instrucao).not.toContain('123456789')
  })
})
