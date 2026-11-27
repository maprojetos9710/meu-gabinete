# TODO — Gestão do Gabinete Parlamentar

## Fase 1 — Núcleo de atendimento, demandas e painel

- [x] **Monorepo e execução inicial**
  - Deve conter `apps/web`, `apps/api`, `supabase/migrations`, `supabase/seed.sql` e `docs/`.
  - O front-end deve usar React + Vite + TypeScript + Tailwind e funcionar em celular e PC.
  - A API deve usar Hono + Zod e ficar preparada para Cloudflare Worker.
  - Nenhuma chave privada deve aparecer no código, navegador, repositório ou logs.

- [x] **Autenticação e papéis**
  - Usar Supabase Auth; não existe cadastro público.
  - Os papéis são administrador, chefe_gabinete, assessor_legislativo, recepcao e vereador.
  - RLS deve existir nas tabelas da fase e limitar acesso por papel; a exclusão é lógica.
  - Sessões e MFA obrigatório para administrador, chefe_gabinete e vereador devem ficar documentados para configuração do Supabase.

- [x] **Cadastro de cidadão e consentimento**
  - Obrigatórios: nome completo, telefone celular validado em E.164 (+55...), logradouro, número, complemento e bairro configurável ou “outro”.
  - Opcionais: e-mail e observações.
  - Não pode haver CPF, RG, data de nascimento, filiação partidária, religião, saúde ou outro dado sensível.
  - Observações exibem: “não registre dados de saúde, religião, opinião política ou outros dados sensíveis”.
  - Busca por nome/telefone alerta possível duplicidade.
  - Exibir aviso resumido e link de privacidade; retorno vem pré-marcado e informativos não vêm pré-marcados.
  - Cada consentimento/revogação grava tipo, data/hora, usuário, forma e versão do aviso.

- [x] **Visita e demanda**
  - Registrar cidadão, data/hora, atendente, motivo configurável e se gerou demanda.
  - Demanda tem protocolo `GAB-AAAA-NNNN`, cidadão, tema, descrição, local, bairro, opção de endereço do cidadão, responsável, prazo e status.
  - Status: Recebida, Em análise, Protocolada, Aguardando Prefeitura, Atendida, Não atendida e Arquivada.
  - Toda mudança grava histórico com usuário, status anterior, novo status e observação.

- [x] **Prazos**
  - Tema possui prazo padrão em dias corridos.
  - Criação usa o padrão; alteração exige justificativa.
  - Exibir no prazo, a vencer em 7 dias e vencidas.
  - Preparar rotina de cálculo para alertas de 3 dias antes, vencimento e semanalmente vencida.
  - Datas são UTC no banco e exibidas em `America/Sao_Paulo`.

- [x] **Painel básico**
  - Mostrar atendimentos do período, demandas por status/tema/bairro, pendências de prazo e tempo médio de resolução por tema.
  - Não criar exportação de lista de contatos.
  - Interface sem slogans, pedido de voto, número de partido ou linguagem de campanha.

- [x] **Documentação inicial**
  - README em português com instalação, variáveis, execução e conexão ao Supabase.
  - `docs/privacidade.md`, `docs/seguranca.md` e `docs/operacao.md` com limites da fase.

## Fase 2 — Google Drive/Docs, modelos e documentos sem IA

- [x] **OAuth Google protegido**
  - A integração deve usar OAuth com escopo mínimo para Drive/Docs, `state` assinado contra CSRF e redirect URI fixo no Worker.
  - O refresh token deve ser cifrado no Worker com AES-256-GCM e nunca enviado ao navegador, ao log ou ao repositório.
  - A interface deve mostrar conectado/desconectado, e-mail da conta, última utilização e ação de desconectar.
  - O callback deve funcionar sem depender de sessão no navegador, validando o `state` assinado e usando o service role somente no Worker.

- [x] **Estrutura de pastas e modelos**
  - Deve criar ou reutilizar as pastas `Gabinete — Documentos`, `Modelos` e `Gerados`, guardando os IDs no banco.
  - Deve permitir cadastrar um modelo Google Docs autorizado, com nome, tipo, arquivo, pasta e placeholders esperados.
  - Modelos inativos não podem ser usados para novas gerações.
  - RLS deve limitar conexões, modelos, documentos e versões aos papéis internos apropriados; exclusão lógica deve ser preservada.

- [x] **Geração de documentos**
  - Deve escolher modelo e demanda, criar uma cópia no Drive, substituir placeholders `{{CHAVE}}` usando dados da demanda e configurações institucionais e manter o arquivo original intacto.
  - Deve registrar no banco o documento, demanda, cidadão, modelo, usuário, data, variáveis utilizadas e links dos arquivos.
  - A geração deve retornar links oficiais do Google Docs e PDF; não deve publicar ou compartilhar arquivos publicamente.
  - Erros do Google não podem expor tokens, dados completos do cidadão ou payloads sensíveis.

- [x] **PDF e versões**
  - Toda geração deve exportar uma cópia PDF na pasta `Gerados` e registrar seu Drive ID.
  - Nova versão deve gerar novos arquivos, numerar sequencialmente e manter as versões anteriores somente como metadados e arquivos no Drive.
  - A interface deve listar documentos, versão, demanda, data, status e links, além de permitir gerar nova versão.

- [x] **Operação e configuração da Fase 2**
  - README e documentação devem explicar Google Cloud OAuth, redirect URI, secrets do Worker, migration, modelo com placeholders e limites de acesso.
  - O sistema deve continuar compilando e exibindo a central vazia/configurável enquanto as credenciais ou a migration da Fase 2 não estiverem aplicadas.

## Fase 3 — Gemini com sanitização, pré-visualização e confirmação

- [x] **Entrada mínima e sanitizada**
  - A chave Gemini deve existir somente como secret do Worker; o navegador não chama o provedor diretamente.
  - O contexto permitido deve usar apenas tema, descrição sanitizada, bairro amplo quando necessário, status e tipo de minuta.
  - Nome, telefone, e-mail, endereço exato, identificadores e dados sensíveis não podem ser enviados ao Gemini.
  - A sanitização deve remover padrões de telefone, e-mail, documentos, endereços e termos de dados sensíveis, limitar tamanho e eliminar controles.

- [x] **Pré-visualização controlada**
  - Deve permitir escolher uma demanda e o tipo de minuta, gerar texto em português brasileiro e exibir o resultado antes de qualquer uso.
  - O prompt deve exigir linguagem institucional, ausência de promessas ou fatos inventados e revisão humana.
  - O sistema deve registrar entrada sanitizada, resultado, modelo, usuário, demanda, data e status sem registrar chave ou payload bruto.

- [x] **Confirmação e descarte**
  - Toda chamada deve criar uma pré-visualização em estado `rascunho`.
  - Somente confirmação explícita pode mudar o estado para `confirmada`; descarte deve ser registrado e não pode alterar a demanda.
  - Falhas devem ficar em estado `erro` e retornar mensagens genéricas sem tokens, payloads ou resposta sensível do provedor.
  - A Fase 3 não pode escrever no Google Docs, enviar WhatsApp ou publicar conteúdo automaticamente.

## Fase 4 — WhatsApp Baileys, fila, SAIR e workflows

- [x] **Sessão e fila transacional**
  - O processo persistente `jobs/whatsapp` usa Baileys fora do Cloudflare Worker.
  - A sessão é persistida com AES-256-GCM e o QR não é exposto pela interface web.
  - A fila registra idempotência, tentativa, agendamento, status, falha resumida e eventos mínimos.
  - Mensagens de retorno somente são enfileiradas quando existe consentimento ativo.

- [x] **Opt-out e rotinas operacionais**
  - A mensagem `SAIR` revoga os consentimentos de retorno e informativo.
  - O Worker recebe somente eventos autenticados do worker Baileys.
  - Existem contratos para fila, lembrete de 3 dias, vencimento, opt-out e retenção por workflows idempotentes.

## Fase 5 — Informativos, aprovação, checklist e defeso

- [x] **Informativos institucionais controlados**
  - Informativos iniciam como rascunho e exigem checklist de texto institucional, ausência de pedido de voto, ausência de dados pessoais e revisão jurídica.
  - Períodos de defeso bloqueiam a aprovação e impedem agendamento.
  - Não existe publicação ou envio automático de informativo nesta fase.

## Fase 6 — Backup, auditoria, direitos do titular e painel completo

- [x] **Governança e continuidade**
  - Auditoria registra ações mínimas, entidade, resultado e usuário sem payload bruto.
  - Solicitações de acesso, correção, revogação, exclusão e portabilidade possuem prazo e estados controlados.
  - Backups e políticas de retenção possuem tabelas e contratos operacionais para execução cifrada no encerramento.
  - A central Operação e governança exibe fila, informativos, auditoria e direitos sem exportar contatos.

- [x] Criar a central de configuração dos seis modelos de mensagens WhatsApp, com ativação, atraso, placeholders e proteção por papel.
- [ ] Conectar os eventos configurados ao executor automático de workflows da infraestrutura final, mantendo consentimento ativo e `SAIR`.
- [x] Explicar na interface o objetivo, o uso e os limites do Assistente IA, sempre com revisão humana.
