-- Fase 4 complementar: disparo manual livre, sem vínculo obrigatório com demanda.
-- A migration não é executada automaticamente nesta etapa.
alter table public.whatsapp_mensagens
  add column if not exists titulo text,
  add column if not exists anexo jsonb;

create or replace function public.enfileirar_whatsapp_manual(
  p_cidadao_id uuid,
  p_titulo text,
  p_texto text,
  p_anexo jsonb,
  p_idempotencia text
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_telefone text;
begin
  if not public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','recepcao','vereador') then raise exception 'papel não autorizado'; end if;
  if length(trim(p_titulo)) not between 1 and 180 then raise exception 'título inválido'; end if;
  if length(trim(p_texto)) not between 1 and 4000 then raise exception 'texto inválido'; end if;
  if p_anexo is not null and (coalesce(length(p_anexo->>'data'),0) > 7000000 or coalesce(length(p_anexo->>'nome'),0) not between 1 and 180) then raise exception 'anexo inválido'; end if;
  select telefone into v_telefone from cidadaos where id=p_cidadao_id and excluido_em is null;
  if v_telefone is null then raise exception 'cidadão não encontrado'; end if;
  if not exists (select 1 from consentimentos where cidadao_id=p_cidadao_id and tipo='retorno_whatsapp' and ativo and revogado_em is null and excluido_em is null) then raise exception 'consentimento de retorno não encontrado'; end if;
  insert into whatsapp_mensagens(cidadao_id,tipo,telefone_destino,titulo,texto,anexo,idempotencia,criado_por)
  values(p_cidadao_id,'sistema',v_telefone,trim(p_titulo),trim(p_texto),p_anexo,p_idempotencia,auth.uid()) returning id into v_id;
  return v_id;
exception when unique_violation then select id into v_id from whatsapp_mensagens where idempotencia=p_idempotencia; return v_id;
end; $$;
revoke all on function public.enfileirar_whatsapp_manual(uuid,text,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.enfileirar_whatsapp_manual(uuid,text,text,jsonb,text) to authenticated;
