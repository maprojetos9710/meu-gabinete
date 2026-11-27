export const apiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || ''

export async function apiRequest<T>(path: string, accessToken: string, init: RequestInit = {}): Promise<T> {
  if (!apiUrl) throw new Error('API não configurada')
  const response = await fetch(`${apiUrl}${path}`, { ...init, credentials: 'include', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}`, ...(init.headers || {}) } })
  const body = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new Error(body.error || 'Não foi possível concluir a operação')
  return body
}

export type ThemeOption = { id: string; name: string; days: number }
export type GoogleStatus = { connected: boolean; email?: string; connectedAt?: string; lastUsedAt?: string }
export type DocumentTemplate = { id: string; nome: string; tipo_documento: string; drive_file_id: string; drive_folder_id?: string | null; placeholders: string[]; ativo: boolean; criado_em?: string }
export type DocumentRecord = { id: string; titulo: string; tipo_documento: string; drive_doc_id: string; drive_pdf_id?: string | null; drive_doc_url: string; drive_pdf_url?: string | null; status: string; versao_atual: number; criado_em: string; atualizado_em: string; modelo_id: string; modelo_nome: string; demanda_id?: string | null; protocolo?: string | null }
export type AiPreview = { id: string; demanda_id?: string | null; tipo: 'resposta_cidadao' | 'oficio_encaminhamento' | 'resumo_interno'; entrada_sanitizada?: { tema?: string; descricao?: string; bairro?: string; status?: string; instrucao?: string }; conteudo_gerado?: string | null; modelo: string; status: 'rascunho' | 'confirmada' | 'descartada' | 'erro'; erro?: string | null; confirmado_em?: string | null; criado_em: string; atualizado_em: string }
export type BackendPayload = { citizens: import('./App').Citizen[]; demands: import('./App').Demand[]; themes: ThemeOption[]; google: GoogleStatus; templates: DocumentTemplate[]; documents: DocumentRecord[]; aiPreviews: AiPreview[] }

export async function loadBackendData(accessToken: string): Promise<BackendPayload> {
  const [citizensResponse, demandsResponse, themesResponse] = await Promise.all([
    apiRequest<{ data: import('./App').Citizen[] }>('/v1/cidadaos', accessToken),
    apiRequest<{ data: import('./App').Demand[] }>('/v1/demandas', accessToken),
    apiRequest<{ data: Array<{ id: string; nome: string; prazo_padrao_dias: number }> }>('/v1/temas', accessToken),
  ])
  const optional = async <T>(path: string, fallback: T) => { try { return (await apiRequest<{ data: T }>(path, accessToken)).data } catch { return fallback } }
  const [google, templates, documents, aiPreviews] = await Promise.all([
    optional<GoogleStatus>('/v1/integracoes/google/estado', { connected: false }),
    optional<DocumentTemplate[]>('/v1/documentos/modelos', []),
    optional<DocumentRecord[]>('/v1/documentos', []),
    optional<AiPreview[]>('/v1/ia/geracoes', []),
  ])
  return { citizens: citizensResponse.data, demands: demandsResponse.data, themes: themesResponse.data.map((item) => ({ id: item.id, name: item.nome, days: item.prazo_padrao_dias })), google, templates, documents, aiPreviews }
}
