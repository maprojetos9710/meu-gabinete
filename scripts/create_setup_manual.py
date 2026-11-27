from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from pathlib import Path
ROOT=Path('/home/ubuntu/gabinete'); OUT=ROOT/'docs'/'manual_configuracao_sistema.docx'
def shade(cell, fill):
 tcPr=cell._tc.get_or_add_tcPr(); shd=OxmlElement('w:shd'); shd.set(qn('w:fill'),fill); tcPr.append(shd)
def celltext(c,t,b=False,col=None):
 c.text=''; p=c.paragraphs[0]; r=p.add_run(t); r.bold=b
 if col:r.font.color.rgb=RGBColor.from_string(col)
 c.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER
def bullet(d,t): d.add_paragraph(t,style='List Bullet')
def step(d,a,b):
 p=d.add_paragraph(); r=p.add_run(a+' — '); r.bold=True; p.add_run(b)
d=Document(); s=d.sections[0]; s.top_margin=Inches(.65); s.bottom_margin=Inches(.65); s.left_margin=Inches(.8); s.right_margin=Inches(.8)
for name,size,col in [('Title',29,'17483F'),('Heading 1',19,'17483F'),('Heading 2',13,'2B6A59'),('Heading 3',11,'17483F')]:
 st=d.styles[name]; st.font.name='Aptos'; st.font.size=Pt(size); st.font.bold=True; st.font.color.rgb=RGBColor.from_string(col)
d.styles['Normal'].font.name='Aptos'; d.styles['Normal'].font.size=Pt(10.5)
h=s.header.paragraphs[0]; h.text='GABINETE · MANUAL DE CONFIGURAÇÃO'; h.alignment=WD_ALIGN_PARAGRAPH.RIGHT; h.runs[0].font.size=Pt(8)
f=s.footer.paragraphs[0]; f.alignment=WD_ALIGN_PARAGRAPH.CENTER; rr=f.add_run('Configuração inicial · uso administrativo'); rr.font.size=Pt(8); rr.font.color.rgb=RGBColor(110,130,120)
# cover
p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.add_run('G').font.size=Pt(46); p.runs[0].font.color.rgb=RGBColor(52,140,103)
p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; r=p.add_run('Como configurar o sistema'); r.bold=True; r.font.size=Pt(28); r.font.color.rgb=RGBColor(23,58,52)
p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.add_run('Guia técnico e operacional para colocar o Gabinete em produção').font.size=Pt(13)
d.add_paragraph('')
t=d.add_table(rows=1,cols=1); t.alignment=WD_TABLE_ALIGNMENT.CENTER; shade(t.cell(0,0),'EAF5EF'); celltext(t.cell(0,0),'Importante\nA configuração real deve ser feita por um administrador técnico. O modo demonstração não autentica usuários nem envia dados para serviços externos.',False,'17483F')
d.add_page_break()
d.add_heading('1. Visão geral da implantação',1)
d.add_paragraph('A instalação real utiliza quatro blocos: banco e autenticação no Supabase; frontend no Cloudflare Pages; API no Cloudflare Worker; e integrações opcionais do Google Drive, Gemini e WhatsApp. Configure nesta ordem para reduzir erros.')
for a,b in [('1. Código','Clone o repositório e instale Node.js 20+, pnpm 10.15.0 e dependências.'),('2. Supabase','Crie o projeto, execute migrations em ordem e configure o primeiro usuário.'),('3. Worker','Configure secrets, CORS e publique a API.'),('4. Pages','Publique o frontend com as três variáveis públicas.'),('5. Integrações','Conecte Drive, Gemini e WhatsApp apenas quando o núcleo estiver funcionando.')]: step(d,a,b)
d.add_heading('2. Preparar o projeto',1)
d.add_paragraph('Na máquina de implantação:')
d.add_paragraph('git clone https://github.com/maprojetos9710/Gerenciador-de-Gabinete.git\ncd Gerenciador-de-Gabinete\npnpm install',style='Intense Quote')
d.add_paragraph('Valide antes de publicar:')
d.add_paragraph('pnpm typecheck\npnpm build',style='Intense Quote')
d.add_heading('3. Configurar o Supabase',1)
for x in ['Crie um projeto em supabase.com e guarde a URL e a chave pública anon.','No SQL Editor, execute as migrations supabase/migrations/202611240001_fase1_nucleo.sql até 202611240008_whatsapp_disparo_manual.sql, em ordem.','Execute supabase/seed.sql depois das migrations.','Em Authentication > Providers, habilite Email.','Ative confirmação de e-mail e use política de senha com no mínimo 12 caracteres.','Ative MFA TOTP para administrador, chefe de gabinete e vereador.']: bullet(d,x)
d.add_heading('4. Como cadastrar o primeiro usuário',1)
d.add_paragraph('O sistema atual não possui botão público “Criar conta”. O cadastro é administrativo: primeiro o usuário é criado no Supabase Auth; depois o mesmo UUID é vinculado à tabela public.usuarios. Sem o segundo passo, o login falha com a mensagem de conta não autorizada.')
d.add_heading('4.1 Criar a conta de autenticação',2)
step(d,'1. Acesse','Supabase > Authentication > Users.'); step(d,'2. Clique','Add user / Create new user.'); step(d,'3. Informe','e-mail institucional e uma senha com pelo menos 12 caracteres.'); step(d,'4. Confirme','o e-mail conforme a política do projeto.'); step(d,'5. Copie','o User UID exibido na lista de usuários.')
d.add_heading('4.2 Vincular o usuário ao gabinete',2)
d.add_paragraph('No SQL Editor, substitua os três valores e execute:')
d.add_paragraph("insert into public.usuarios (id, nome, papel, ativo)\nvalues ('UUID_DO_AUTH_USERS', 'Nome completo', 'assessor_legislativo', true);",style='Intense Quote')
d.add_paragraph('Papéis disponíveis: administrador, chefe_gabinete, assessor_legislativo, recepcao e vereador. Use o menor privilégio necessário. Para o primeiro usuário, o README recomenda papel administrador.')
d.add_heading('4.3 Cadastrar usuários seguintes',2)
d.add_paragraph('Repita o mesmo fluxo para cada integrante. Não compartilhe contas. Cada pessoa deve possuir e-mail institucional próprio, senha individual e papel compatível com sua função. Para desativar alguém, prefira marcar ativo=false e bloquear/remover o usuário no Authentication, preservando o histórico.')
d.add_heading('4.4 Primeiro acesso',2)
for x in ['Abra a URL publicada do sistema.','Informe e-mail e senha cadastrados.','Se o login for aceito, a API consulta /v1/me e valida public.usuarios.','Se aparecer “conta não está autorizada”, confira se o UUID do Auth é exatamente o mesmo de public.usuarios.id, se ativo=true e se o papel é válido.']: bullet(d,x)
d.add_page_break()
d.add_heading('5. Configurar API e Worker',1)
d.add_paragraph('Na pasta apps/api, faça login no Wrangler e configure os secrets. Nunca coloque service_role, chaves Google ou Gemini no frontend ou no repositório.')
d.add_paragraph('npx wrangler login\nnpx wrangler secret put SUPABASE_URL\nnpx wrangler secret put SUPABASE_ANON_KEY\nnpx wrangler secret put SUPABASE_SERVICE_ROLE_KEY\nnpx wrangler secret put GOOGLE_CLIENT_ID\nnpx wrangler secret put GOOGLE_CLIENT_SECRET\nnpx wrangler secret put GOOGLE_REDIRECT_URI\nnpx wrangler secret put GOOGLE_OAUTH_STATE_SECRET\nnpx wrangler secret put GOOGLE_TOKEN_ENCRYPTION_KEY\nnpx wrangler secret put GEMINI_API_KEY\nnpx wrangler deploy',style='Intense Quote')
d.add_paragraph('Configure CORS com o domínio exato do Cloudflare Pages, sem usar *. Teste /v1/health ou a rota de saúde disponível antes de conectar o frontend.')
d.add_heading('6. Publicar o frontend no Cloudflare Pages',1)
for x in ['Conecte o repositório privado ao Pages.','Build command: pnpm install --frozen-lockfile && pnpm --filter @gabinete/web build.','Diretório de saída: apps/web/dist.','Variáveis públicas: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY e VITE_API_URL.','Não adicione secrets do Worker ao Pages.']: bullet(d,x)
d.add_heading('7. Configurar Google Drive e Documentos',1)
for x in ['No Google Cloud Console, habilite Google Drive API e Google Docs API.','Crie credencial OAuth Web application.','Use como callback exatamente a GOOGLE_REDIRECT_URI do Worker, não a URL do Pages.','Na página Configurações, conecte a conta institucional.','Na página Documentos, clique em Preparar pastas.','Crie um Google Docs dentro de Modelos e cadastre seu ID.','Use placeholders como {{NOME_CIDADAO}}, {{PROTOCOLO}}, {{TEMA}} e {{CONTEUDO_IA}}.']: bullet(d,x)
d.add_heading('8. Configurar Assistente IA',1); d.add_paragraph('Configure GEMINI_API_KEY somente como secret do Worker e, se necessário, GEMINI_MODEL=gemini-2.5-flash. A IA gera rascunhos sanitizados; a equipe sempre revisa antes de usar. Ela não publica documento nem envia WhatsApp automaticamente.')
d.add_heading('9. Configurar Meta WhatsApp Cloud API',1)
for x in ['Crie um App Business no Meta for Developers e adicione o produto WhatsApp.','Conecte a WhatsApp Business Account e anote o Phone Number ID e o Business Account ID.','Crie um System User, atribua a conta e gere token permanente com whatsapp_business_messaging e whatsapp_business_management.','Configure como secrets do Worker META_WHATSAPP_ACCESS_TOKEN, META_WHATSAPP_VERIFY_TOKEN, META_WHATSAPP_APP_SECRET, META_WHATSAPP_API_VERSION e META_WHATSAPP_WEBHOOK_URL.','Em Configurações, informe os IDs e a URL pública /v1/webhooks/meta-whatsapp.','No Meta App, configure o webhook com o mesmo verify token e assine mensagens/status.','Use templates aprovados quando a janela de atendimento estiver encerrada; consentimento e SAIR continuam obrigatórios.','Consulte o manual específico manual_meta_whatsapp_cloud_api.docx para os testes e diagnósticos.']: bullet(d,x)
d.add_page_break()
d.add_heading('Organização anual no Google Drive',1); d.add_paragraph('O sistema cria automaticamente a estrutura Gabinete — Documentos, com as pastas Modelos e Gerados. Cada documento gerado é salvo em Gerados/ANO, por exemplo Gerados/2026, junto com seu PDF. A pasta do próximo ano é criada automaticamente quando o primeiro documento daquele ano for gerado.')
d.add_heading('10. Checklist de homologação',1)
for x in ['Login de administrador funciona.','Usuário sem registro em public.usuarios é bloqueado.','Usuário com ativo=false é bloqueado.','Novo atendimento cria cidadão, visita e demanda.','Atualização de status grava histórico.','Google Drive gera Docs e PDF sem alterar o modelo original.','IA mostra rascunho e exige revisão.','WhatsApp só enfileira cidadão com consentimento ativo.','SAIR revoga os consentimentos.','Backups, retenção, logs e monitoramento foram definidos fora do frontend.']: bullet(d,x)
d.add_heading('11. Variáveis de ambiente',1)
t=d.add_table(rows=1,cols=3); t.alignment=WD_TABLE_ALIGNMENT.CENTER
for i,hdr in enumerate(['Variável','Onde fica','Uso']): shade(t.rows[0].cells[i],'17483F'); celltext(t.rows[0].cells[i],hdr,True,'FFFFFF')
for row in [('VITE_SUPABASE_URL','Pages','URL pública do Supabase'),('VITE_SUPABASE_ANON_KEY','Pages','chave pública anon'),('VITE_API_URL','Pages','URL pública do Worker'),('SUPABASE_SERVICE_ROLE_KEY','Worker secret','operações internas; nunca expor'),('GOOGLE_*','Worker secret','OAuth e cifragem do Drive'),('GEMINI_API_KEY','Worker secret','rascunhos do Assistente IA'),('CORS_ORIGIN','Worker','domínio exato do Pages')]:
 cells=t.add_row().cells
 for i,v in enumerate(row): celltext(cells[i],v)
d.add_heading('12. Diagnóstico rápido',1)
for a,b in [('Tela de login entra em demonstração','VITE_SUPABASE_URL ou VITE_SUPABASE_ANON_KEY não foram configuradas.'),('Conta não autorizada','O UUID do Auth não possui linha correspondente em public.usuarios, ou o usuário está inativo.'),('API não configurada','VITE_API_URL está ausente ou aponta para endereço incorreto.'),('Drive vazio','OAuth, migrations, callback ou secrets do Worker estão incompletos.'),('WhatsApp não conecta','Worker persistente, sessão, token ou migration ainda não foram configurados.')]: step(d,a,b)
d.add_heading('Observação sobre o manual operacional',1); d.add_paragraph('O Manual do usuário explica as páginas e os fluxos de trabalho. Ele não detalha o cadastro administrativo de usuários; este guia complementa aquela documentação e deve ser usado pelo responsável técnico.')
d.save(OUT); print(OUT)
