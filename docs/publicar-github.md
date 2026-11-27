# Publicar o sistema no GitHub

## 1. Preparar o projeto

Extraia o pacote do sistema em uma pasta local e entre nela:

```bash
cd gabinete
```

Instale as dependências:

```bash
pnpm install
```

Copie o arquivo de variáveis de ambiente:

```bash
cp .env.example .env
```

Preencha o `.env` apenas localmente. Não publique esse arquivo.

## 2. Criar o repositório

No GitHub, crie um repositório vazio, por exemplo:

```text
Gerenciador-de-Gabinete
```

Não marque as opções de criar README, `.gitignore` ou licença, pois esses arquivos já fazem parte do projeto.

## 3. Inicializar e enviar o código

Execute na pasta do projeto:

```bash
git init
git branch -M main
git add .
git commit -m "feat: sistema de gestão de gabinete"
git remote add origin https://github.com/SEU_USUARIO/Gerenciador-de-Gabinete.git
git push -u origin main
```

Substitua `SEU_USUARIO` pelo usuário ou organização correta do GitHub.

## 4. Conferir antes do primeiro envio

Confirme que não há segredos ou arquivos indevidos:

```bash
git status
git ls-files | grep -E '(^|/)\.env$|node_modules|dist|baileys-auth'
```

O comando não deve listar `.env`, `node_modules`, `dist` ou a pasta de autenticação do WhatsApp.

## 5. Validar o projeto depois do clone

Em qualquer computador com Node.js 20 ou superior e pnpm instalado:

```bash
pnpm install
pnpm build
pnpm test
pnpm --filter @gabinete/whatsapp-worker build
```

## 6. Configurações que não devem ser publicadas

Configure fora do GitHub:

- `VITE_SUPABASE_URL`;
- `VITE_SUPABASE_ANON_KEY`;
- `SUPABASE_SERVICE_ROLE_KEY`;
- `GOOGLE_CLIENT_SECRET`;
- `GOOGLE_OAUTH_STATE_SECRET`;
- `GOOGLE_TOKEN_ENCRYPTION_KEY`;
- `GEMINI_API_KEY`;
- `WHATSAPP_JOB_TOKEN`;
- `WHATSAPP_PAIRING_PHONE`;
- `BAILEYS_AUTH_DIR`.

O arquivo `.env.example` serve somente como referência. Os valores reais devem ficar nos secrets do ambiente de hospedagem ou no servidor persistente do worker.

## 7. Migrations do banco

As migrations ficam em:

```text
supabase/migrations/
```

Aplique-as no projeto Supabase na ordem dos nomes dos arquivos. A migration mais recente adiciona o código de pareamento da sessão de WhatsApp.

## 8. Estrutura do repositório

```text
apps/web          Frontend React/Vite
apps/api          API Hono/Cloudflare Worker
jobs/whatsapp     Worker persistente de envio
supabase          Migrations e configuração do banco
docs              Manuais e documentação
scripts            Scripts auxiliares
public             Arquivos públicos
```

O GitHub armazenará o código e a documentação. O banco, as chaves, os tokens e a sessão persistente do WhatsApp devem ser configurados separadamente.
