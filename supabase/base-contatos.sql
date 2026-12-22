-- =====================================================================
-- R9 Hub · Base de contatos do dia (menu Base)
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- Rode DEPOIS de acesso-autorizacao.sql (passo 5) e promessas-pagamento.sql (passo 26).
--
-- Substitui a planilha CLASSIFICADOS do SharePoint. O admin sobe o relatório
-- "Classificados" do Salesforce; a tela separa as bases (BU Pres, BU Dig,
-- Boletos a vencer, Gap de doc, Enturmação, FDV), divide entre os consultores
-- marcados e publica tudo de uma vez pela função publicar_base_do_dia.
--
-- Tabelas:
--   base_candidatos      cadastro do candidato (1 por oportunidade), atualizado a cada upload
--   base_importacoes     cada upload: dia, arquivo, período, contagens, quem subiu
--   base_dia             a base de um dia: oportunidade × base × consultor (+ dados do dia)
--   base_contatos        o que cada consultor fez com o candidato em cada dia (histórico)
--   base_documentos      documentos que faltam (Gap de doc), mantidos entre os dias
--   base_desistencias    desistências marcadas no hub, para lançar no Salesforce
--
-- Quem vê: todos os autorizados.
-- Quem publica a base do dia: só admin (publicar_base_do_dia).
-- Contatos: cada um grava os seus; admin grava os de qualquer um.
-- Documentos: qualquer autorizado atualiza.
-- Desistências: qualquer autorizado marca; quem marcou desfaz enquanto pendente;
--               admin marca como lançada no Salesforce.
-- =====================================================================

-- 1. Cadastro do candidato -------------------------------------------------
create table if not exists public.base_candidatos (
  -- Número da oportunidade com 13 dígitos (o Excel às vezes tira os zeros da frente).
  oportunidade text primary key check (oportunidade ~ '^[0-9]{13,}$'),
  nome text not null default '',
  celular text not null default '',
  modelo_ensino text not null default '',
  curso text not null default '',
  turno text not null default '',
  atualizado_em timestamptz not null default timezone('utc'::text, now())
);

comment on table public.base_candidatos is
  'Cadastro do candidato das bases de contato (menu Base). Atualizado a cada upload do Salesforce.';

-- 2. Uploads ---------------------------------------------------------------
create table if not exists public.base_importacoes (
  id uuid primary key default gen_random_uuid(),
  data_base date not null,
  arquivo text not null default '',
  periodo text not null default '',
  total_linhas integer not null default 0,
  -- {"bu_pres": 2118, "bu_dig": 125, ...}
  contagens jsonb not null default '{}'::jsonb,
  criado_por text not null default (auth.uid()::text),
  criado_em timestamptz not null default timezone('utc'::text, now())
);

create index if not exists base_importacoes_data on public.base_importacoes (data_base desc, criado_em desc);

-- 3. Base do dia -----------------------------------------------------------
create table if not exists public.base_dia (
  id uuid primary key default gen_random_uuid(),
  data_base date not null,
  importacao_id uuid not null references public.base_importacoes(id) on delete cascade,
  base text not null check (base in ('bu_pres', 'bu_dig', 'boletos', 'gap_doc', 'enturmacao', 'fdv')),
  oportunidade text not null references public.base_candidatos(oportunidade) on delete cascade,
  consultor_id text references public.profiles(id) on delete set null,
  consultor_nome text not null default '',
  -- Dados do Salesforce que mudam de um dia para o outro: fase, vencimento da P1,
  -- documentação, agente, canal, forma de ingresso, período.
  dados jsonb not null default '{}'::jsonb,
  unique (data_base, base, oportunidade)
);

create index if not exists base_dia_consultor on public.base_dia (data_base, consultor_id);
create index if not exists base_dia_oportunidade on public.base_dia (oportunidade);

-- 4. Contatos (histórico) --------------------------------------------------
-- Uma linha por dia × candidato × consultor: o "estado" daquele contato.
-- Os dias anteriores formam o histórico do candidato.
create table if not exists public.base_contatos (
  id uuid primary key default gen_random_uuid(),
  data_base date not null,
  oportunidade text not null references public.base_candidatos(oportunidade) on delete cascade,
  base text not null default '',
  consultor_id text not null default (auth.uid()::text) references public.profiles(id),
  consultor_nome text not null default '',
  mensagem boolean not null default false,
  -- atendeu · nao_atendeu · caixa_postal · numero_incorreto · desligou ('' = não ligou)
  ligacao text not null default '',
  -- lista de src/lib/baseContatos.ts ('' = sem parecer)
  parecer text not null default '',
  observacao text not null default '',
  -- Ação rápida: venda · promessa · desistente ('' = nenhuma)
  acao text not null default '' check (acao in ('', 'venda', 'promessa', 'desistente')),
  -- id da venda, da promessa ou da desistência criada pela ação
  acao_ref text not null default '',
  criado_em timestamptz not null default timezone('utc'::text, now()),
  atualizado_em timestamptz not null default timezone('utc'::text, now()),
  unique (data_base, oportunidade, consultor_id)
);

create index if not exists base_contatos_oportunidade on public.base_contatos (oportunidade, data_base desc);

-- 5. Documentos pendentes (Gap de doc) -------------------------------------
create table if not exists public.base_documentos (
  oportunidade text primary key references public.base_candidatos(oportunidade) on delete cascade,
  -- ids de src/lib/baseContatos.ts (contrato, carta, ensino_medio...)
  pendentes text[] not null default '{}',
  em_analise boolean not null default false,
  observacao text not null default '',
  atualizado_por text not null default (auth.uid()::text),
  atualizado_por_nome text not null default '',
  atualizado_em timestamptz not null default timezone('utc'::text, now())
);

-- 6. Desistências para lançar no Salesforce --------------------------------
create table if not exists public.base_desistencias (
  id uuid primary key default gen_random_uuid(),
  oportunidade text not null unique references public.base_candidatos(oportunidade) on delete cascade,
  nome text not null default '',
  motivo text not null default '',
  observacao text not null default '',
  -- pendente = falta lançar no Salesforce · lancada = alguém lançou · confirmada = o Salesforce já mostra Desistente
  status text not null default 'pendente' check (status in ('pendente', 'lancada', 'confirmada')),
  marcado_por text not null default (auth.uid()::text),
  marcado_por_nome text not null default '',
  marcado_em timestamptz not null default timezone('utc'::text, now()),
  lancado_por text,
  lancado_por_nome text not null default '',
  lancado_em timestamptz,
  confirmado_em timestamptz
);

create index if not exists base_desistencias_status on public.base_desistencias (status, marcado_em desc);

-- ---------------------------------------------------------------------
-- Gatilhos: nome de quem grava vem do cadastro; datas de alteração.
-- ---------------------------------------------------------------------
create or replace function public.base_nome_do_perfil(p_id text)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce((select name from public.profiles where id::text = p_id), '');
$$;

create or replace function public.base_contatos_preenche()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.consultor_id is distinct from old.consultor_id then
    new.consultor_nome := public.base_nome_do_perfil(new.consultor_id);
  end if;
  if tg_op = 'UPDATE' then
    new.criado_em := old.criado_em;
    new.data_base := old.data_base;
    new.oportunidade := old.oportunidade;
  end if;
  new.atualizado_em := timezone('utc'::text, now());
  return new;
end;
$$;

drop trigger if exists base_contatos_preenche on public.base_contatos;
create trigger base_contatos_preenche
  before insert or update on public.base_contatos
  for each row execute function public.base_contatos_preenche();

create or replace function public.base_documentos_preenche()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.atualizado_por := auth.uid()::text;
  end if;
  new.atualizado_por_nome := public.base_nome_do_perfil(new.atualizado_por);
  new.atualizado_em := timezone('utc'::text, now());
  return new;
end;
$$;

drop trigger if exists base_documentos_preenche on public.base_documentos;
create trigger base_documentos_preenche
  before insert or update on public.base_documentos
  for each row execute function public.base_documentos_preenche();

create or replace function public.base_desistencias_preenche()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.marcado_por_nome := public.base_nome_do_perfil(new.marcado_por);
    new.marcado_em := timezone('utc'::text, now());
  else
    -- Quem marcou e quando nunca mudam.
    new.marcado_por := old.marcado_por;
    new.marcado_por_nome := old.marcado_por_nome;
    new.marcado_em := old.marcado_em;
    new.oportunidade := old.oportunidade;
  end if;
  if new.status = 'pendente' then
    new.lancado_por := null;
    new.lancado_por_nome := '';
    new.lancado_em := null;
    new.confirmado_em := null;
  elsif new.status = 'lancada' and (tg_op = 'INSERT' or old.status <> 'lancada') then
    new.lancado_por := coalesce(auth.uid()::text, new.lancado_por);
    new.lancado_por_nome := public.base_nome_do_perfil(new.lancado_por);
    new.lancado_em := timezone('utc'::text, now());
  elsif new.status = 'confirmada' and new.confirmado_em is null then
    new.confirmado_em := timezone('utc'::text, now());
  end if;
  return new;
end;
$$;

drop trigger if exists base_desistencias_preenche on public.base_desistencias;
create trigger base_desistencias_preenche
  before insert or update on public.base_desistencias
  for each row execute function public.base_desistencias_preenche();

-- ---------------------------------------------------------------------
-- Segurança (RLS)
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['base_candidatos', 'base_importacoes', 'base_dia', 'base_contatos', 'base_documentos', 'base_desistencias'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "Somente usuários autorizados" on public.%I', t);
    execute format(
      'create policy "Somente usuários autorizados" on public.%I as restrictive for all to anon, authenticated using (public.is_approved_user()) with check (public.is_approved_user())', t);
    execute format('drop policy if exists "Base visível" on public.%I', t);
    execute format('create policy "Base visível" on public.%I for select to authenticated using (true)', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end;
$$;

-- Cadastro, uploads e base do dia: só pela função publicar_base_do_dia (admin).
-- Admin também pode apagar um upload errado (apaga a base daquele upload junto).
drop policy if exists "Admins apagam uploads" on public.base_importacoes;
create policy "Admins apagam uploads" on public.base_importacoes
  for delete to authenticated using (public.is_admin_user());
grant delete on public.base_importacoes to authenticated;

-- Contatos: cada um os seus; admin qualquer um.
drop policy if exists "Consultor grava os seus contatos" on public.base_contatos;
create policy "Consultor grava os seus contatos" on public.base_contatos
  for insert to authenticated
  with check (consultor_id = auth.uid()::text or public.is_admin_user());

drop policy if exists "Consultor altera os seus contatos" on public.base_contatos;
create policy "Consultor altera os seus contatos" on public.base_contatos
  for update to authenticated
  using (consultor_id = auth.uid()::text or public.is_admin_user())
  with check (consultor_id = auth.uid()::text or public.is_admin_user());

drop policy if exists "Consultor apaga os seus contatos" on public.base_contatos;
create policy "Consultor apaga os seus contatos" on public.base_contatos
  for delete to authenticated
  using (consultor_id = auth.uid()::text or public.is_admin_user());

grant insert, update, delete on public.base_contatos to authenticated;

-- Documentos: qualquer autorizado.
drop policy if exists "Autorizados gravam documentos" on public.base_documentos;
create policy "Autorizados gravam documentos" on public.base_documentos
  for insert to authenticated with check (true);
drop policy if exists "Autorizados alteram documentos" on public.base_documentos;
create policy "Autorizados alteram documentos" on public.base_documentos
  for update to authenticated using (true) with check (true);
grant insert, update on public.base_documentos to authenticated;

-- Desistências.
drop policy if exists "Autorizados marcam desistências" on public.base_desistencias;
create policy "Autorizados marcam desistências" on public.base_desistencias
  for insert to authenticated
  with check (marcado_por = auth.uid()::text and status = 'pendente');

drop policy if exists "Admin ou quem marcou altera desistências" on public.base_desistencias;
create policy "Admin ou quem marcou altera desistências" on public.base_desistencias
  for update to authenticated
  using (public.is_admin_user() or (marcado_por = auth.uid()::text and status = 'pendente'))
  with check (public.is_admin_user() or (marcado_por = auth.uid()::text and status = 'pendente'));

drop policy if exists "Admin ou quem marcou desfaz desistências" on public.base_desistencias;
create policy "Admin ou quem marcou desfaz desistências" on public.base_desistencias
  for delete to authenticated
  using (public.is_admin_user() or (marcado_por = auth.uid()::text and status = 'pendente'));

grant insert, update, delete on public.base_desistencias to authenticated;

-- ---------------------------------------------------------------------
-- Publicar a base do dia (só admin). Tudo ou nada:
--   1. atualiza o cadastro dos candidatos;
--   2. troca a base do dia (subir de novo no mesmo dia substitui; os contatos ficam);
--   3. confirma as desistências que o Salesforce já mostra como Desistente.
--
-- p_candidatos: [{oportunidade, nome, celular, modelo_ensino, curso, turno}]
-- p_linhas:     [{base, oportunidade, consultor_id, dados}]
-- p_desistentes_sf: oportunidades que o Salesforce traz como Desistente
-- ---------------------------------------------------------------------
create or replace function public.publicar_base_do_dia(
  p_data date,
  p_arquivo text,
  p_periodo text,
  p_total_linhas integer,
  p_contagens jsonb,
  p_candidatos jsonb,
  p_linhas jsonb,
  p_desistentes_sf text[] default '{}'
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_admin_user() then
    raise exception 'Só administradores publicam a base do dia.';
  end if;
  if p_data is null then
    raise exception 'Informe o dia da base.';
  end if;

  insert into public.base_candidatos as c (oportunidade, nome, celular, modelo_ensino, curso, turno, atualizado_em)
  select x.oportunidade, coalesce(x.nome, ''), coalesce(x.celular, ''), coalesce(x.modelo_ensino, ''),
         coalesce(x.curso, ''), coalesce(x.turno, ''), timezone('utc'::text, now())
    from jsonb_to_recordset(coalesce(p_candidatos, '[]'::jsonb))
      as x(oportunidade text, nome text, celular text, modelo_ensino text, curso text, turno text)
  on conflict (oportunidade) do update
     set nome = excluded.nome, celular = excluded.celular, modelo_ensino = excluded.modelo_ensino,
         curso = excluded.curso, turno = excluded.turno, atualizado_em = excluded.atualizado_em;

  -- Subir de novo no mesmo dia substitui a base anterior daquele dia.
  delete from public.base_importacoes where data_base = p_data;

  insert into public.base_importacoes (data_base, arquivo, periodo, total_linhas, contagens, criado_por)
  values (p_data, coalesce(p_arquivo, ''), coalesce(p_periodo, ''), coalesce(p_total_linhas, 0),
          coalesce(p_contagens, '{}'::jsonb), coalesce(auth.uid()::text, ''))
  returning id into v_id;

  insert into public.base_dia (data_base, importacao_id, base, oportunidade, consultor_id, consultor_nome, dados)
  select p_data, v_id, x.base, x.oportunidade, nullif(x.consultor_id, ''),
         public.base_nome_do_perfil(nullif(x.consultor_id, '')), coalesce(x.dados, '{}'::jsonb)
    from jsonb_to_recordset(coalesce(p_linhas, '[]'::jsonb))
      as x(base text, oportunidade text, consultor_id text, dados jsonb);

  update public.base_desistencias
     set status = 'confirmada'
   where status <> 'confirmada'
     and oportunidade = any(coalesce(p_desistentes_sf, '{}'));

  return v_id;
end;
$$;

revoke all on function public.publicar_base_do_dia(date, text, text, integer, jsonb, jsonb, jsonb, text[]) from public, anon;
grant execute on function public.publicar_base_do_dia(date, text, text, integer, jsonb, jsonb, jsonb, text[]) to authenticated;
