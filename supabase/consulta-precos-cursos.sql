-- =====================================================================
-- R9 Hub · Consulta de Preços de Cursos
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- Não depende de outros scripts (usa só public.profiles).
--
-- Cada planilha TD enviada vira um registro em course_price_tables, com as ofertas
-- já lidas no navegador (jsonb). A tela usa sempre a ativa mais recente; as
-- anteriores ficam como "replaced" (histórico).
-- =====================================================================

-- 1. Tabelas de preço enviadas
create table if not exists public.course_price_tables (
  id uuid primary key default gen_random_uuid(),
  file_name text,
  sheet_name text,
  source_rows integer not null default 0,   -- linhas de curso da planilha
  offer_count integer not null default 0,   -- ofertas (curso × turno × modalidade × unidade × ingresso)
  offers jsonb not null default '[]'::jsonb, -- CourseOffer[] (src/lib/coursePrices.ts)
  uploaded_by text,
  uploaded_by_name text,
  uploaded_at timestamp with time zone not null default timezone('utc'::text, now()),
  status text not null default 'active' check (status in ('active', 'replaced'))
);

create index if not exists course_price_tables_status_idx
  on public.course_price_tables (status, uploaded_at desc);

-- 2. Configurações (ex.: modelo do texto enviado ao candidato)
create table if not exists public.course_price_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamp with time zone not null default timezone('utc'::text, now()),
  updated_by text
);

-- 3. Segurança: autenticados leem; só admin grava (mesma regra do Comparador de Preços)
alter table public.course_price_tables enable row level security;
alter table public.course_price_settings enable row level security;

drop policy if exists "Tabelas de preço visíveis por autenticados" on public.course_price_tables;
create policy "Tabelas de preço visíveis por autenticados" on public.course_price_tables
  for select using (auth.role() = 'authenticated');

drop policy if exists "Admins gerenciam tabelas de preço" on public.course_price_tables;
create policy "Admins gerenciam tabelas de preço" on public.course_price_tables
  for all using (exists (select 1 from public.profiles where id::text = auth.uid()::text and role = 'admin'))
  with check (exists (select 1 from public.profiles where id::text = auth.uid()::text and role = 'admin'));

drop policy if exists "Configurações da consulta visíveis por autenticados" on public.course_price_settings;
create policy "Configurações da consulta visíveis por autenticados" on public.course_price_settings
  for select using (auth.role() = 'authenticated');

drop policy if exists "Admins gerenciam configurações da consulta" on public.course_price_settings;
create policy "Admins gerenciam configurações da consulta" on public.course_price_settings
  for all using (exists (select 1 from public.profiles where id::text = auth.uid()::text and role = 'admin'))
  with check (exists (select 1 from public.profiles where id::text = auth.uid()::text and role = 'admin'));

-- 4. Trava "somente usuários autorizados": só quando acesso-autorizacao.sql já foi rodado
--    (a função is_approved_user existe). Se rodar acesso-autorizacao.sql depois, ele cobre estas tabelas.
do $$
begin
  if to_regprocedure('public.is_approved_user()') is not null then
    execute 'drop policy if exists "Somente usuários autorizados" on public.course_price_tables';
    execute 'create policy "Somente usuários autorizados" on public.course_price_tables as restrictive for all to anon, authenticated
             using (public.is_approved_user()) with check (public.is_approved_user())';
    execute 'drop policy if exists "Somente usuários autorizados" on public.course_price_settings';
    execute 'create policy "Somente usuários autorizados" on public.course_price_settings as restrictive for all to anon, authenticated
             using (public.is_approved_user()) with check (public.is_approved_user())';
  else
    raise notice 'is_approved_user() não existe: tabelas criadas sem a trava de autorização (rode acesso-autorizacao.sql para ativá-la).';
  end if;
end $$;
