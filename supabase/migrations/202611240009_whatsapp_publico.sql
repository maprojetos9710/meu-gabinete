-- Fase 4 complementar: disparo manual por público.
-- Não executar automaticamente nesta etapa.
create or replace function public.enfileirar_whatsapp_publico(
  p_publico text,
  p_bairro text,
  p_cidadao_id uuid,
  p_titulo text,
  p_texto text,
  p_anexo jsonb,
  p_idempotencia text
) returns integer language plpgsql security definer set search_path = public as $$
declare v_total integer;
begin
  if not public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','recepcao','vereador') then raise exception 'papel não autorizado'; end if;
  if p_publico not in ('todos','bairro','cidadao') then raise exception 'público inválido'; end if;
  if p_publico='bairro' and nullif(trim(p_bairro),'') is null then raise exception 'bairro obrigatório'; end if;
  if p_publico='cidadao' and p_cidadao_id is null then raise exception 'cidadão obrigatório'; end if;
  if length(trim(p_titulo)) not between 1 and 180 then raise exception 'título inválido'; end if;
  if length(trim(p_texto)) not between 1 and 4000 then raise exception 'texto inválido'; end if;
  if p_anexo is not null and (coalesce(length(p_anexo->>'data'),0) > 7000000 or coalesce(length(p_anexo->>'nome'),0) not between 1 and 180) then raise exception 'anexo inválido'; end if;
  insert into whatsapp_mensagens(cidadao_id,tipo,telefone_destino,titulo,texto,anexo,idempotencia,criado_por)
  select c.id, 'sistema', c.telefone, trim(p_titulo), trim(p_texto), p_anexo,
         left(p_idempotencia || '-' || c.id::text, 180), auth.uid()
  from cidadaos c
  join consentimentos co on co.cidadao_id=c.id and co.tipo='retorno_whatsapp' and co.ativo and co.revogado_em is null and co.excluido_em is null
  where c.excluido_em is null and (p_publico='todos' or (p_publico='bairro' and c.bairro_id in (select b.id from bairros b where b.nome=trim(p_bairro))) or (p_publico='cidadao' and c.id=p_cidadao_id))
  on conflict (idempotencia) do nothing;
  get diagnostics v_total = row_count;
  return v_total;
end; $$;
revoke all on function public.enfileirar_whatsapp_publico(text,text,uuid,text,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.enfileirar_whatsapp_publico(text,text,uuid,text,text,jsonb,text) to authenticated;
