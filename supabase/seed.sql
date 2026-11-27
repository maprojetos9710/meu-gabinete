insert into public.configuracoes(chave, valor, descricao) values
('nome_camara', '"{{NOME_CAMARA}}"', 'Nome oficial da Câmara controladora dos dados'),
('nome_vereador', '"{{NOME_VEREADOR}}"', 'Nome do vereador'),
('cidade', '"{{CIDADE}}"', 'Município do gabinete'),
('telefone_gabinete', '"{{TELEFONE_GABINETE}}"', 'Telefone institucional'),
('email_gabinete', '"{{EMAIL_GABINETE}}"', 'E-mail institucional'),
('versao_aviso_privacidade', '"v1"', 'Versão do aviso registrada nos consentimentos'),
('texto_privacidade_resumido', '"Coletamos somente os dados necessários para atender e acompanhar seu pedido. Você pode consultar, corrigir ou solicitar seus direitos pelo contato do encarregado da Câmara."', 'Aviso exibido no atendimento'),
('texto_t1', '"Olá, {primeiro_nome}. Aqui é do Gabinete do Vereador {NOME_VEREADOR}, na {NOME_CAMARA}. Obrigado pela visita. Sua solicitação sobre {tema} foi registrada com o protocolo {protocolo}, e avisaremos por aqui quando houver novidade. Para não receber mais mensagens, responda SAIR."', 'Mensagem transacional recebida'),
('texto_t2', '"Olá, {primeiro_nome}. Obrigado pela visita ao Gabinete do Vereador {NOME_VEREADOR}. Quando precisar, estamos à disposição pelo {TELEFONE_GABINETE}. Para não receber mais mensagens, responda SAIR."', 'Mensagem visita sem demanda'),
('texto_t3', '"Olá, {primeiro_nome}. Seu pedido {protocolo} ({tema}, {bairro_local}) foi apresentado na Câmara como {tipo_documento} nº {numero_oficial}/{ano}. Avisaremos quando houver resposta da Prefeitura."', 'Mensagem protocolada'),
('texto_t4', '"Olá, {primeiro_nome}. Sobre o pedido {protocolo} ({tema}): {texto_retorno}. Obrigado por nos procurar."', 'Mensagem atendida'),
('texto_t5', '"Olá, {primeiro_nome}. Sobre o pedido {protocolo} ({tema}): {texto_explicacao}. Se quiser conversar sobre outros caminhos, fale com o gabinete pelo {TELEFONE_GABINETE}."', 'Mensagem não atendida'),
('texto_t6', '"Pronto, você não receberá mais mensagens do gabinete. Se mudar de ideia, é só nos procurar."', 'Confirmação de revogação')
on conflict (chave) do nothing;

insert into public.bairros(nome) values ('Centro'), ('Jardim América'), ('Vila Nova'), ('Jardim das Flores'), ('Parque Industrial') on conflict (nome) do nothing;
insert into public.temas(nome, prazo_padrao_dias) values ('Iluminação', 10), ('Pavimentação', 15), ('Poda', 10), ('Limpeza', 7), ('Saúde', 3), ('Educação', 10), ('Transporte', 10), ('Assistência social', 7), ('Outros', 10) on conflict (nome) do nothing;
