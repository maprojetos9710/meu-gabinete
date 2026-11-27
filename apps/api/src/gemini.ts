export type GeminiEnv = {
  GEMINI_API_KEY?: string
  GEMINI_MODEL?: string
}

export type AiDraftType = 'resposta_cidadao' | 'oficio_encaminhamento' | 'resumo_interno'

export type SanitizedDemandContext = {
  tipo: AiDraftType
  tema: string
  descricao: string
  bairro: string
  status: string
  instrucao: string
}

const DEFAULT_MODEL = 'gemini-2.5-flash'
const MAX_DESCRIPTION = 1800
const MAX_INSTRUCTION = 600
const neutralDescriptionWords = new Set('luminária iluminacao iluminação apagada poste praça praca buraco via pública publica poda árvore arvore rede elétrica eletrica escola limpeza transporte saúde assistência social educação pavimentação problema solicitação solicita pedido serviço prefeitura órgão orgao bairro demanda atendimento rua avenida estrada coleta manutenção manutencao'.split(' '))

function clamp(value: string, max: number) {
  return value.trim().slice(0, max)
}

/** Remove controles e padrões que possam identificar diretamente um titular. */
export function sanitizeText(value: unknown, max = MAX_DESCRIPTION) {
  if (typeof value !== 'string') return ''
  return clamp(value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi, '[E-MAIL REMOVIDO]')
    .replace(/\bGAB[-\s]?\d{4}[-\s]?\d{1,8}\b/gi, '[PROTOCOLO REMOVIDO]')
    .replace(/(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?\d{4,5}[\s.-]?\d{4}/g, '[TELEFONE REMOVIDO]')
    .replace(/\b\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2}\b/g, '[DOCUMENTO REMOVIDO]')
    .replace(/\b(?:cpf|rg|passaporte|data de nascimento|protocolo|processo|número|numero)\s*[:#-]?\s*[^,;\n]{0,80}/gi, '[DADO PESSOAL REMOVIDO]')
    .replace(/\b\d{1,2}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{1}[0-9xX]\b/g, '[DOCUMENTO REMOVIDO]')
    .replace(/\b(?:rua|r\.|avenida|av\.|travessa|tv\.|estrada|rodovia|alameda|praça|praca)\s+[^,;\n]{0,100}(?:,\s*\d+)?/gi, '[ENDEREÇO REMOVIDO]')
    .replace(/\b[A-ZÀ-ÖØ-Þ][A-Za-zÀ-öø-ÿ]{2,}(?:\s+(?:da|de|do|das|dos|e|[A-Za-zÀ-öø-ÿ]{2,})){0,3},\s*\d{1,5}\b/g, '[ENDEREÇO REMOVIDO]')
    .replace(/\b(?:nome|titular|morador|cidadão|cidadã)\s*[:=-]\s*[^,;\n]{2,100}/gi, '[IDENTIFICAÇÃO REMOVIDA]')
    .replace(/[^.!?\n]*(?:diagnóstico|doença|tratamento médico|religião|igreja|opinião política|convicção filosófica|filiação sindical|filiação partidária|associação|orientação sexual|identidade de gênero|vida sexual|raça|etnia|deficiência|dado genético|dado biométrico)[^.!?\n]*[.!?]?/gi, '[CONTEÚDO SENSÍVEL REMOVIDO]')
    .replace(/\b[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+(?:\s+(?:da|de|do|das|dos|e))?\s+[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+\b/g, '[NOME PROVÁVEL REMOVIDO]')
    .replace(/\b(?:com|para|sr\.?|sra\.?|senhor|senhora|meu|minha|morador|moradora)\s+[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]{2,}\b/g, '[NOME PROVÁVEL REMOVIDO]')
    .replace(/\b\d{1,9}\b/g, '[NÚMERO REMOVIDO]')
    .replace(/https?:\/\/\S+/gi, '[LINK REMOVIDO]')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n'), max)
}

function sanitizeDescription(value: unknown, max: number) {
  return sanitizeText(value, max).replace(/\b[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]{2,}\b/g, (word) => neutralDescriptionWords.has(word.toLocaleLowerCase('pt-BR')) ? word : '[TERMO IDENTIFICADOR REMOVIDO]')
}

export function sanitizeDemandContext(input: { tipo: AiDraftType; tema?: unknown; descricao?: unknown; bairro?: unknown; status?: unknown; instrucao?: unknown }): SanitizedDemandContext {
  return {
    tipo: input.tipo,
    tema: sanitizeText(input.tema, 120) || 'Tema não informado',
    descricao: sanitizeDescription(input.descricao, MAX_DESCRIPTION) || 'Descrição não informada',
    bairro: sanitizeText(input.bairro, 100) || 'Bairro não informado',
    status: sanitizeText(input.status, 80) || 'Status não informado',
    instrucao: sanitizeDescription(input.instrucao, MAX_INSTRUCTION),
  }
}

export function buildGeminiPrompt(context: SanitizedDemandContext) {
  const typeInstructions: Record<AiDraftType, string> = {
    resposta_cidadao: 'Escreva uma minuta curta de resposta ao cidadão, clara, respeitosa e sem prometer resultado ou prazo que não esteja no contexto.',
    oficio_encaminhamento: 'Escreva uma minuta formal de ofício para encaminhar a demanda ao órgão responsável, com assunto, contexto e pedido objetivo.',
    resumo_interno: 'Escreva um resumo interno objetivo para a equipe, com situação, problema relatado e próximos passos sugeridos.',
  }
  return [
    'Você é um assistente de redação institucional de um gabinete parlamentar brasileiro.',
    typeInstructions[context.tipo],
    'Responda em português do Brasil. Não invente nomes, números, leis, protocolos, fatos, prazos ou providências.',
    'Não inclua dados pessoais, dados sensíveis, telefone, e-mail, endereço exato ou identificadores.',
    'Se faltar informação, use uma marcação neutra como [REVISAR] e sinalize que a equipe deve conferir antes do uso.',
    'Entregue somente a minuta, sem explicar o prompt e sem afirmar que uma providência já foi realizada.',
    `Contexto sanitizado (não solicite dados adicionais do titular): ${JSON.stringify(context)}`,
  ].join('\n\n')
}

function extractText(payload: unknown) {
  const candidates = (payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> })?.candidates
  const text = candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim()
  if (!text) throw new Error('o Gemini não retornou uma minuta')
  return sanitizeText(text, 12000)
}

export async function generateGeminiDraft(env: GeminiEnv, context: SanitizedDemandContext) {
  if (!env.GEMINI_API_KEY) throw new Error('Gemini não configurado no Worker')
  const model = env.GEMINI_MODEL || DEFAULT_MODEL
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: buildGeminiPrompt(context) }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 1200, responseMimeType: 'text/plain' },
    }),
  })
  if (!response.ok) throw new Error('não foi possível gerar a pré-visualização Gemini')
  return { model, text: extractText(await response.json()) }
}
