-- Fase 4: WhatsApp transacional, fila, consentimento e workflows.
-- A sessão Baileys fica fora do Worker; o Worker somente registra e autoriza jobs.

do $$ begin
  create type public.status_whatsapp_mensagem as enum ('fila','processando','enviada','entregue','falha','cancelada');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.tipo_whatsapp_mensagem as enum ('retorno_demanda','lembrete_prazo','confirmacao_atendimento','optout','sistema');
exception when duplicate_object then null; end $$;

create table if not exists public.whatsapp_sessoes (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  telefone text,
  status text not null default 'desconectada' check (status in ('desconectada','aguardando_qr','conectada','pausada','erro')),
  ultima_conexao_em timestamptz,
  ultima_atividade_em timestamptz,
  motivo_status text,
  criado_em timestamptz not null default timezone('utc', now()),
  atualizado_em timestamptz not null default timezone('utc', now()),
  criado_por uuid references public.usuarios(id),
  excluido_em timestamptz
);
create unique index if not exists whatsapp_sessoes_nome_idx on public.whatsapp_sessoes(nome) where excluido_em is null;

create table if not exists public.whatsapp_mensagens (
  id uuid primary key default gen_random_uuid(),
  cidadao_id uuid references public.cidadaos(id) on delete restrict,
  demanda_id uuid references public.demandas(id) on delete restrict,
  sessao_id uuid references public.whatsapp_sessoes(id) on delete restrict,
  tipo public.tipo_whatsapp_mensagem not null,
  telefone_destino text not null check (telefone_destino ~ '^\\+55[0-9]{10,11}$'),
  texto text not null check (length(texto) between 1 and 4000),
  status public.status_whatsapp_mensagem not null default 'fila',
  idempotencia text not null unique,
  tentativa integer not null default 0 check (tentativa between 0 and 8),
  erro_resumido text,
  provider_id text,
  agendada_para timestamptz not null default timezone('utc', now()),
  enviada_em timestamptz,
  entregue_em timestamptz,
  criado_em timestamptz not null default timezone('utc', now()),
  atualizado_em timestamptz not null default timezone('utc', now()),
  criado_por uuid references public.usuarios(id),
  excluido_em timestamptz
);
create index if not exists whatsapp_mensagens_fila_idx on public.whatsapp_mensagens(status, agendada_para) where excluido_em is null;
create index if not exists whatsapp_mensagens_cidadao_idx on public.whatsapp_mensagens(cidadao_id, criado_em desc);

create table if not exists public.whatsapp_eventos (
  id uuid primary key default gen_random_uuid(),
  telefone text not null,
  evento text not null check (evento in ('entrada','saida','entregue','falha','optout')),
  mensagem_id uuid references public.whatsapp_mensagens(id),
  payload_minimo jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default timezone('utc', now())
);

create table if not exists public.workflow_execucoes (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('lembrete_3_dias','aviso_vencimento','fila_whatsapp','optout','retencao')),
  chave text not null,
  status text not null default 'agendada' check (status in ('agendada','processando','concluida','falha','cancelada')),
  tentativas integer not null default 0,
  proxima_execucao_em timestamptz not null default timezone('utc', now()),
  iniciado_em timestamptz,
  concluido_em timestamptz,
  erro_resumido text,
  criado_em timestamptz not null default timezone('utc', now()),
  atualizado_em timestamptz not null default timezone('utc', now()),
  unique(tipo, chave)
);

create or replace function public.enfileirar_whatsapp_retorno(p_demanda_id uuid, p_texto text, p_idempotencia text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_cidadao uuid; v_telefone text;
begin
  if not public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','recepcao','vereador') then raise exception 'papel não autorizado'; end if;
  if length(trim(p_texto)) not between 1 and 4000 then raise exception 'texto inválido'; end if;
  select d.cidadao_id, c.telefone into v_cidadao, v_telefone from demandas d join cidadaos c on c.id=d.cidadao_id where d.id=p_demanda_id and d.excluido_em is null and c.excluido_em is null;
  if v_cidadao is null then raise exception 'demanda não encontrada'; end if;
  if not exists (select 1 from consentimentos where cidadao_id=v_cidadao and tipo='retorno_whatsapp' and ativo and revogado_em is null and excluido_em is null) then raise exception 'consentimento de retorno não encontrado'; end if;
  insert into whatsapp_mensagens(cidadao_id,demanda_id,tipo,telefone_destino,texto,idempotencia,criado_por) values(v_cidadao,p_demanda_id,'retorno_demanda',v_telefone,p_texto,p_idempotencia,auth.uid()) returning id into v_id;
  return v_id;
exception when unique_violation then select id into v_id from whatsapp_mensagens where idempotencia=p_idempotencia; return v_id;
end; $$;

create or replace function public.registrar_optout_whatsapp(p_telefone text) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if p_telefone !~ '^\\+55[0-9]{10,11}$' then raise exception 'telefone inválido'; end if;
  update consentimentos set ativo=false, revogado_em=timezone('utc',now()), atualizado_em=timezone('utc',now()) where cidadao_id in (select id from cidadaos where telefone=p_telefone and excluido_em is null) and tipo in ('retorno_whatsapp','informativo_whatsapp') and ativo and revogado_em is null;
  update whatsapp_mensagens set status='cancelada', erro_resumido='cancelada por opt-out', atualizado_em=timezone('utc',now()) where telefone_destino=p_telefone and status in ('fila','processando') and excluido_em is null;
  insert into whatsapp_eventos(telefone,evento,payload_minimo) values(p_telefone,'optout',jsonb_build_object('origem','SAIR'));
  return true;
end; $$;

create or replace function public.reivindicar_fila_whatsapp(p_limite integer default 20) returns setof public.whatsapp_mensagens language plpgsql security definer set search_path = public as $$
begin
  update whatsapp_mensagens set status='fila', agendada_para=timezone('utc',now()), atualizado_em=timezone('utc',now()) where status='processando' and atualizado_em < timezone('utc',now()) - interval '15 minutes' and tentativa < 8;
  return query update whatsapp_mensagens set status='processando', tentativa=tentativa+1, atualizado_em=timezone('utc',now()) where id in (select m.id from whatsapp_mensagens m where m.status='fila' and m.agendada_para <= timezone('utc',now()) and m.excluido_em is null and (m.tipo <> 'retorno_demanda' or exists (select 1 from consentimentos c where c.cidadao_id=m.cidadao_id and c.tipo='retorno_whatsapp' and c.ativo and c.revogado_em is null and c.excluido_em is null)) order by m.agendada_para limit greatest(1,least(p_limite,100)) for update skip locked) returning *;
end; $$;

create or replace function public.registrar_status_whatsapp(p_mensagem_id uuid, p_status public.status_whatsapp_mensagem, p_provider_id text default null, p_erro text default null) returns boolean language plpgsql security definer set search_path = public as $$
declare v_atual public.status_whatsapp_mensagem;
begin
  select status into v_atual from whatsapp_mensagens where id=p_mensagem_id and excluido_em is null for update;
  if v_atual is null then return false; end if;
  if v_atual in ('enviada','entregue','cancelada') and p_status <> v_atual then raise exception 'transição de WhatsApp inválida'; end if;
  if v_atual='processando' and p_status not in ('enviada','falha','cancelada') then raise exception 'transição de WhatsApp inválida'; end if;
  if v_atual='fila' and p_status not in ('processando','cancelada','falha') then raise exception 'transição de WhatsApp inválida'; end if;
  update whatsapp_mensagens set status=case when p_status='falha' and tentativa < 8 then 'fila'::status_whatsapp_mensagem else p_status end, agendada_para=case when p_status='falha' and tentativa < 8 then timezone('utc',now()) + make_interval(mins => least(60, greatest(1, tentativa * 2))) else agendada_para end, provider_id=coalesce(left(p_provider_id,200),provider_id), erro_resumido=left(p_erro,300), enviada_em=case when p_status='enviada' then coalesce(enviada_em,timezone('utc',now())) else enviada_em end, entregue_em=case when p_status='entregue' then coalesce(entregue_em,timezone('utc',now())) else entregue_em end, atualizado_em=timezone('utc',now()) where id=p_mensagem_id;
  return found;
end; $$;

alter table public.whatsapp_sessoes enable row level security;
alter table public.whatsapp_mensagens enable row level security;
alter table public.whatsapp_eventos enable row level security;
alter table public.workflow_execucoes enable row level security;
create policy whatsapp_sessoes_leitura on public.whatsapp_sessoes for select to authenticated using (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador'));
create policy whatsapp_mensagens_leitura on public.whatsapp_mensagens for select to authenticated using (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','recepcao','vereador') and excluido_em is null);
create policy workflow_leitura on public.workflow_execucoes for select to authenticated using (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo'));
revoke all on public.whatsapp_eventos from public, anon, authenticated;
revoke all on function public.registrar_optout_whatsapp(text) from public, anon, authenticated;
revoke all on function public.reivindicar_fila_whatsapp(integer) from public, anon, authenticated;
revoke all on function public.registrar_status_whatsapp(uuid, public.status_whatsapp_mensagem, text, text) from public, anon, authenticated;
grant execute on function public.enfileirar_whatsapp_retorno(uuid,text,text) to authenticated;
grant execute on function public.registrar_optout_whatsapp(text) to service_role;
grant execute on function public.reivindicar_fila_whatsapp(integer) to service_role;
grant execute on function public.registrar_status_whatsapp(uuid,public.status_whatsapp_mensagem,text,text) to service_role;

create trigger whatsapp_sessoes_atualizado before update on public.whatsapp_sessoes for each row execute function public.atualizado_em();
create trigger whatsapp_mensagens_atualizado before update on public.whatsapp_mensagens for each row execute function public.atualizado_em();
create trigger workflow_execucoes_atualizado before update on public.workflow_execucoes for each row execute function public.atualizado_em();
