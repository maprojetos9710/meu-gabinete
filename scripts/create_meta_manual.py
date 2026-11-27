from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from pathlib import Path
ROOT=Path('/home/ubuntu/gabinete'); OUT=ROOT/'docs'/'manual_meta_whatsapp_cloud_api.docx'
def shade(cell, fill):
    tcPr=cell._tc.get_or_add_tcPr(); shd=OxmlElement('w:shd'); shd.set(qn('w:fill'),fill); tcPr.append(shd)
def bullet(d, text): d.add_paragraph(text, style='List Bullet')
def step(d, title, text):
    p=d.add_paragraph(); r=p.add_run(title+' — '); r.bold=True; p.add_run(text)
d=Document(); sec=d.sections[0]; sec.top_margin=Inches(.7); sec.bottom_margin=Inches(.7); sec.left_margin=Inches(.8); sec.right_margin=Inches(.8)
for name,size,col in [('Title',28,'17483F'),('Heading 1',19,'17483F'),('Heading 2',13,'2B6A59')]:
    st=d.styles[name]; st.font.name='Aptos'; st.font.size=Pt(size); st.font.bold=True; st.font.color.rgb=RGBColor.from_string(col)
d.styles['Normal'].font.name='Aptos'; d.styles['Normal'].font.size=Pt(10.5)
h=sec.header.paragraphs[0]; h.text='GABINETE · MANUAL META WHATSAPP CLOUD API'; h.alignment=WD_ALIGN_PARAGRAPH.RIGHT; h.runs[0].font.size=Pt(8)
f=sec.footer.paragraphs[0]; f.alignment=WD_ALIGN_PARAGRAPH.CENTER; f.add_run('Integração oficial Meta · configuração administrativa').font.size=Pt(8)
p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; r=p.add_run('G'); r.bold=True; r.font.size=Pt(48); r.font.color.rgb=RGBColor(52,140,103)
p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; r=p.add_run('WhatsApp Cloud API'); r.bold=True; r.font.size=Pt(29); r.font.color.rgb=RGBColor(23,58,52)
p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.add_run('Manual técnico de configuração e operação').font.size=Pt(13)
t=d.add_table(rows=1, cols=1); shade(t.cell(0,0),'EAF5EF'); t.cell(0,0).text='Regra de segurança\nO access token, o App Secret e o Verify Token ficam exclusivamente nos secrets do Worker. Nunca cole essas informações na tela, no Pages, no navegador ou em arquivos versionados.'
d.add_page_break()
d.add_heading('1. O que será configurado',1)
d.add_paragraph('O sistema usa a WhatsApp Business Platform Cloud API da Meta. A Central de disparos cria itens na fila; o worker persistente chama o Graph API. A Meta envia confirmações, mensagens recebidas e status por webhook. O fluxo comercial não usa QR Code nem Baileys.')
for x in ['Meta App com o produto WhatsApp','WhatsApp Business Account (WABA/Messaging Account)','número comercial e Phone Number ID','System User e token permanente','permissões whatsapp_business_messaging e whatsapp_business_management','webhook público com verificação e recebimento de eventos','templates aprovados para mensagens fora da janela de atendimento']: bullet(d,x)
d.add_heading('2. Criar o aplicativo na Meta',1)
for a,b in [('1. Acesse','Meta for Developers e entre com a conta administradora do Business Portfolio.'),('2. Crie','um App do tipo Business e adicione o produto WhatsApp.'),('3. Conecte','ou crie a WhatsApp Business Account usada pelo gabinete.'),('4. Cadastre','o número comercial e conclua a verificação exigida pela Meta.'),('5. Anote','o Phone Number ID e o WhatsApp Business Account ID exibidos no painel.')]: step(d,a,b)
d.add_heading('3. Gerar token permanente',1)
d.add_paragraph('O token temporário serve para testes. Para produção, crie um System User no Business Settings, atribua a ele o Business Portfolio e a conta WhatsApp, e gere um token permanente para o App com as permissões de mensagens e gerenciamento da conta. Armazene o valor somente como secret do Worker.')
d.add_heading('4. Configurar os secrets do Worker',1)
d.add_paragraph('Na pasta apps/api, execute os comandos abaixo e informe os valores quando o Wrangler solicitar:')
d.add_paragraph('npx wrangler secret put META_WHATSAPP_ACCESS_TOKEN\nnpx wrangler secret put META_WHATSAPP_VERIFY_TOKEN\nnpx wrangler secret put META_WHATSAPP_APP_SECRET\nnpx wrangler secret put META_WHATSAPP_API_VERSION\nnpx wrangler secret put META_WHATSAPP_PHONE_NUMBER_ID\nnpx wrangler secret put META_WHATSAPP_BUSINESS_ACCOUNT_ID\nnpx wrangler secret put META_WHATSAPP_WEBHOOK_URL', style='Intense Quote')
d.add_paragraph('Use META_WHATSAPP_API_VERSION=v24.0 ou a versão Graph suportada pelo ambiente. O verify token é uma frase aleatória longa criada pelo administrador; ele não precisa ser igual ao access token.')
d.add_heading('5. Configurar a tela do sistema',1)
for x in ['Entre como administrador.','Abra Configurações > Meta WhatsApp Cloud API.','Informe Phone Number ID, WhatsApp Business Account ID, número exibido e a URL pública do webhook.','Salve. A tela mostra os IDs e o estado, mas nunca exibe o token.','Confirme que o status passa a indicar configuração completa depois que os secrets estiverem publicados.']: bullet(d,x)
d.add_heading('6. Configurar o webhook na Meta',1)
d.add_paragraph('No produto WhatsApp do Meta App, informe a URL pública terminada em /v1/webhooks/meta-whatsapp e o mesmo valor definido em META_WHATSAPP_VERIFY_TOKEN. A Meta fará uma requisição GET com hub.mode, hub.verify_token e hub.challenge. O Worker responde o challenge quando o token confere. Depois assine os campos de mensagens e status.')
d.add_heading('7. Templates e janela de atendimento',1)
d.add_paragraph('Mensagens livres são adequadas dentro da janela de atendimento iniciada pelo cidadão. Fora dela, a Meta exige um template aprovado. Crie templates para cadastro, visita, atualização de demanda e lembrete de prazo, aguarde a aprovação e mantenha os nomes sincronizados com os modelos da Central de disparos. Consentimento do cidadão continua obrigatório no sistema, independentemente da regra da Meta.')
d.add_heading('Organização anual',1); d.add_paragraph('Após a geração, o Docs e o PDF ficam em Gabinete — Documentos/Gerados/ANO. A pasta anual é criada automaticamente e não precisa ser informada no cadastro do documento.')
d.add_heading('8. Testes',1)
for x in ['Use primeiro o número de teste fornecido pelo Meta App.','Adicione seu telefone como destinatário de teste no painel da Meta.','Confirme a verificação do webhook usando o botão de teste do painel.','Crie um disparo para um cidadão com consentimento ativo.','Confira o status no Graph API e na fila do sistema.','Envie SAIR e confirme que os consentimentos de retorno e informação foram revogados.','Teste uma mensagem fora da janela usando um template aprovado.']: bullet(d,x)
d.add_heading('9. Diagnóstico',1)
for a,b in [('403 na verificação','META_WHATSAPP_VERIFY_TOKEN do Worker não é igual ao valor informado na Meta.'),('Graph API rejeita token','Token expirado, sem permissão, ou System User sem acesso à conta WhatsApp.'),('Número inválido','Use Phone Number ID, não o número formatado do telefone.'),('Webhook não recebe eventos','URL pública incorreta, HTTPS ausente ou campos não assinados no painel.'),('Mensagem fora da janela falha','Use um template aprovado e envie o nome/idioma/variáveis corretos.'),('Anexo falha','Publique o arquivo em Storage e adapte o worker para o fluxo de mídia da Cloud API antes de reprocessar.')]: step(d,a,b)
d.add_heading('10. Referências oficiais',1)
for x in ['https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started','https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview','https://developers.facebook.com/documentation/business-messaging/whatsapp/about-the-platform']: bullet(d,x)
d.save(OUT); print(OUT)
