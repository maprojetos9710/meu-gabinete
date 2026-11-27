

## Fases 4 a 6 — operação preparada

A fila WhatsApp é transacional e só aceita retorno quando há consentimento ativo. O worker persistente em `jobs/whatsapp` mantém a sessão Baileys, reconecta quando necessário e envia os itens da fila. Se a sessão for desconectada, a Central de disparos solicita um novo código temporário de acesso. O comando `SAIR` deve ser tratado antes de qualquer novo envio e revoga os consentimentos de retorno e informativo.

Informativos sempre começam como rascunho. A aprovação exige checklist de linguagem institucional, ausência de pedido de voto, ausência de dados pessoais e revisão jurídica. Um período cadastrado em `periodos_defeso` bloqueia a aprovação e o agendamento.

A central Operação e governança mostra fila, informativos, auditoria, solicitações do titular e situação de backups. A interface não exporta contatos. As configurações externas, secrets e execução real das migrations serão reunidas no encerramento do projeto. Os registros de `workflow_execucoes`, `backup_execucoes` e `politicas_retencao` são contratos de controle e observabilidade; o executor agendado de manutenção, armazenamento de backup, teste de restauração e aplicação automática de retenção dependem da infraestrutura externa final e não são simulados pelo sistema.

## Modelos e momentos de mensagens

Em **Operação e governança**, administrador e chefe de gabinete podem editar os modelos e ativar os momentos: após cadastro, após visita, na criação da demanda, na mudança de status, três dias antes do prazo e no vencimento. O atraso é configurado em minutos e os textos aceitam os placeholders exibidos na tela.

Essa tela define a regra operacional, mas não liga sozinha o executor de workflows. A execução final deverá ser configurada posteriormente e sempre validará consentimento ativo, além de respeitar o opt-out `SAIR`.

## Assistente IA

O Assistente IA é um apoio para produzir rascunhos a partir de contexto sanitizado. A equipe escolhe a demanda e o tipo de minuta, revisa o resultado e decide se confirma ou descarta. A ferramenta não envia WhatsApp, não publica documentos e não substitui a decisão humana.

## IA dentro de Documentos

A Central de documentos possui um compositor de IA integrado. Depois de selecionar a demanda e o modelo, a equipe pode gerar uma minuta sanitizada, revisar o conteúdo na própria tela e só então gerar o Docs + PDF. Para incorporar o texto, o modelo do Google Docs deve conter o placeholder `{{CONTEUDO_IA}}`. A confirmação da minuta é registrada antes da geração; o cidadão nunca recebe a mensagem automaticamente.

A área de Assistente IA não aparece como página separada: a geração de minutas fica dentro da Central de documentos, junto da revisão e da geração do Google Docs/PDF.

A antiga área de Operação e governança foi simplificada para a **Central de disparos**, dedicada exclusivamente às mensagens padrão de cadastro, visita, andamento da demanda e à fila de envio.

## Disparo manual livre

O disparo manual não depende de uma demanda. A equipe escolhe o cidadão destinatário, digita o título, escreve o texto e pode anexar um arquivo de até 5 MB. O banco valida o consentimento ativo antes de colocar o item na fila; o worker envia texto, imagem ou documento com o título como legenda. A migration `202611240008_whatsapp_disparo_manual.sql` prepara esse contrato e não é executada automaticamente.

O Novo disparo permite selecionar o público por todos os cidadãos com consentimento, bairro ou cidadão específico. Os indicadores de temas e status ficam na página Início; o Painel não aparece mais na barra lateral.


## WhatsApp Baileys e código de acesso

A sessão comercial usa Baileys em um worker persistente. O painel não guarda a credencial da sessão: ele apenas mostra o estado, o telefone vinculado e o código temporário de pareamento. Quando estiver desconectado, clique em **Gerar código de acesso** na Central de disparos e digite o código no WhatsApp do telefone do gabinete em **Dispositivos conectados > Conectar com número de telefone**.

A pasta de autenticação do Baileys (`BAILEYS_AUTH_DIR`) deve permanecer em armazenamento persistente e fora do repositório. Configure `WHATSAPP_PAIRING_PHONE` com o telefone que receberá o pareamento. O backend continua validando consentimento, idempotência, tentativas e o comando `SAIR`.

## Organização anual dos documentos

Ao gerar um documento, o sistema cria ou reutiliza automaticamente a estrutura `Gabinete — Documentos/Modelos` e `Gabinete — Documentos/Gerados/ANO`. O Google Docs e o PDF de cada documento são salvos na pasta do ano correspondente, como `Gerados/2026`. No ano seguinte, a pasta anual é criada automaticamente na primeira geração.
