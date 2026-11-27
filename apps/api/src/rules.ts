export function normalizarTelefoneBrasil(valor: string): string | null {
  const digits = valor.replace(/\D/g, '')
  const e164 = digits.startsWith('55') ? `+${digits}` : `+55${digits}`
  return /^\+55\d{10,11}$/.test(e164) ? e164 : null
}

export function calcularPrazo(dataBase: Date, diasCorridos: number): Date {
  const result = new Date(dataBase)
  result.setUTCDate(result.getUTCDate() + diasCorridos)
  return result
}

export function consentimentoPodeEnviar(consentimentoAtivo: boolean, revogadoEm?: string | null): boolean {
  return consentimentoAtivo && !revogadoEm
}

export function situacaoPrazo(prazo: Date, hoje = new Date()): 'vencida' | 'a_vencer_7_dias' | 'no_prazo' {
  const diferenca = Math.ceil((prazo.getTime() - hoje.getTime()) / 86400000)
  if (diferenca < 0) return 'vencida'
  if (diferenca <= 7) return 'a_vencer_7_dias'
  return 'no_prazo'
}
