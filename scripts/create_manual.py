from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.enum.style import WD_STYLE_TYPE
from pathlib import Path

ROOT=Path('/home/ubuntu/gabinete')
OUT=ROOT/'docs'/'manual_usuario_gabinete.docx'
ASSETS=ROOT/'docs'/'manual-assets'

def shade(cell, fill):
    tcPr=cell._tc.get_or_add_tcPr(); shd=OxmlElement('w:shd'); shd.set(qn('w:fill'), fill); tcPr.append(shd)
def set_cell_text(cell, text, bold=False, color=None):
    cell.text=''; p=cell.paragraphs[0]; r=p.add_run(text); r.bold=bold
    if color: r.font.color.rgb=RGBColor.from_string(color)
    cell.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER

def add_bullet(doc, text):
    p=doc.add_paragraph(style='List Bullet'); p.add_run(text); return p

def add_step(doc, title, text):
    p=doc.add_paragraph(); r=p.add_run(title+' — '); r.bold=True; p.add_run(text)

def add_screenshot(doc, filename, caption):
    path=ASSETS/filename
    if path.exists():
        p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER
        # keep tall screens readable without dominating the document
        from PIL import Image
        w,h=Image.open(path).size
        if h/w > 1.45: doc.add_picture(str(path), width=Inches(4.55))
        else: doc.add_picture(str(path), width=Inches(6.25))
        p=doc.paragraphs[-1]; p.alignment=WD_ALIGN_PARAGRAPH.CENTER
        c=doc.add_paragraph(caption); c.alignment=WD_ALIGN_PARAGRAPH.CENTER; c.runs[0].italic=True; c.runs[0].font.size=Pt(9); c.runs[0].font.color.rgb=RGBColor(100,120,112)

def page_title(doc, number, title, intro):
    doc.add_heading(f'{number}. {title}', level=1); doc.add_paragraph(intro)

doc=Document()
sec=doc.sections[0]; sec.top_margin=Inches(.65); sec.bottom_margin=Inches(.65); sec.left_margin=Inches(.8); sec.right_margin=Inches(.8)
styles=doc.styles
styles['Normal'].font.name='Aptos'; styles['Normal']._element.rPr.rFonts.set(qn('w:eastAsia'),'Aptos'); styles['Normal'].font.size=Pt(10.5)
for name,size,color in [('Title',30,'17483F'),('Heading 1',19,'17483F'),('Heading 2',13,'2B6A59'),('Heading 3',11,'17483F')]:
    st=styles[name]; st.font.name='Aptos Display'; st.font.size=Pt(size); st.font.bold=True; st.font.color.rgb=RGBColor.from_string(color)
# Header/footer
header=sec.header.paragraphs[0]; header.text='GABINETE · MANUAL DO USUÁRIO'; header.alignment=WD_ALIGN_PARAGRAPH.RIGHT; header.runs[0].font.size=Pt(8); header.runs[0].font.color.rgb=RGBColor(105,130,120)
footer=sec.footer.paragraphs[0]; footer.alignment=WD_ALIGN_PARAGRAPH.CENTER; r=footer.add_run('Manual operacional · versão de demonstração'); r.font.size=Pt(8); r.font.color.rgb=RGBColor(120,135,128)
# Cover
p=doc.add_paragraph(); p.space_after=Pt(35); p.alignment=WD_ALIGN_PARAGRAPH.CENTER
r=p.add_run('G'); r.bold=True; r.font.size=Pt(44); r.font.color.rgb=RGBColor(52,140,103)
p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; r=p.add_run('Gabinete'); r.bold=True; r.font.size=Pt(30); r.font.color.rgb=RGBColor(23,58,52)
p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; r=p.add_run('Manual do usuário'); r.bold=True; r.font.size=Pt(24); r.font.color.rgb=RGBColor(23,58,52)
p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.add_run('Gestão de atendimento, demandas, documentos e WhatsApp').font.size=Pt(13)
doc.add_paragraph('')
t=doc.add_table(rows=1, cols=1); t.alignment=WD_TABLE_ALIGNMENT.CENTER; cell=t.cell(0,0); shade(cell,'EAF5EF'); set_cell_text(cell,'Objetivo\nOrientar a equipe do gabinete na utilização diária do sistema, com foco em atendimento, acompanhamento de demandas, documentos e comunicação pelo WhatsApp.',False,'17483F')
doc.add_paragraph('')
p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.add_run('Material ilustrado com telas do modo demonstração.').italic=True

doc.add_page_break(); doc.add_heading('Como usar este manual', level=1)
doc.add_paragraph('O sistema foi organizado para que a equipe registre o atendimento uma vez e acompanhe seus desdobramentos até a conclusão. Use o menu lateral para navegar entre as áreas. Os dados exibidos nas imagens são fictícios.')
doc.add_heading('Mapa rápido', level=2)
table=doc.add_table(rows=1, cols=3); table.alignment=WD_TABLE_ALIGNMENT.CENTER
for i,h in enumerate(['Página','Use para','Resultado']): shade(table.rows[0].cells[i],'17483F'); set_cell_text(table.rows[0].cells[i],h,True,'FFFFFF')
rows=[('Início','Ver prazos, métricas e indicadores','Prioridades do dia'),('Novo atendimento','Cadastrar cidadão, visita e demanda','Protocolo de acompanhamento'),('Cidadãos','Consultar cadastros e consentimentos','Base organizada'),('Demandas','Atualizar status e prazos','Fila operacional'),('Documentos','Criar minutas e arquivos','Docs e PDF no Drive'),('Central de disparos','Configurar e enfileirar WhatsApp','Comunicação controlada'),('Configurações','Conectar integrações e sessão','Ambiente pronto')]
for row in rows:
    cells=table.add_row().cells
    for i,v in enumerate(row): set_cell_text(cells[i],v)
doc.add_heading('Fluxo recomendado', level=2)
for n,(a,b) in enumerate([('1. Atendimento','Identifique ou cadastre o cidadão.'),('2. Consentimento','Registre as preferências de comunicação.'),('3. Demanda','Descreva o pedido, tema e prazo.'),('4. Acompanhamento','Atualize status, responsável e prazo.'),('5. Comunicação','Use modelos ou disparos manuais autorizados.'),('6. Documento','Gere minutas e arquivos quando necessário.')]): add_step(doc,a,b)

# sections
sections=[
('1','Início','É a visão diária da operação. Mostra o que merece atenção sem substituir as páginas de trabalho.', '01-inicio.png','Página Início no modo demonstração.'),
('2','Novo atendimento','Use esta página para conduzir o registro completo de cidadão, visita e demanda.', '02-novo-atendimento.png','Primeiro passo: localizar um cadastro existente ou iniciar um novo.'),
('3','Cidadãos','Centraliza os cadastros e facilita a consulta por nome, telefone ou bairro.', '03-cidadaos.png','Lista de cidadãos com contato, bairro, endereço, consentimentos e data de cadastro.'),
('4','Demandas','É a fila de acompanhamento dos pedidos registrados pelo gabinete.', '04-demandas.png','Lista de demandas com tema, status, prazo e responsável.'),
('5','Documentos','Concentra modelos, geração de documentos e o Assistente IA para elaboração de minutas.', '05-documentos.png','Central de documentos com modelos, geração e histórico.'),
('6','Central de disparos','Administra mensagens padrão, disparos manuais e fila do WhatsApp.', '06-central-disparos.png','Central de disparos e modelos configuráveis.'),
('7','Configurações','Reúne os dados institucionais e as conexões do Google Drive e WhatsApp.', '07-configuracoes.png','Configurações, Google Drive e integração Meta WhatsApp Cloud API.')]

# detailed content before image each
for idx,(num,title,intro,img,cap) in enumerate(sections):
    doc.add_page_break(); page_title(doc,num,title,intro)
    if title=='Início':
        doc.add_heading('O que aparece',2)
        for x in ['Resumo de atendimentos e demandas em andamento.','Demandas vencidas, próximas do vencimento e no prazo.','Últimas movimentações da equipe.','Indicadores de demandas por tema e por status.','Botão Novo atendimento para iniciar um registro.']: add_bullet(doc,x)
        doc.add_heading('Como operar',2); add_step(doc,'Ver prioridades','comece pelas demandas vencidas e pelas que vencem nos próximos dias.'); add_step(doc,'Abrir a fila','clique em Ver todas para ir a Demandas.'); add_step(doc,'Iniciar registro','clique em Novo atendimento quando chegar uma nova solicitação.')
    elif title=='Novo atendimento':
        doc.add_heading('Passo a passo',2)
        add_step(doc,'1. Identificar','escolha Buscar cidadão existente para evitar duplicidade ou Cadastrar novo cidadão.'); add_step(doc,'2. Cadastrar','informe nome, telefone, bairro e endereço.'); add_step(doc,'3. Consentimentos e visita','marque retorno pelo WhatsApp e/ou informativos, depois registre o motivo da visita.'); add_step(doc,'4. Demanda','selecione o tema, descreva o pedido e indique se o local é o endereço do cidadão.'); add_step(doc,'5. Prazo','confira o prazo padrão; se necessário, altere-o com justificativa.'); add_step(doc,'6. Concluir','crie a demanda e guarde o protocolo gerado.')
        doc.add_heading('Boas práticas',2); add_bullet(doc,'Pesquise antes de cadastrar para não criar duplicidade.'); add_bullet(doc,'Registre somente dados necessários.'); add_bullet(doc,'Revise o telefone e o consentimento antes de avançar.')
    elif title=='Cidadãos':
        doc.add_heading('Funções',2)
        for x in ['Busca global por nome, telefone ou bairro.','Visualização do endereço cadastrado.','Indicadores de consentimento para retorno e informativos.','Acesso rápido para iniciar Novo atendimento.']: add_bullet(doc,x)
        doc.add_heading('Leitura da tabela',2); add_step(doc,'Retorno','indica autorização ativa para mensagens transacionais.'); add_step(doc,'Info','indica autorização para informativos institucionais.'); add_step(doc,'Endereço','mostra logradouro e número registrados para o cidadão.')
    elif title=='Demandas':
        doc.add_heading('Funções',2)
        for x in ['Pesquisar por protocolo, cidadão, tema ou bairro.','Filtrar por status.','Alterar o status diretamente na tabela.','Visualizar prazo, atraso e responsável.','Abrir Novo atendimento para criar uma nova demanda.']: add_bullet(doc,x)
        doc.add_heading('Status',2); doc.add_paragraph('Use Recebida quando o pedido acabou de entrar; Em análise durante a avaliação; Protocolada ou Aguardando Prefeitura quando depender de encaminhamento externo; Atendida ao concluir; Não atendida quando houver resposta negativa; e Arquivada para encerramento administrativo.')
    elif title=='Documentos':
        doc.add_heading('Funções',2)
        for x in ['Criar e manter modelos autorizados do Google Docs.','Usar placeholders como PROTOCOLO, TEMA e NOME_CIDADAO.','Selecionar uma demanda e gerar uma cópia Docs + PDF.','Gerar uma minuta com IA dentro da própria página.','Revisar a minuta antes de gerar o arquivo.','Consultar documentos gerados e criar novas versões.']: add_bullet(doc,x)
        doc.add_heading('Fluxo de documento',2); add_step(doc,'Configurações','conecte o Google Drive.'); add_step(doc,'Modelos','cadastre o ID do Google Docs e os placeholders.'); add_step(doc,'Minuta','selecione a demanda e gere o rascunho, quando necessário.'); add_step(doc,'Revisão','confira o conteúdo antes da geração.'); add_step(doc,'Geração','crie o Docs e o PDF sem alterar o modelo original.')
    elif title=='Central de disparos':
        doc.add_heading('Mensagens padrão',2); doc.add_paragraph('Configure os textos e atrasos para cadastro, visita, criação de demanda, mudança de andamento, três dias antes do prazo e vencimento. Cada modelo pode ser ativado ou desativado.')
        doc.add_heading('Novo disparo',2)
        for x in ['Todos os cidadãos com consentimento ativo.','Cidadãos de um bairro.','Um cidadão específico.','Título digitado no momento do envio.','Texto e anexo opcional.','Revisão antes de colocar na fila.']: add_bullet(doc,x)
        doc.add_heading('Fila',2); doc.add_paragraph('Acompanhe as mensagens recentes e seus status. O sistema não deve enviar mensagens para cidadãos sem consentimento ativo. O comando SAIR revoga as autorizações de WhatsApp.')
    elif title=='Configurações':
        doc.add_heading('Dados institucionais',2); doc.add_paragraph('Preencha nome da Câmara, nome do vereador, cidade e telefone do gabinete. Esses dados serão usados em documentos e comunicações.')
        doc.add_heading('Google Drive',2); add_step(doc,'Conectar','autorize a conta Google que armazenará os documentos.'); add_step(doc,'Desconectar','remove a autorização do sistema; os arquivos já criados permanecem no Drive.')
        doc.add_heading('Meta WhatsApp Cloud API',2); add_step(doc,'Configurar','o administrador informa Phone Number ID, WhatsApp Business Account ID e URL do webhook em Configurações.'); add_step(doc,'Operar','a Central de disparos usa a fila e o Graph API oficial; o access token fica protegido no Worker e não há QR Code no fluxo comercial.')
    add_screenshot(doc,img,cap)

# appendix

doc.add_page_break(); doc.add_heading('8. Regras de segurança e LGPD', level=1)
for x in ['Use somente dados necessários para o atendimento.','Mantenha consentimentos atualizados e respeite revogações.','Não exporte listas de contatos sem autorização e finalidade definida.','Revise minutas da IA antes de usar.','Proteja credenciais e nunca coloque chaves em arquivos versionados.','Use o modo demonstração apenas com dados fictícios.']: add_bullet(doc,x)
doc.add_heading('9. Checklist de configuração', level=1)
for x in ['Supabase: URL, chaves, usuários, papéis, RLS e migrations.','API: URL publicada e CORS configurado.','Frontend: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY e VITE_API_URL.','Google: APIs Drive/Docs, OAuth, callback e conta autorizada.','IA: GEMINI_API_KEY e modelo configurados.','Meta WhatsApp: META_WHATSAPP_ACCESS_TOKEN, META_WHATSAPP_VERIFY_TOKEN, META_WHATSAPP_APP_SECRET, IDs, versão Graph e webhook.','Templates: mensagens fora da janela de atendimento devem usar templates aprovados pela Meta.','Operação: configurar executor dos disparos automáticos e monitorar a fila.']: add_bullet(doc,x)
doc.add_heading('Organização anual no Google Drive', level=1); doc.add_paragraph('Cada documento gerado é salvo automaticamente em Gabinete — Documentos/Gerados/ANO, junto com seu PDF. A pasta do novo ano é criada na primeira geração daquele ano.')
doc.add_heading('10. Modo demonstração', level=1); doc.add_paragraph('O modo demonstração usa cidadãos, demandas e modelos fictícios. É possível navegar, testar o fluxo de atendimento, editar modelos e simular disparos. Google Drive, IA real e envio real pela Meta Cloud API dependem das configurações externas e não são executados nesse modo.')
# save
doc.save(OUT)
print(OUT)
