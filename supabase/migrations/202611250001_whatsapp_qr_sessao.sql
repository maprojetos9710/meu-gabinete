-- QR temporário para vincular a sessão Baileys pelo painel de Configurações.
-- A credencial da sessão permanece no arquivo criptografado do worker.
alter table public.whatsapp_sessoes
  add column if not exists qr_code text,
  add column if not exists qr_expira_em timestamptz;

comment on column public.whatsapp_sessoes.qr_code is 'QR temporário de vinculação; não é a credencial persistida da sessão';
comment on column public.whatsapp_sessoes.qr_expira_em is 'Expiração do QR temporário';
