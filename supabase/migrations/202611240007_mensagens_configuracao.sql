-- Fase 4 complementar: modelos de mensagens e momentos de envio.
-- Esta migration configura regras; o executor externo respeita enabled e delay_minutos.
do $$ begin
  create type public.evento_mensagem_whatsapp as enum ('cadastro','visita','demanda_criada','demanda_status','prazo_3_dias','vencimento');
exception when duplicate_object then null; end $$;

create table if not exists public.whatsapp_modelos_mensagem (
  id uuid primary key default gen_random_uuid(),
  evento public.evento_mensagem_whatsapp not null unique,
  nome text not null,
  ativo boolean not null default false,
  atraso_minutos integer not null default 0 check (atraso_minutos between 0 and 10080),
  texto text not null check (length(texto) between 1 and 4000),
  atualizado_por uuid references public.usuarios(id),
  criado_em timestamptz not null default timezone('utc',now()),
  atualizado_em timestamptz not null default timezone('utc',now())
);

insert into public.whatsapp_modelos_mensagem(evento,nome,ativo,atraso_minutos,texto) values
 ('cadastro','Após cadastro do cidadão',false,0,'Olá, {{NOME_CIDADAO}}. Seu atendimento foi registrado no Gabinete. Este canal é usado somente para informações sobre sua solicitação. Responda SAIR para não receber novos retornos.'),
 ('visita','Após registro da visita',false,0,'Olá, {{NOME_CIDADAO}}. Registramos sua visita ao Gabinete em {{DATA_VISITA}}. Em breve informaremos os próximos passos, quando aplicável.'),
 ('demanda_criada','Após criação da demanda',false,0,'Olá, {{NOME_CIDADAO}}. Sua solicitação foi registrada sob o protocolo {{PROTOCOLO}}. Tema: {{TEMA}}. Prazo previsto: {{PRAZO}}.'),
 ('demanda_status','Quando o andamento mudar',false,0,'Olá, {{NOME_CIDADAO}}. O andamento da demanda {{PROTOCOLO}} foi atualizado para: {{STATUS}}.'),
 ('prazo_3_dias','Três dias antes do prazo',false,0,'Olá, {{NOME_CIDADAO}}. A demanda {{PROTOCOLO}} tem prazo previsto para {{PRAZO}}. O Gabinete continua acompanhando.'),
 ('vencimento','No vencimento da demanda',false,0,'Olá, {{NOME_CIDADAO}}. O prazo previsto para a demanda {{PROTOCOLO}} chegou hoje. O Gabinete fará o acompanhamento necessário.')
on conflict (evento) do nothing;

alter table public.whatsapp_modelos_mensagem enable row level security;
create policy whatsapp_modelos_leitura on public.whatsapp_modelos_mensagem for select to authenticated using (public.tem_papel('administrador','chefe_gabinete','assessor_legislativo','vereador'));
revoke all on public.whatsapp_modelos_mensagem from public, anon, authenticated;
grant select on public.whatsapp_modelos_mensagem to authenticated;

create or replace function public.salvar_modelo_whatsapp(p_evento public.evento_mensagem_whatsapp,p_nome text,p_ativo boolean,p_atraso_minutos integer,p_texto text) returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
  if not public.tem_papel('administrador','chefe_gabinete') then raise exception 'papel não autorizado'; end if;
  if length(trim(p_nome)) not between 3 and 120 or length(trim(p_texto)) not between 1 and 4000 then raise exception 'modelo inválido'; end if;
  if p_atraso_minutos not between 0 and 10080 then raise exception 'atraso inválido'; end if;
  insert into whatsapp_modelos_mensagem(evento,nome,ativo,atraso_minutos,texto,atualizado_por)
  values(p_evento,trim(p_nome),p_ativo,p_atraso_minutos,trim(p_texto),auth.uid())
  on conflict (evento) do update set nome=excluded.nome,ativo=excluded.ativo,atraso_minutos=excluded.atraso_minutos,texto=excluded.texto,atualizado_por=auth.uid(),atualizado_em=timezone('utc',now())
  returning id into v_id;
  return v_id;
end; $$;
revoke all on function public.salvar_modelo_whatsapp(public.evento_mensagem_whatsapp,text,boolean,integer,text) from public,anon,authenticated;
grant execute on function public.salvar_modelo_whatsapp(public.evento_mensagem_whatsapp,text,boolean,integer,text) to authenticated;
create trigger whatsapp_modelos_atualizado before update on public.whatsapp_modelos_mensagem for each row execute function public.atualizado_em();
