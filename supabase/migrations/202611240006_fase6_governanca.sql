-- Fase 6: governança, auditoria, backup, direitos do titular e retenção.

do $$ begin
  create type public.tipo_solicitacao_titular as enum ('acesso','correcao','revogacao','exclusao','portabilidade');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.status_solicitacao_titular as enum ('recebida','em_analise','atendida','negada','cancelada');
exception when duplicate_object then null; end $$;

create table if not exists public.auditoria_eventos (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid references public.usuarios(id),
  acao text not null,
  entidade text not null,
  entidade_id uuid,
  resultado text not null default 'sucesso' check (resultado in ('sucesso','falha','negado')),
  detalhes_minimos jsonb not null default '{}'::jsonb,
  ip_hash text,
  criado_em timestamptz not null default timezone('utc',now())
);
create index if not exists auditoria_eventos_criado_idx on public.auditoria_eventos(criado_em desc);

create table if not exists public.solicitacoes_titular (
  id uuid primary key default gen_random_uuid(),
  cidadao_id uuid references public.cidadaos(id) on delete restrict,
  tipo public.tipo_solicitacao_titular not null,
  descricao text not null check (length(descricao) between 3 and 2000),
  status public.status_solicitacao_titular not null default 'recebida',
  prazo_resposta date not null default (timezone('America/Sao_Paulo',now())::date + 15),
  atendida_em timestamptz,
  observacao_interna text,
  criado_por uuid references public.usuarios(id),
  criado_em timestamptz not null default timezone('utc',now()),
  atualizado_em timestamptz not null default timezone('utc',now()),
  excluido_em timestamptz
);

create table if not exists public.backup_execucoes (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('completo','incremental','documentos','auditoria')),
  status text not null default 'agendado' check (status in ('agendado','executando','concluido','falha')),
  destino_ref text,
  checksum text,
  iniciado_em timestamptz,
  concluido_em timestamptz,
  erro_resumido text,
  criado_em timestamptz not null default timezone('utc',now())
);

create table if not exists public.politicas_retencao (
  entidade text primary key,
  dias integer not null check (dias between 30 and 3650),
  justificativa text not null,
  ativo boolean not null default true,
  atualizado_em timestamptz not null default timezone('utc',now()),
  atualizado_por uuid references public.usuarios(id)
);
insert into public.politicas_retencao(entidade,dias,justificativa) values
 ('whatsapp_mensagens',365,'Retenção operacional e prova de consentimento'),
 ('auditoria_eventos',1825,'Prestação de contas e segurança'),
 ('solicitacoes_titular',1825,'Comprovação de atendimento LGPD')
on conflict (entidade) do nothing;

create or replace function public.registrar_solicitacao_titular(p_cidadao_id uuid,p_tipo public.tipo_solicitacao_titular,p_descricao text) returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
  if not public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','recepcao') then raise exception 'papel não autorizado'; end if;
  if length(trim(p_descricao)) not between 3 and 2000 then raise exception 'descrição inválida'; end if;
  insert into solicitacoes_titular(cidadao_id,tipo,descricao,criado_por) values(p_cidadao_id,p_tipo,trim(p_descricao),auth.uid()) returning id into v_id;
  insert into auditoria_eventos(usuario_id,acao,entidade,entidade_id,detalhes_minimos) values(auth.uid(),'registrar','solicitacao_titular',v_id,jsonb_build_object('tipo',p_tipo));
  return v_id;
end; $$;

create or replace function public.atualizar_solicitacao_titular(p_id uuid,p_status public.status_solicitacao_titular,p_observacao text) returns boolean language plpgsql security definer set search_path=public as $$
declare v_atual public.status_solicitacao_titular;
begin
  if not public.tem_papel('administrador','chefe_gabinete') then raise exception 'papel não autorizado'; end if;
  select status into v_atual from solicitacoes_titular where id=p_id and excluido_em is null for update;
  if v_atual is null then raise exception 'solicitação não encontrada'; end if;
  if v_atual in ('atendida','negada','cancelada') and p_status <> v_atual then raise exception 'transição de solicitação inválida'; end if;
  update solicitacoes_titular set status=p_status, observacao_interna=left(p_observacao,2000), atendida_em=case when p_status in ('atendida','negada') then timezone('utc',now()) else atendida_em end, atualizado_em=timezone('utc',now()) where id=p_id;
  insert into auditoria_eventos(usuario_id,acao,entidade,entidade_id,detalhes_minimos) values(auth.uid(),'atualizar','solicitacao_titular',p_id,jsonb_build_object('status',p_status));
  return true;
end; $$;

create or replace function public.registrar_auditoria_minima(p_acao text,p_entidade text,p_entidade_id uuid,p_detalhes jsonb default '{}'::jsonb) returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
  if auth.uid() is null or not public.tem_papel('administrador','chefe_gabinete') then raise exception 'papel não autorizado'; end if;
  if p_acao is null or p_entidade is null or length(trim(p_acao)) = 0 or length(trim(p_entidade)) = 0 then raise exception 'evento de auditoria inválido'; end if;
  insert into auditoria_eventos(usuario_id,acao,entidade,entidade_id,detalhes_minimos) values(auth.uid(),left(p_acao,80),left(p_entidade,80),p_entidade_id,coalesce(p_detalhes,'{}'::jsonb)) returning id into v_id;
  return v_id;
end; $$;

create or replace function public.registrar_consentimentos_cidadao(p_cidadao_id uuid,p_retorno boolean,p_informativo boolean) returns boolean language plpgsql security definer set search_path=public as $$
declare v_versao text;
begin
  if not public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','recepcao') then raise exception 'papel não autorizado'; end if;
  select coalesce(valor #>> '{}','v1') into v_versao from configuracoes where chave='versao_aviso_privacidade' and excluido_em is null;
  update consentimentos set ativo=false, revogado_em=timezone('utc',now()), atualizado_em=timezone('utc',now()) where cidadao_id=p_cidadao_id and tipo in ('retorno_whatsapp','informativo_whatsapp') and ativo and revogado_em is null and excluido_em is null;
  insert into consentimentos(cidadao_id,tipo,ativo,usuario_id,forma,versao_aviso,criado_por) values
    (p_cidadao_id,'retorno_whatsapp',p_retorno,auth.uid(),'presencial_verbal',coalesce(v_versao,'v1'),auth.uid()),
    (p_cidadao_id,'informativo_whatsapp',p_informativo,auth.uid(),'presencial_verbal',coalesce(v_versao,'v1'),auth.uid());
  return true;
end; $$;

alter table public.auditoria_eventos enable row level security;
alter table public.solicitacoes_titular enable row level security;
alter table public.backup_execucoes enable row level security;
alter table public.politicas_retencao enable row level security;
create policy auditoria_eventos_leitura on public.auditoria_eventos for select to authenticated using (public.tem_papel('administrador','chefe_gabinete'));
create policy solicitacoes_leitura on public.solicitacoes_titular for select to authenticated using (public.tem_papel('administrador','chefe_gabinete','recepcao') and excluido_em is null);
create policy backup_leitura on public.backup_execucoes for select to authenticated using (public.tem_papel('administrador','chefe_gabinete'));
create policy retencao_leitura on public.politicas_retencao for select to authenticated using (public.tem_papel('administrador','chefe_gabinete'));
revoke all on public.auditoria_eventos from public,anon,authenticated;
revoke all on public.backup_execucoes from public,anon,authenticated;
revoke all on function public.registrar_auditoria_minima(text,text,uuid,jsonb) from public,anon,authenticated;
grant select on public.auditoria_eventos to authenticated;
grant select on public.backup_execucoes to authenticated;
grant execute on function public.registrar_consentimentos_cidadao(uuid,boolean,boolean) to authenticated;
create trigger solicitacoes_atualizado before update on public.solicitacoes_titular for each row execute function public.atualizado_em();
revoke all on function public.registrar_solicitacao_titular(uuid,public.tipo_solicitacao_titular,text) from public,anon,authenticated;
revoke all on function public.atualizar_solicitacao_titular(uuid,public.status_solicitacao_titular,text) from public,anon,authenticated;
grant execute on function public.registrar_solicitacao_titular(uuid,public.tipo_solicitacao_titular,text) to authenticated;
grant execute on function public.atualizar_solicitacao_titular(uuid,public.status_solicitacao_titular,text) to authenticated;
