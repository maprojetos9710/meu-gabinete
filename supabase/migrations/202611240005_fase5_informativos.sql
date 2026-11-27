-- Fase 5: informativos institucionais com aprovação, checklist e bloqueio de defeso.

do $$ begin
  create type public.status_informativo as enum ('rascunho','em_revisao','aprovado','agendado','enviado','cancelado','bloqueado_defeso');
exception when duplicate_object then null; end $$;

create table if not exists public.periodos_defeso (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  inicio date not null,
  fim date not null,
  motivo text not null,
  ativo boolean not null default true,
  criado_em timestamptz not null default timezone('utc',now()),
  criado_por uuid references public.usuarios(id),
  check (fim >= inicio)
);

create table if not exists public.informativos (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (length(titulo) between 3 and 180),
  texto text not null check (length(texto) between 20 and 4000),
  status public.status_informativo not null default 'rascunho',
  agendado_para timestamptz,
  aprovado_por uuid references public.usuarios(id),
  aprovado_em timestamptz,
  checklist jsonb not null default '{}'::jsonb,
  motivo_bloqueio text,
  criado_por uuid not null references public.usuarios(id),
  criado_em timestamptz not null default timezone('utc',now()),
  atualizado_em timestamptz not null default timezone('utc',now()),
  excluido_em timestamptz
);
create table if not exists public.informativo_envios (
  id uuid primary key default gen_random_uuid(),
  informativo_id uuid not null references public.informativos(id) on delete restrict,
  mensagem_id uuid references public.whatsapp_mensagens(id),
  total_elegiveis integer not null default 0,
  total_enfileirados integer not null default 0,
  criado_em timestamptz not null default timezone('utc',now()),
  criado_por uuid references public.usuarios(id)
);

create or replace function public.salvar_informativo(p_titulo text,p_texto text,p_checklist jsonb default '{}'::jsonb) returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
  if not public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador') then raise exception 'papel não autorizado'; end if;
  if length(trim(p_titulo)) not between 3 and 180 or length(trim(p_texto)) not between 20 and 4000 then raise exception 'informativo inválido'; end if;
  insert into informativos(titulo,texto,checklist,criado_por) values(trim(p_titulo),trim(p_texto),coalesce(p_checklist,'{}'::jsonb),auth.uid()) returning id into v_id;
  return v_id;
end; $$;

create or replace function public.aprovar_informativo(p_id uuid, p_checklist jsonb) returns public.status_informativo language plpgsql security definer set search_path=public as $$
declare v_inicio date := timezone('America/Sao_Paulo',now())::date; v_fim date; v_status public.status_informativo;
begin
  if not public.tem_papel('administrador','chefe_gabinete','vereador') then raise exception 'papel não autorizado'; end if;
  if coalesce((p_checklist->>'texto_institucional')::boolean,false) is not true or coalesce((p_checklist->>'sem_pedido_voto')::boolean,false) is not true or coalesce((p_checklist->>'sem_dados_pessoais')::boolean,false) is not true or coalesce((p_checklist->>'revisao_juridica')::boolean,false) is not true then raise exception 'checklist incompleto'; end if;
  select status into v_status from informativos where id=p_id and excluido_em is null for update;
  if v_status is null then raise exception 'informativo não encontrado'; end if;
  if v_status not in ('rascunho','em_revisao') then raise exception 'transição de informativo inválida'; end if;
  select max(fim) into v_fim from periodos_defeso where ativo and v_inicio between inicio and fim;
  if v_fim is not null then update informativos set status='bloqueado_defeso',checklist=p_checklist,motivo_bloqueio='Período de defeso vigente',atualizado_em=timezone('utc',now()) where id=p_id; return 'bloqueado_defeso'; end if;
  update informativos set status='aprovado',checklist=p_checklist,aprovado_por=auth.uid(),aprovado_em=timezone('utc',now()),atualizado_em=timezone('utc',now()) where id=p_id;
  return 'aprovado';
end; $$;

create or replace function public.agendar_informativo(p_id uuid,p_agendado_para timestamptz) returns boolean language plpgsql security definer set search_path=public as $$
begin
  if not public.tem_papel('administrador','chefe_gabinete','assessor_legislativo') then raise exception 'papel não autorizado'; end if;
  if p_agendado_para <= timezone('utc',now()) then raise exception 'agendamento deve ser futuro'; end if;
  if exists (select 1 from periodos_defeso where ativo and timezone('America/Sao_Paulo',p_agendado_para)::date between inicio and fim) then update informativos set status='bloqueado_defeso',motivo_bloqueio='Período de defeso vigente',atualizado_em=timezone('utc',now()) where id=p_id and status='aprovado' and excluido_em is null; return false; end if;
  update informativos set status='agendado',agendado_para=p_agendado_para,atualizado_em=timezone('utc',now()) where id=p_id and status='aprovado' and excluido_em is null;
  return found;
end; $$;

alter table public.periodos_defeso enable row level security;
alter table public.informativos enable row level security;
alter table public.informativo_envios enable row level security;
create policy defeso_leitura on public.periodos_defeso for select to authenticated using (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador'));
create policy informativos_leitura on public.informativos for select to authenticated using (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador') and excluido_em is null);
create policy informativos_insercao on public.informativos for insert to authenticated with check (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador') and criado_por=auth.uid());
create policy envios_leitura on public.informativo_envios for select to authenticated using (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador'));
revoke all on public.informativo_envios from public,anon,authenticated;
grant select on public.informativo_envios to authenticated;
create trigger informativos_atualizado before update on public.informativos for each row execute function public.atualizado_em();
revoke all on function public.salvar_informativo(text,text,jsonb) from public,anon,authenticated;
revoke all on function public.aprovar_informativo(uuid,jsonb) from public,anon,authenticated;
revoke all on function public.agendar_informativo(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.salvar_informativo(text,text,jsonb) to authenticated;
grant execute on function public.aprovar_informativo(uuid,jsonb) to authenticated;
grant execute on function public.agendar_informativo(uuid,timestamptz) to authenticated;
