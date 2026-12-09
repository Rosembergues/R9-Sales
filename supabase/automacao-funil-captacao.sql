-- =====================================================================
-- R9 Hub · Caixa de entrada do Funil de Captação (Power BI → Supabase)
--
-- O Power BI manda por e-mail, todo dia, o PDF "Funil de Captação" de cada
-- modalidade. O script scripts/run_daily_import.py lê a linha M.FIN (grupo
-- "QUANTIDADE": Anterior/Meta/Atual, mais a meta final do ciclo) e grava
-- aqui em goal_daily_inbox pela função ingest_funil_captacao
-- (automacao-token-importacao.sql).
--
-- O PDF traz o ACUMULADO do ciclo até a data, e é assim que ele fica.
-- O gatilho que copia cada linha para official_goal_snapshots (os quadros
-- oficiais da Home) está em separacao-metas-automacao.sql: rode aquele
-- arquivo depois deste. Ele nunca escreve nas metas do Excel (goal_daily_data).
--
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Caixa de entrada: uma linha por PDF do Funil de Captação.
--    Guarda o ACUMULADO do ciclo até a data, como vem no PDF.
-- ---------------------------------------------------------------------
create table if not exists public.goal_daily_inbox (
  id uuid primary key default gen_random_uuid(),
  received_at timestamp with time zone not null default timezone('utc'::text, now()),
  source text not null default 'python_local',
  academic_period text not null,
  product text not null,
  goal_group text not null,
  reference_date date not null,
  aa_to_date numeric,
  target_to_date numeric,
  actual_to_date numeric,
  cycle_target numeric,
  processed boolean not null default false,
  process_error text
);

-- Renomeia colunas de uma instalação anterior (antes de perceber que o
-- relatório é acumulado, não por dia). Sem efeito numa instalação nova.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'goal_daily_inbox' and column_name = 'aa')
     and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'goal_daily_inbox' and column_name = 'aa_to_date') then
    alter table public.goal_daily_inbox rename column aa to aa_to_date;
    alter table public.goal_daily_inbox rename column target to target_to_date;
    alter table public.goal_daily_inbox rename column actual to actual_to_date;
  end if;
end $$;

alter table public.goal_daily_inbox enable row level security;

drop policy if exists "Somente usuários autorizados" on public.goal_daily_inbox;
create policy "Somente usuários autorizados" on public.goal_daily_inbox as restrictive for all to anon, authenticated
  using (public.is_approved_user()) with check (public.is_approved_user());

drop policy if exists "Admins veem a caixa de entrada" on public.goal_daily_inbox;
create policy "Admins veem a caixa de entrada" on public.goal_daily_inbox
  for select using (public.is_admin_user());

-- Cada dia aparece uma vez só dentro de uma importação de metas do Excel.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.goal_daily_data'::regclass
      and conname = 'goal_daily_data_import_date_unique'
  ) then
    alter table public.goal_daily_data
      add constraint goal_daily_data_import_date_unique unique (import_id, reference_date);
  end if;
end $$;
