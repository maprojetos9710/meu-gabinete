create table if not exists public.ia_geracoes (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.usuarios(id) on delete restrict,
  demanda_id uuid references public.demandas(id) on delete restrict,
  documento_id uuid references public.documentos(id) on delete restrict,
  tipo text not null check (tipo in ('resposta_cidadao', 'oficio_encaminhamento', 'resumo_interno')),
  entrada_sanitizada jsonb not null default '{}'::jsonb,
  conteudo_gerado text,
  modelo text not null,
  status text not null default 'rascunho' check (status in ('rascunho', 'confirmada', 'descartada', 'erro')),
  erro text,
  confirmado_por uuid references public.usuarios(id),
  confirmado_em timestamptz,
  criado_em timestamptz not null default timezone('utc', now()),
  atualizado_em timestamptz not null default timezone('utc', now()),
  excluido_em timestamptz
);

create index if not exists ia_geracoes_usuario_idx on public.ia_geracoes(usuario_id, criado_em desc) where excluido_em is null;
create index if not exists ia_geracoes_demanda_idx on public.ia_geracoes(demanda_id, criado_em desc) where excluido_em is null;

create or replace function public.proteger_ia_geracao() returns trigger language plpgsql set search_path = public as $$
begin
  if new.id <> old.id or new.usuario_id <> old.usuario_id or new.demanda_id is distinct from old.demanda_id or new.documento_id is distinct from old.documento_id or new.tipo <> old.tipo or new.entrada_sanitizada is distinct from old.entrada_sanitizada or new.modelo <> old.modelo or new.criado_em <> old.criado_em or new.excluido_em is distinct from old.excluido_em then
    raise exception 'campos imutáveis da geração';
  end if;
  if old.conteudo_gerado is not null and new.conteudo_gerado is distinct from old.conteudo_gerado then
    raise exception 'conteúdo gerado imutável';
  end if;
  if old.status <> 'rascunho' then
    raise exception 'geração já encerrada';
  end if;
  if new.status = 'rascunho' then
    if old.conteudo_gerado is not null or new.confirmado_por is not null or new.confirmado_em is not null or new.erro is not null then
      raise exception 'atualização de rascunho inválida';
    end if;
  elsif new.status = 'confirmada' then
    if new.conteudo_gerado is null or new.confirmado_por is null or new.confirmado_em is null or new.erro is not null then
      raise exception 'confirmação inválida';
    end if;
  elsif new.status = 'descartada' then
    if new.conteudo_gerado is distinct from old.conteudo_gerado or new.confirmado_por is not null or new.confirmado_em is not null or new.erro is not null then
      raise exception 'descarte inválido';
    end if;
  elsif new.status = 'erro' then
    if new.erro is null or new.confirmado_por is not null or new.confirmado_em is not null then
      raise exception 'erro inválido';
    end if;
  else
    raise exception 'transição de geração inválida';
  end if;
  return new;
end;
$$;

create trigger ia_geracoes_protecao before update on public.ia_geracoes for each row execute function public.proteger_ia_geracao();
create trigger ia_geracoes_atualizado before update on public.ia_geracoes for each row execute function public.atualizado_em();

drop function if exists public.criar_ia_geracao(uuid, text, jsonb, text);
drop function if exists public.concluir_ia_geracao(uuid, text);
drop function if exists public.falhar_ia_geracao(uuid, text);
drop function if exists public.confirmar_ia_geracao(uuid);
drop function if exists public.descartar_ia_geracao(uuid);

create or replace function public.criar_ia_geracao(p_usuario_id uuid, p_demanda_id uuid, p_tipo text, p_entrada_sanitizada jsonb, p_modelo text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not exists (select 1 from public.usuarios where id = p_usuario_id and ativo and excluido_em is null and papel in ('administrador','chefe_gabinete','assessor_legislativo','vereador')) then raise exception 'papel não autorizado'; end if;
  if jsonb_typeof(coalesce(p_entrada_sanitizada, '{}'::jsonb)) <> 'object' or exists (select 1 from jsonb_object_keys(p_entrada_sanitizada) as chave where chave not in ('tipo','tema','descricao','bairro','status','instrucao')) then raise exception 'entrada sanitizada inválida'; end if;
  if length(coalesce(p_entrada_sanitizada->>'tema','')) > 120 or length(coalesce(p_entrada_sanitizada->>'descricao','')) > 1800 or length(coalesce(p_entrada_sanitizada->>'bairro','')) > 100 or length(coalesce(p_entrada_sanitizada->>'status','')) > 80 or length(coalesce(p_entrada_sanitizada->>'instrucao','')) > 600 then raise exception 'entrada sanitizada excede limite'; end if;
  if coalesce(p_entrada_sanitizada::text, '') ~* '(@|https?://|cpf|rg|passaporte|telefone|e-mail|[0-9]{3}[. -]?[0-9]{3}[. -]?[0-9]{3}|[0-9]{8,}|diagnóstico|doença|religião|igreja|opinião política|orientação sexual|identidade de gênero|filiação sindical|filiação partidária|dado genético|dado biométrico)' then raise exception 'entrada contém dado não sanitizado'; end if;
  insert into public.ia_geracoes(usuario_id, demanda_id, tipo, entrada_sanitizada, modelo, status)
  values (p_usuario_id, p_demanda_id, p_tipo, p_entrada_sanitizada, left(p_modelo, 120), 'rascunho') returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.concluir_ia_geracao(p_usuario_id uuid, p_geracao_id uuid, p_conteudo text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.usuarios where id = p_usuario_id and ativo and excluido_em is null and papel in ('administrador','chefe_gabinete','assessor_legislativo','vereador')) then raise exception 'papel não autorizado'; end if;
  if p_conteudo is null or length(p_conteudo) > 12000 or p_conteudo ~* '(@|https?://|cpf|rg|passaporte|telefone|e-mail|[0-9]{3}[. -]?[0-9]{3}[. -]?[0-9]{3}|[0-9]{8,}|diagnóstico|doença|religião|igreja|opinião política|orientação sexual|identidade de gênero|filiação sindical|filiação partidária|dado genético|dado biométrico)' then raise exception 'conteúdo gerado contém dado não permitido'; end if;
  update public.ia_geracoes set conteudo_gerado = left(p_conteudo, 12000) where id = p_geracao_id and usuario_id = p_usuario_id and status = 'rascunho' and conteudo_gerado is null;
  if not found then raise exception 'geração não encontrada'; end if;
end;
$$;

create or replace function public.falhar_ia_geracao(p_usuario_id uuid, p_geracao_id uuid, p_erro text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.usuarios where id = p_usuario_id and ativo and excluido_em is null and papel in ('administrador','chefe_gabinete','assessor_legislativo','vereador')) then raise exception 'papel não autorizado'; end if;
  update public.ia_geracoes set status = 'erro', erro = left(p_erro, 200) where id = p_geracao_id and usuario_id = p_usuario_id and status = 'rascunho';
  if not found then raise exception 'geração não encontrada'; end if;
end;
$$;

create or replace function public.confirmar_ia_geracao(p_usuario_id uuid, p_geracao_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.usuarios where id = p_usuario_id and ativo and excluido_em is null and papel in ('administrador','chefe_gabinete','assessor_legislativo','vereador')) then raise exception 'papel não autorizado'; end if;
  update public.ia_geracoes set status = 'confirmada', confirmado_por = p_usuario_id, confirmado_em = timezone('utc', now()) where id = p_geracao_id and usuario_id = p_usuario_id and status = 'rascunho' and conteudo_gerado is not null;
  if not found then raise exception 'geração não encontrada ou sem conteúdo'; end if;
end;
$$;

create or replace function public.descartar_ia_geracao(p_usuario_id uuid, p_geracao_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.usuarios where id = p_usuario_id and ativo and excluido_em is null and papel in ('administrador','chefe_gabinete','assessor_legislativo','vereador')) then raise exception 'papel não autorizado'; end if;
  update public.ia_geracoes set status = 'descartada' where id = p_geracao_id and usuario_id = p_usuario_id and status = 'rascunho';
  if not found then raise exception 'geração não encontrada'; end if;
end;
$$;

alter table public.ia_geracoes enable row level security;

create policy ia_geracoes_leitura on public.ia_geracoes for select to authenticated
  using (usuario_id = auth.uid() and public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador') and excluido_em is null);

revoke all on public.ia_geracoes from anon, public, authenticated;
grant select on public.ia_geracoes to authenticated;
revoke all on function public.criar_ia_geracao(uuid, uuid, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.concluir_ia_geracao(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.falhar_ia_geracao(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.confirmar_ia_geracao(uuid, uuid) from public, anon, authenticated;
revoke all on function public.descartar_ia_geracao(uuid, uuid) from public, anon, authenticated;
grant execute on function public.criar_ia_geracao(uuid, uuid, text, jsonb, text) to service_role;
grant execute on function public.concluir_ia_geracao(uuid, uuid, text) to service_role;
grant execute on function public.falhar_ia_geracao(uuid, uuid, text) to service_role;
grant execute on function public.confirmar_ia_geracao(uuid, uuid) to service_role;
grant execute on function public.descartar_ia_geracao(uuid, uuid) to service_role;
