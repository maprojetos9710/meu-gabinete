# Gestão do Gabinete Parlamentar

Sistema web para registrar atendimentos, consentimentos, visitas, demandas, prazos, indicadores agregados, documentos, mensagens transacionais e governança de um gabinete parlamentar. A entrega de código implementa o núcleo de atendimento, Google Drive/Docs, Gemini, central de disparos, WhatsApp Business Platform Cloud API, auditoria, direitos do titular e contratos de governança.

## Estrutura

`apps/web` contém React, Vite, TypeScript, Tailwind e a interface. `apps/api` contém a API Hono com validação Zod, OAuth Google e autenticação do JWT do Supabase. `supabase/migrations` contém as migrations do núcleo e de documentos; `supabase/seed.sql` contém configurações e dados iniciais. Os arquivos Google guardam somente metadados e IDs no banco; o conteúdo permanece na conta Drive autorizada.

## Rodar localmente

Requisitos: Node.js 20 ou superior e pnpm 10.15.0. Na raiz do projeto, execute:

```bash
pnpm install
cp .env.example apps/web/.env.local
pnpm dev
```

Sem as variáveis do Supabase, o front-end inicia em ambiente de demonstração com dados fictícios. Esse modo não deve ser usado para dados reais. Com `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`, o formulário de login passa a autenticar pelo Supabase Auth.

Para validar o código:

```bash
pnpm typecheck
pnpm build
```

## Supabase

1. Crie um projeto no Supabase e guarde a URL e a chave `anon`.
2. No SQL Editor, execute as migrations `202611240001_fase1_nucleo.sql` até `202611240006_fase6_governanca.sql` em ordem e, por fim, `supabase/seed.sql`.
3. Crie o primeiro usuário em Authentication > Users. Depois, insira o registro correspondente em `public.usuarios` com papel `administrador` usando o SQL Editor; o vínculo usa o mesmo UUID de `auth.users`.
4. Habilite confirmação de e-mail, política de senha com no mínimo 12 caracteres e MFA TOTP para administrador, chefe de gabinete e vereador.
5. No front-end, configure somente `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`. Nunca coloque `service_role` no navegador.

A migration ativa RLS nas tabelas do núcleo. O banco é a autoridade para papéis, leitura e alteração; esconder uma tela no front-end não é uma medida de segurança.

## API e Cloudflare Worker

Na primeira publicação, instale Wrangler e faça login na conta Cloudflare. Em `apps/api/wrangler.toml`, ajuste apenas a origem pública do Pages. Configure os segredos fora do repositório:

```bash
cd apps/api
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_ANON_KEY
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REDIRECT_URI
npx wrangler secret put GOOGLE_OAUTH_STATE_SECRET
npx wrangler secret put GOOGLE_TOKEN_ENCRYPTION_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

A chave `anon` é usada pelo Worker com o JWT do usuário para que as consultas de leitura respeitem a RLS. A `service_role` é usada somente dentro do Worker para callback OAuth, metadados de conexão Google e as RPCs internas de escrita do Assistente IA; fica reservada em secret e nunca é retornada ao navegador. A `GEMINI_API_KEY` também fica somente no Worker e nunca é enviada ao navegador ou aos logs. Em produção, configure CORS para o domínio exato do Cloudflare Pages, sem `*`.

## Cloudflare Pages

Crie um projeto Pages ligado ao repositório privado. O comando de build é `pnpm install --frozen-lockfile && pnpm --filter @gabinete/web build`, o diretório de saída é `apps/web/dist` e as variáveis públicas são `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` e `VITE_API_URL`. Não adicione segredos do Worker ao Pages.

## Fase 2 — Google Drive/Docs sem IA

No Google Cloud Console, crie um projeto, habilite **Google Drive API**, **Google Docs API** e configure a tela de consentimento OAuth como aplicação interna quando a organização permitir. Crie um cliente OAuth do tipo Web application. O URI autorizado de redirecionamento deve ser exatamente o valor de `GOOGLE_REDIRECT_URI`, por exemplo `https://gabinete-api.seu-dominio.workers.dev/v1/integracoes/google/callback`; não use a URL do Pages como callback.

Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_OAUTH_STATE_SECRET` e `GOOGLE_TOKEN_ENCRYPTION_KEY` como secrets do Worker. Use valores aleatórios longos para os dois secrets próprios. A chave de cifragem não pode ser trocada sem um procedimento de recriptografia dos refresh tokens; se for perdida, será necessário desconectar e autorizar as contas novamente.

Na central **Documentos**, conecte a conta institucional do Drive, clique em **Preparar pastas** e crie um Google Docs dentro da pasta `Modelos`. Cadastre o ID do arquivo no sistema e informe os placeholders separados por vírgula. Use a forma `{{NOME_CIDADAO}}`, `{{PROTOCOLO}}`, `{{TEMA}}`, `{{DESCRICAO}}`, `{{NOME_CAMARA}}`, `{{NOME_VEREADOR}}`, `{{CIDADE}}`, `{{TELEFONE_GABINETE}}` e `{{DATA_GERACAO}}`. A geração copia o modelo, substitui os valores, exporta PDF e cria um registro de versão; o modelo original não é alterado.

O escopo usado é `drive.file` mais `documents`. O sistema não cria compartilhamento público, não usa IA nesta fase, não coloca o refresh token no navegador e não exporta lista de contatos. A integração funciona somente depois que a migration da Fase 2 e os secrets do Worker estiverem configurados; antes disso a central permanece vazia e o restante do sistema continua disponível.

## Fase 3 — Gemini com sanitização e pré-visualização

A central **Assistente IA** permite escolher uma demanda e o tipo de minuta. Antes da chamada, o Worker monta uma allowlist com tema, descrição sanitizada, bairro amplo, status e instrução curta. Nome, telefone, e-mail, endereço exato, identificadores e dados sensíveis não são enviados ao Gemini. Padrões de contato, documentos, endereços, links e controles são removidos ou substituídos.

O Gemini é chamado exclusivamente pelo Worker. O texto retorna como `rascunho`, aparece em pré-visualização e exige confirmação explícita. Descartar também é registrado. A confirmação não escreve no Google Docs, não envia WhatsApp e não publica conteúdo; a equipe deve revisar a minuta antes de usá-la em uma fase posterior. O modelo padrão é `gemini-2.5-flash` e pode ser alterado por `GEMINI_MODEL`.

Para habilitar, configure a API key do Gemini como secret no Worker e execute a migration `202611240003_fase3_gemini.sql`:

```bash
cd apps/api
npx wrangler secret put GEMINI_API_KEY
```

Sem a migration ou sem a chave, o restante do sistema continua disponível e a central de IA informa que está configurável.

## Proteção de dados

O sistema não possui CPF, RG, data de nascimento ou campos sensíveis. Observações exibem o aviso de minimização. Não existe exportação de contatos. Indicadores são agregados. Consulte `docs/privacidade.md` e `docs/seguranca.md` antes de cadastrar dados reais.

## Fases 4 a 6

A integração usa Baileys em um worker persistente. O worker mantém a sessão, reconecta quando necessário e consome a fila transacional; quando desconectado, a Central de disparos gera um código temporário de acesso. O backend mantém idempotência, retry, consentimento, comando `SAIR` e contratos de workflow. A Central de disparos permite revisar uma mensagem antes de enfileirá-la; o envio continua condicionado ao consentimento no backend. A Fase 5 adiciona informativos com checklist, aprovação humana e bloqueio de defeso. A Fase 6 adiciona auditoria mínima, solicitações de direitos do titular, políticas de retenção e registro de backups. No Atendimento rápido, é possível localizar cidadão existente, atualizar consentimentos e registrar uma nova visita e demanda; a tela de Demandas também oferece o atalho `+ Nova demanda`. As configurações externas e a validação real das migrations serão feitas juntas no encerramento, conforme o plano do projeto.

## Configuração de mensagens e Assistente IA

A central **Central de disparos** permite administrar os seis modelos de WhatsApp: cadastro, visita, criação de demanda, mudança de status, três dias antes do prazo e vencimento. Cada modelo possui nome, texto, ativação e atraso em minutos. O backend continua exigindo consentimento ativo e respeita o comando `SAIR`. A configuração persiste por meio da migration `202611240007_mensagens_configuracao.sql`; o executor automático dos eventos depende da infraestrutura final de workflows e ainda não é ativado nesta etapa.

O Assistente IA gera apenas rascunhos com contexto sanitizado. Toda minuta exige revisão humana e a confirmação não publica documento nem envia WhatsApp automaticamente.

A área de Assistente IA não aparece como página separada: a geração de minutas fica dentro da Central de documentos, junto da revisão e da geração do Google Docs/PDF.

A antiga área de Operação e governança foi substituída pela **Central de disparos**, dedicada exclusivamente às mensagens padrão de cadastro, visita, andamento da demanda e à fila de envio.

O Novo disparo permite selecionar o público por todos os cidadãos com consentimento, bairro ou cidadão específico. Os indicadores de temas e status ficam na página Início; o Painel não aparece mais na barra lateral.

## WhatsApp Baileys
A sessão é mantida pelo worker persistente em `jobs/whatsapp`. Na Central de disparos, o usuário acompanha o estado da conexão e gera um código temporário quando o telefone estiver desconectado. Configure `WHATSAPP_PAIRING_PHONE`, `BAILEYS_AUTH_DIR`, `WHATSAPP_API_URL` e `WHATSAPP_JOB_TOKEN`; mantenha a pasta de autenticação fora do Git e em armazenamento persistente.
## Organização anual dos documentos

Ao gerar um documento, o sistema cria ou reutiliza automaticamente a estrutura `Gabinete — Documentos/Modelos` e `Gabinete — Documentos/Gerados/ANO`. O Google Docs e o PDF de cada documento são salvos na pasta do ano correspondente, como `Gerados/2026`. No ano seguinte, a pasta anual é criada automaticamente na primeira geração.
