-- =====================================================================
-- R9 Hub · Ranking de Unidades (Power BI → Supabase)
--
-- O Power BI manda por e-mail o PDF "Rankings" (BU Digital / BU Presencial),
-- uma tabela com uma linha por unidade. O script scripts/run_daily_import.py
-- grava aqui a posição do R9-Taquara e o total do conjunto das unidades
-- (linha "Total"), pela função ingest_unit_ranking
-- (automacao-token-importacao.sql). A tabela inteira vai para
-- bi_report_details (relatorio-semanal-sistema.sql).
--
-- A caixa de entrada só recebe; o gatilho SECURITY DEFINER abaixo mescla
-- na tabela final unit_ranking_daily, que o card da Home lê.
--
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Caixa de entrada: uma linha por PDF de ranking processado.
-- ---------------------------------------------------------------------
create table if not exists public.unit_ranking_inbox (
  id uuid primary key default gen_random_uuid(),
  received_at timestamp with time zone not null default timezone('utc'::text, now()),
  source text not null default 'python_local',
  reference_date date not null,
  bu text not null check (bu in ('bu_presencial', 'bu_digital')),
  academic_period text,
  our_rank integer,
  our_aa numeric,
  our_meta numeric,
  our_real numeric,
  market_aa numeric,
  market_meta numeric,
  market_real numeric,
  processed boolean not null default false,
  process_error text
);

alter table public.unit_ranking_inbox enable row level security;

drop policy if exists "Somente usuários autorizados" on public.unit_ranking_inbox;
create policy "Somente usuários autorizados" on public.unit_ranking_inbox as restrictive for all to anon, authenticated
  using (public.is_approved_user()) with check (public.is_approved_user());

drop policy if exists "Admins veem a caixa de entrada" on public.unit_ranking_inbox;
create policy "Admins veem a caixa de entrada" on public.unit_ranking_inbox
  for select using (public.is_admin_user());

-- ---------------------------------------------------------------------
-- 2. Tabela final: uma linha por (dia, BU, período). A home lê daqui.
--    Com o período na chave, rankings de dois períodos no mesmo dia (virada
--    de ciclo) ficam lado a lado em vez de um sobrescrever o outro.
-- ---------------------------------------------------------------------
create table if not exists public.unit_ranking_daily (
  id uuid primary key default gen_random_uuid(),
  reference_date date not null,
  bu text not null check (bu in ('bu_presencial', 'bu_digital')),
  academic_period text,
  our_rank integer,
  our_aa numeric,
  our_meta numeric,
  our_real numeric,
  market_aa numeric,
  market_meta numeric,
  market_real numeric,
  updated_at timestamp with time zone not null default timezone('utc'::text, now()),
  constraint unit_ranking_daily_dia_bu_periodo unique nulls not distinct (reference_date, bu, academic_period)
);

-- Instalação anterior: a chave era só (dia, BU).
alter table public.unit_ranking_daily drop constraint if exists unit_ranking_daily_reference_date_bu_key;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.unit_ranking_daily'::regclass and conname = 'unit_ranking_daily_dia_bu_periodo'
  ) then
    alter table public.unit_ranking_daily
      add constraint unit_ranking_daily_dia_bu_periodo unique nulls not distinct (reference_date, bu, academic_period);
  end if;
end $$;

alter table public.unit_ranking_daily enable row level security;

drop policy if exists "Somente usuários autorizados" on public.unit_ranking_daily;
create policy "Somente usuários autorizados" on public.unit_ranking_daily as restrictive for all to anon, authenticated
  using (public.is_approved_user()) with check (public.is_approved_user());

drop policy if exists "Ranking visível por autenticados" on public.unit_ranking_daily;
create policy "Ranking visível por autenticados" on public.unit_ranking_daily
  for select using (auth.role() = 'authenticated');

drop policy if exists "Admins gerenciam ranking" on public.unit_ranking_daily;
create policy "Admins gerenciam ranking" on public.unit_ranking_daily
  for all using (public.is_admin_user()) with check (public.is_admin_user());

-- ---------------------------------------------------------------------
-- 3. Gatilho: toda linha inserida na caixa de entrada vira um upsert em
--    unit_ranking_daily (SECURITY DEFINER: roda com privilégio de quem
--    criou a função).
-- ---------------------------------------------------------------------
create or replace function public.ingest_unit_ranking_from_inbox()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    insert into public.unit_ranking_daily (
      reference_date, bu, academic_period, our_rank, our_aa, our_meta, our_real, market_aa, market_meta, market_real, updated_at
    )
    values (
      new.reference_date, new.bu, new.academic_period, new.our_rank, new.our_aa, new.our_meta, new.our_real, new.market_aa, new.market_meta, new.market_real, timezone('utc'::text, now())
    )
    on conflict (reference_date, bu, academic_period) do update set
      our_rank = excluded.our_rank,
      our_aa = excluded.our_aa,
      our_meta = excluded.our_meta,
      our_real = excluded.our_real,
      market_aa = excluded.market_aa,
      market_meta = excluded.market_meta,
      market_real = excluded.market_real,
      updated_at = timezone('utc'::text, now());

    new.processed := true;
    new.process_error := null;
  exception when others then
    new.processed := false;
    new.process_error := sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists ingest_unit_ranking_from_inbox on public.unit_ranking_inbox;
create trigger ingest_unit_ranking_from_inbox
  before insert on public.unit_ranking_inbox
  for each row execute function public.ingest_unit_ranking_from_inbox();
