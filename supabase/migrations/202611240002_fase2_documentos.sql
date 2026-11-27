create table if not exists public.google_conexoes (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null unique references public.usuarios(id) on delete restrict,
  conta_email text not null,
  refresh_token_cifrado text not null,
  escopos text[] not null default '{}',
  conectado_em timestamptz not null default timezone('utc', now()),
  ultimo_uso_em timestamptz,
  revogado_em timestamptz,
  criado_em timestamptz not null default timezone('utc', now()),
  atualizado_em timestamptz not null default timezone('utc', now()),
  excluido_em timestamptz
);

create table if not exists public.google_oauth_states (
  state_hash text primary key,
  usuario_id uuid not null references public.usuarios(id) on delete cascade,
  expira_em timestamptz not null,
  consumido_em timestamptz,
  criado_em timestamptz not null default timezone('utc', now())
);

create table if not exists public.google_pastas (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.usuarios(id) on delete restrict,
  chave text not null check (chave in ('raiz', 'modelos', 'gerados')),
  drive_id text not null,
  nome text not null,
  criado_por uuid references public.usuarios(id),
  criado_em timestamptz not null default timezone('utc', now()),
  atualizado_em timestamptz not null default timezone('utc', now()),
  excluido_em timestamptz,
  unique (usuario_id, chave),
  unique (usuario_id, drive_id)
);

create table if not exists public.documentos_modelos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo_documento text not null check (char_length(tipo_documento) between 2 and 80),
  drive_file_id text not null unique,
  drive_folder_id text,
  placeholders jsonb not null default '[]'::jsonb,
  ativo boolean not null default true,
  criado_por uuid not null references public.usuarios(id),
  criado_em timestamptz not null default timezone('utc', now()),
  atualizado_em timestamptz not null default timezone('utc', now()),
  excluido_em timestamptz
);

create table if not exists public.documentos (
  id uuid primary key default gen_random_uuid(),
  modelo_id uuid not null references public.documentos_modelos(id) on delete restrict,
  demanda_id uuid references public.demandas(id) on delete restrict,
  cidadao_id uuid references public.cidadaos(id) on delete restrict,
  titulo text not null,
  tipo_documento text not null,
  drive_doc_id text unique,
  drive_pdf_id text,
  drive_folder_id text,
  status text not null default 'gerando' check (status in ('gerando', 'gerado', 'erro', 'arquivado')),
  versao_atual integer not null default 1 check (versao_atual > 0),
  criado_por uuid not null references public.usuarios(id),
  criado_em timestamptz not null default timezone('utc', now()),
  atualizado_em timestamptz not null default timezone('utc', now()),
  excluido_em timestamptz
);

create table if not exists public.documento_versoes (
  id uuid primary key default gen_random_uuid(),
  documento_id uuid not null references public.documentos(id) on delete restrict,
  numero integer not null check (numero > 0),
  drive_doc_id text,
  drive_pdf_id text,
  variaveis jsonb not null default '{}'::jsonb,
  observacao text,
  status text not null default 'gerando' check (status in ('gerando', 'gerada', 'erro')),
  erro text,
  criado_por uuid not null references public.usuarios(id),
  criado_em timestamptz not null default timezone('utc', now()),
  atualizado_em timestamptz not null default timezone('utc', now()),
  excluido_em timestamptz,
  unique (documento_id, numero)
);

create index if not exists documentos_modelos_ativo_idx on public.documentos_modelos(ativo) where excluido_em is null;
create index if not exists documentos_demanda_idx on public.documentos(demanda_id) where excluido_em is null;
create index if not exists documentos_cidadao_idx on public.documentos(cidadao_id) where excluido_em is null;
create index if not exists documentos_versoes_documento_idx on public.documento_versoes(documento_id, numero desc) where excluido_em is null;

create trigger google_conexoes_atualizado before update on public.google_conexoes for each row execute function public.atualizado_em();
create trigger google_pastas_atualizado before update on public.google_pastas for each row execute function public.atualizado_em();
create trigger documentos_modelos_atualizado before update on public.documentos_modelos for each row execute function public.atualizado_em();
create trigger documentos_atualizado before update on public.documentos for each row execute function public.atualizado_em();
create trigger documento_versoes_atualizado before update on public.documento_versoes for each row execute function public.atualizado_em();

create or replace function public.iniciar_versao_documento(p_documento_id uuid) returns integer language plpgsql security invoker set search_path = public as $$ declare v_numero integer; begin update documentos set versao_atual = versao_atual + 1, status = 'gerando', atualizado_em = timezone('utc', now()) where id = p_documento_id and excluido_em is null returning versao_atual into v_numero; if v_numero is null then raise exception 'documento não encontrado'; end if; return v_numero; end; $$;

create or replace function public.consumir_google_oauth_state(p_state_hash text) returns uuid language plpgsql security definer set search_path = public as $$ declare v_usuario_id uuid; begin select usuario_id into v_usuario_id from google_oauth_states where state_hash = p_state_hash and consumido_em is null and expira_em > timezone('utc', now()) for update; if v_usuario_id is null then return null; end if; update google_oauth_states set consumido_em = timezone('utc', now()) where state_hash = p_state_hash; return v_usuario_id; end; $$;

alter table public.google_conexoes enable row level security;
alter table public.google_oauth_states enable row level security;
alter table public.google_pastas enable row level security;
alter table public.documentos_modelos enable row level security;
alter table public.documentos enable row level security;
alter table public.documento_versoes enable row level security;

create policy google_pastas_leitura on public.google_pastas for select to authenticated using (usuario_id = auth.uid() and public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador') and excluido_em is null);
create policy modelos_leitura on public.documentos_modelos for select to authenticated using (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador') and excluido_em is null);
create policy modelos_gestao on public.documentos_modelos for all to authenticated using (public.tem_papel('administrador','chefe_gabinete')) with check (public.tem_papel('administrador','chefe_gabinete'));
create policy documentos_leitura on public.documentos for select to authenticated using (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador') and excluido_em is null);
create policy documentos_insercao on public.documentos for insert to authenticated with check (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador'));
create policy documentos_alteracao on public.documentos for update to authenticated using (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador')) with check (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador'));
create policy versoes_leitura on public.documento_versoes for select to authenticated using (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador') and excluido_em is null);
create policy versoes_insercao on public.documento_versoes for insert to authenticated with check (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador'));
create policy versoes_alteracao on public.documento_versoes for update to authenticated using (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador')) with check (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador'));

revoke all on public.google_conexoes from authenticated, anon, public;
revoke all on public.google_oauth_states from authenticated, anon, public;
revoke all on public.google_pastas from authenticated;
revoke all on public.documentos_modelos from authenticated;
revoke all on public.documentos from authenticated;
revoke all on public.documento_versoes from authenticated;
grant select on public.google_pastas to authenticated;
grant select, insert, update on public.documentos_modelos to authenticated;
grant select, insert, update on public.documentos to authenticated;
grant select, insert, update on public.documento_versoes to authenticated;
revoke all on function public.consumir_google_oauth_state(text) from public, anon, authenticated;
grant execute on function public.consumir_google_oauth_state(text) to service_role;
