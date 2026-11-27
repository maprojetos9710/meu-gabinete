-- Pareamento por código para a sessão Baileys persistente.
-- O código é temporário; as credenciais reais continuam somente no worker.
alter table public.whatsapp_sessoes
  add column if not exists solicitacao_codigo_em timestamptz,
  add column if not exists codigo_acesso text,
  add column if not exists codigo_expira_em timestamptz;

comment on column public.whatsapp_sessoes.solicitacao_codigo_em is 'Última solicitação de novo código de pareamento feita pelo painel';
comment on column public.whatsapp_sessoes.codigo_acesso is 'Código temporário de pareamento Baileys';
comment on column public.whatsapp_sessoes.codigo_expira_em is 'Expiração do código temporário de pareamento';
