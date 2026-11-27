-- Configuração não sensível da Meta Cloud API.
-- O access token, App Secret e Verify Token permanecem exclusivamente nos secrets do Worker.
insert into public.configuracoes (chave, valor, descricao)
values
  ('meta_whatsapp_phone_number_id', '""'::jsonb, 'Phone Number ID da Meta WhatsApp Cloud API'),
  ('meta_whatsapp_business_account_id', '""'::jsonb, 'WhatsApp Business Account ID da Meta'),
  ('meta_whatsapp_display_phone', '""'::jsonb, 'Número comercial exibido pelo WhatsApp'),
  ('meta_whatsapp_webhook_url', '""'::jsonb, 'URL pública do webhook Meta')
on conflict (chave) do nothing;
