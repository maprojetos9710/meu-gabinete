# Plano — Gestão do Gabinete Parlamentar

## Escopo aprovado para as Fases 1, 2 e 3
Construir o núcleo operacional do gabinete em React + Vite + TypeScript + Tailwind, com uma API Hono preparada para Cloudflare Workers e migrations Supabase/Postgres. A Fase 1 entrega autenticação preparada, papéis, cadastro de cidadão, consentimentos, visitas, demandas, prazos, histórico e painel básico. A Fase 2 adiciona Google Drive/Docs sem IA: OAuth, pastas de trabalho, modelos cadastrados por arquivo do Drive, geração por cópia com placeholders, exportação PDF e controle de versões. A Fase 3 adiciona Gemini no Worker, com contexto mínimo sanitizado, pré-visualização, confirmação explícita e registro do ciclo da geração. WhatsApp, informativos, backup, direitos do titular e auditoria completa ficam para as fases seguintes.

## Arquitetura
- `apps/web`: PWA responsiva em React/Vite/TypeScript/Tailwind. Usa somente a chave pública do Supabase no navegador; chamadas de negócio passam pela API.
- `apps/api`: Worker TypeScript com Hono, Zod, CORS restrito, validação de JWT Supabase e endpoints da Fase 1.
- `supabase/migrations`: schema, funções, RLS e índices para cidadãos, consentimentos, visitas, demandas e indicadores.
- `supabase/migrations`: schema, funções, RLS e índices para cidadãos, consentimentos, visitas, demandas, documentos e versões.
- `supabase/seed.sql`: configurações, temas, bairros de exemplo, prazos e textos T1–T6.
- `docs/`: privacidade, segurança e operação, atualizados por fase.
- `jobs/whatsapp`: reservado para a Fase 4; nenhum segredo ou sessão será criado nesta fase.
- `apps/api/src/gemini.ts`: integração server-side com Gemini, sanitização allowlist, prompt restritivo e extração segura da minuta.
- `ia_geracoes`: registro de entrada sanitizada, resultado, modelo, usuário, demanda, status de pré-visualização, confirmação ou descarte.

## Fluxo principal
1. Login por Supabase Auth.
2. Início mostra pendências e indicadores.
3. Atendimento rápido busca ou cadastra cidadão, registra consentimentos, visita e demanda.
4. Demanda recebe protocolo `GAB-AAAA-NNNN`, prazo padrão por tema e histórico de status.
5. Alteração de prazo exige justificativa.
6. Painel apresenta contagens e prazos sem exportar contatos.
7. Assistente IA busca uma demanda, monta contexto sem nome, telefone, e-mail ou endereço exato, gera uma minuta em português e mostra o texto antes de qualquer confirmação.
8. A confirmação é explícita e registrada; descartar uma pré-visualização não cria documento nem altera a demanda.

## Segurança e LGPD desde a Fase 1
- Campos permitidos: nome, telefone E.164, endereço, bairro, e-mail e observações com aviso de não registrar dados sensíveis.
- Sem CPF, RG, data de nascimento ou dados sensíveis.
- Consumos e revogações de consentimento ficam versionados.
- Exclusão lógica e RLS no banco; privilégios nunca dependem apenas da interface.
- Logs e mensagens de erro não exibem nome, telefone ou endereço completos.
- A controladora e operadores ficam documentados no aviso de privacidade.

## Design
### Alternativas consideradas
- **Civic Editorial — 0,06**: painel administrativo com tipografia editorial, azul-petróleo e acentos âmbar.
- **Municipal Quiet — 0,04**: interface neutra, cinza quente, cartões suaves e navegação compacta.
- **Field Desk — 0,08**: operação de recepção orientada a tarefas, verde profundo, superfícies claras e marcadores de prazo.

### Escolha: Field Desk
- **Movimento:** civic-tech operacional com referência a balcões de atendimento e sinalização pública contemporânea.
- **Princípios:** clareza na primeira leitura; ações rápidas para recepção; status visíveis; confiança sem aparência eleitoral.
- **Cores:** verde profundo para confiança e continuidade; marfim para reduzir fadiga; âmbar apenas para prazos e atenção; vermelho reservado a risco real.
- **Layout:** shell com barra lateral estreita e área de trabalho ampla; blocos de tarefa empilhados e listas densas, evitando dashboard genérico centralizado.
- **Elementos de assinatura:** faixa de protocolo com monoespaçada; chips de status com ponto; linha vertical de histórico para demandas.
- **Interação:** formulários em etapas curtas, confirmação inline, foco por teclado e feedback imediato sem modais desnecessários.
- **Animação:** transições de 150–200 ms, entrada discreta de painéis e nenhum movimento decorativo em dados críticos.
- **Tipografia:** Manrope para interface e títulos; IBM Plex Mono para protocolos, números e horários.
- **Essência:** “clareza para cuidar de cada atendimento”; personalidade: responsável, direta, humana.
- **Voz:** títulos informam a ação (“Acompanhe o que precisa de atenção”); microcopy orienta (“Registre somente o necessário para atender”).
- **Marca:** monograma abstrato de duas linhas que formam um balcão e um caminho, sem símbolo partidário.
- **Cor proprietária:** verde `#176B5B`.

## Fases posteriores
1. **Fase 2:** concluída nesta etapa com Google Drive/Docs, modelos, geração de documentos, exportação PDF e versões.
2. **Fase 3:** Gemini Flash com sanitização, pré-visualização, confirmação e registro.
3. **Fase 4:** Baileys oficial, sessão AES-256-GCM, fila transacional, SAIR, limites e workflows.
4. **Fase 5:** informativos, checklist, aprovação e bloqueio por defeso.
5. **Fase 6:** backup criptografado, auditoria completa, direitos do titular, retenção e painel completo.

## Build e operação
- Desenvolvimento local com `pnpm` e lockfile.
- Preview gerenciado na porta 3000.
- Build da web separado do Worker; publicação futura em Cloudflare Pages/Workers conforme configuração.
- Variáveis apenas em `.env.example`; valores reais serão configurados ao final no Supabase, Cloudflare e GitHub Actions.

## Fase 2 — documentos sem IA
- OAuth usa `drive.file` e `documents`, com `state` assinado para impedir CSRF e callback fixo no Worker.
- O refresh token nunca chega ao navegador: é cifrado com AES-256-GCM usando secret do Worker e armazenado apenas no Supabase.
- A estrutura criada pelo sistema separa `Gabinete — Documentos`, `Modelos` e `Gerados`; os IDs ficam no banco para não depender de nomes mutáveis.
- Modelos são referências a arquivos Google Docs previamente autorizados pelo usuário. A geração copia o modelo, substitui placeholders `{{CHAVE}}`, exporta PDF e registra os IDs do Docs/PDF.
- Cada nova versão gera novos arquivos no Drive e preserva a versão anterior; o banco mantém somente metadados e as variáveis efetivamente usadas.
- Não há IA, envio automático, exportação de contatos ou compartilhamento público nesta fase. Links retornados são os links oficiais do Drive para usuários autenticados.

## Fase 3 — Gemini com sanitização e pré-visualização
- A chave Gemini existe somente como secret do Worker; o navegador nunca chama o provedor diretamente e nenhum prompt, chave ou resposta completa é gravado em log.
- A entrada para a IA é uma allowlist de tema, descrição sanitizada, bairro amplo quando necessário, status e tipo de minuta. Nome, telefone, e-mail, endereço exato, identificadores e dados sensíveis não entram no prompt.
- A sanitização remove padrões de telefone, e-mail, documentos, endereços e termos de dados sensíveis do texto livre, limita tamanho e elimina controles; o conteúdo sanitizado e o resultado são registrados para rastreabilidade interna.
- O modelo é configurável por `GEMINI_MODEL`, com padrão `gemini-2.5-flash`; a instrução exige português do Brasil, linguagem institucional, ausência de promessas e indicação de revisão humana.
- Cada chamada cria uma pré-visualização `rascunho`; somente a ação explícita de confirmar muda para `confirmada`. O usuário pode descartar, e falhas ficam como `erro` sem expor resposta do provedor.
- A Fase 3 não escreve no Google Docs, não envia WhatsApp e não publica conteúdo. O texto confirmado é apenas uma saída revisada que poderá ser conectado às fases posteriores.


## Fase 4 — WhatsApp Baileys, fila e workflows
- `jobs/whatsapp` é um processo persistente Node separado do Cloudflare Worker, usando Baileys para sessão e envio; o Worker não mantém socket nem sessão.
- A sessão local é persistida em arquivo cifrado com AES-256-GCM, com QR apenas no terminal operacional protegido.
- `whatsapp_mensagens` registra fila, idempotência, tentativas, status, timestamps e erro resumido; a RPC de reivindicação usa `FOR UPDATE SKIP LOCKED`.
- Mensagens transacionais dependem de consentimento de retorno ativo. A entrada `SAIR` revoga retorno e informativos, registra evento mínimo e bloqueia novos envios.
- `workflow_execucoes` permite executar lembrete de 3 dias, vencimento, fila, opt-out e retenção com chave idempotente.

## Fase 5 — Informativos institucionais
- `informativos` exige rascunho, checklist de linguagem institucional, ausência de pedido de voto, ausência de dados pessoais e revisão jurídica antes de aprovação.
- `periodos_defeso` é consultado na aprovação; conteúdo em período vigente fica `bloqueado_defeso` e não pode ser agendado.
- O Worker expõe somente operações de registro e aprovação; o envio futuro deverá ser realizado pela fila WhatsApp já consentida, nunca por publicação automática.

## Fase 6 — Governança e continuidade
- `auditoria_eventos` registra ações mínimas, resultado e entidade sem armazenar payload bruto ou conteúdo de contato.
- `solicitacoes_titular` registra acesso, correção, revogação, exclusão e portabilidade com prazo padrão e estados controlados.
- `backup_execucoes` e `politicas_retencao` registram execução, checksum, falhas e prazos de retenção; o armazenamento físico cifrado será configurado no encerramento.
- A central web Operação e governança exibe fila, informativos, auditoria e controles de direitos sem exportar lista de contatos.

## Mensagens configuráveis e apoio de IA

A configuração de mensagens fica concentrada em Operação e governança, com regras por evento, ativação, atraso e placeholders permitidos. A API restringe alterações a administrador e chefe de gabinete; leituras respeitam autenticação e RLS. O disparo efetivo ficará condicionado ao executor de workflows da infraestrutura final, consentimento ativo e opt-out `SAIR`.

O Assistente IA é apresentado como ferramenta de apoio: recebe contexto sanitizado, gera uma prévia de resposta/ofício/resumo e exige revisão humana. Não publica, cria documentos ou envia mensagens por conta própria.
