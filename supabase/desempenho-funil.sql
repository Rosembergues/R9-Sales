-- =====================================================================
-- R9 Hub · Funil oficial do Power BI (Home, Desempenho, Bom Dia, Relatório)
--
-- O "Funil de Captação" de cada modalidade traz as linhas INSC, M.FIN e
-- M. ACAD. Esta tabela guarda as etapas por dia (acumulado até a data +
-- metas de fechamento). É a única gravação do funil: os quadros oficiais
-- da Home leem o M.FIN daqui, e a página de Desempenho calcula D-7, Meta
-- Dia e Pacing.
--
-- Também cria academic_period_deadlines: a data limite de cada período
-- (não vem no PDF), cadastrada pelo admin na própria página.
--
-- Pré-requisito: automacao-token-importacao.sql (ingest_token_ok).
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- =====================================================================

create table if not exists public.official_funnel_snapshots (
  academic_period text not null,
  goal_group text not null,
  stage text not null check (stage in ('insc', 'mfin', 'macad')),
  reference_date date not null,
  aa numeric,
  meta numeric,
  atual numeric,
  aa_final numeric,
  meta_final numeric,
  updated_at timestamptz not null default timezone('utc'::text, now()),
  primary key (academic_period, goal_group, stage, reference_date)
);

alter table public.official_funnel_snapshots enable row level security;
drop policy if exists "Somente usuários autorizados" on public.official_funnel_snapshots;
create policy "Somente usuários autorizados" on public.official_funnel_snapshots
  as restrictive for all to anon, authenticated
  using (public.is_approved_user()) with check (public.is_approved_user());
drop policy if exists "Funil visível por usuários aprovados" on public.official_funnel_snapshots;
create policy "Funil visível por usuários aprovados" on public.official_funnel_snapshots
  for select to authenticated using (public.is_approved_user());
grant select on public.official_funnel_snapshots to authenticated;

-- Gravação pelo importador local (mesmo token das outras funções).
-- p_row: { academic_period, goal_group, reference_date, stage, aa, meta, atual, aa_final, meta_final }
create or replace function public.ingest_funnel_snapshot(p_token text, p_row jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.ingest_token_ok(p_token) then
    raise exception 'token de importação inválido ou revogado' using errcode = '28000';
  end if;

  insert into public.official_funnel_snapshots (
    academic_period, goal_group, stage, reference_date, aa, meta, atual, aa_final, meta_final, updated_at
  )
  select x.academic_period, x.goal_group, x.stage, x.reference_date, x.aa, x.meta, x.atual,
         x.aa_final, x.meta_final, timezone('utc'::text, now())
  from jsonb_populate_record(null::public.official_funnel_snapshots, p_row) as x
  on conflict (academic_period, goal_group, stage, reference_date) do update set
    aa = excluded.aa,
    meta = excluded.meta,
    atual = excluded.atual,
    aa_final = coalesce(excluded.aa_final, public.official_funnel_snapshots.aa_final),
    meta_final = coalesce(excluded.meta_final, public.official_funnel_snapshots.meta_final),
    updated_at = excluded.updated_at;

  return jsonb_build_object('processed', true);
end;
$$;
revoke execute on function public.ingest_funnel_snapshot(text, jsonb) from public, authenticated;
grant execute on function public.ingest_funnel_snapshot(text, jsonb) to anon;

-- ---------------------------------------------------------------------
-- Data limite de cada período acadêmico (admin cadastra na tela).
-- ---------------------------------------------------------------------
create table if not exists public.academic_period_deadlines (
  academic_period text primary key,
  closing_date date not null,
  updated_at timestamptz not null default timezone('utc'::text, now())
);

alter table public.academic_period_deadlines enable row level security;
drop policy if exists "Somente usuários autorizados" on public.academic_period_deadlines;
create policy "Somente usuários autorizados" on public.academic_period_deadlines
  as restrictive for all to anon, authenticated
  using (public.is_approved_user()) with check (public.is_approved_user());
drop policy if exists "Datas limite visíveis" on public.academic_period_deadlines;
create policy "Datas limite visíveis" on public.academic_period_deadlines
  for select to authenticated using (public.is_approved_user());
drop policy if exists "Admins editam datas limite" on public.academic_period_deadlines;
create policy "Admins editam datas limite" on public.academic_period_deadlines
  for all to authenticated using (public.is_admin_user()) with check (public.is_admin_user());
grant select, insert, update, delete on public.academic_period_deadlines to authenticated;
