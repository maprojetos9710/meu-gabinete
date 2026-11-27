# Worker WhatsApp Baileys

Processo persistente separado do Cloudflare Worker. Ele mantém a sessão Baileys cifrada com AES-256-GCM, consulta a fila de mensagens por RPC protegida, aplica retry controlado e envia eventos mínimos ao endpoint autenticado do Worker.

O processo nunca exporta contatos e só envia mensagens para cidadãos com consentimento ativo de retorno. A mensagem `SAIR` revoga os consentimentos de retorno e informativo antes de qualquer novo envio. O QR deve ser exibido apenas no terminal protegido do operador.

Variáveis esperadas: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `WHATSAPP_JOB_TOKEN`, `WHATSAPP_SESSION_KEY`, `WHATSAPP_API_URL` e opcionalmente `WHATSAPP_SESSION_DIR`. A sessão cifrada não deve ser versionada nem copiada para logs ou backups sem criptografia.
