# Referências oficiais — WhatsApp Business Platform

- [Meta — WhatsApp Cloud API Get Started](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started) — atualizado em 4 nov. 2026. O fluxo inclui criar app Meta com o caso de uso WhatsApp, conectar uma Messaging account, obter Phone Number ID e Messaging Account ID, gerar token, enviar mensagem de teste, configurar webhook e depois gerar token permanente via System User.
- [Meta — WhatsApp webhooks](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview) — atualizado em 4 nov. 2026. Webhooks são requisições JSON enviadas pela Meta para um endpoint do integrador e podem informar mensagens recebidas, status de mensagens enviadas, eventos de conta e qualidade de templates. Os payloads podem trazer `phone_number_id`, `wa_id`/BSUID e mensagens.
- [Meta — About the WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/about-the-platform) — atualizado em 4 ago. 2026. A Cloud API oferece mensagens de texto, mídia e interativas. A plataforma usa Business Portfolio, WhatsApp account, Messaging account, business app e tokens/permissões. Templates são necessários para mensagens fora da janela de atendimento ao cliente e geralmente precisam de aprovação. Ao começar, a Meta cria recursos de teste.

## Decisões de produto

A nova configuração do sistema usa a Meta WhatsApp Cloud API como provedor oficial. O access token permanece como secret do Worker; o navegador trabalha apenas com IDs, status e dados não sensíveis. O painel não usa QR Code ou Baileys para a conexão oficial. O webhook oficial fica em `/v1/webhooks/meta-whatsapp` e usa um verify token configurado no Worker.
