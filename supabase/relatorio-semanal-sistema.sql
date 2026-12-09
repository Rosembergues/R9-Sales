-- =====================================================================
-- R9 Hub · Relatório Semanal direto do sistema (sem subir PDFs)
--
-- O importador diário (scripts/run_daily_import.py) passa a guardar também:
--   * a etapa FIN. DOC do funil técnico (stage 'findoc' em
--     official_funnel_snapshots);
--   * a tabela inteira do Ranking de Unidades (todas as unidades + Total);
--   * a tabela por curso do funil técnico.
-- As tabelas inteiras ficam em bi_report_details, uma linha por
-- relatório / BU / período / dia, com os dados em JSON.
--
-- Pré-requisitos: automacao-token-importacao.sql e desempenho-funil.sql.
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- =====================================================================

-- 1. FIN. DOC (técnico) entra como mais uma etapa do funil.
alter table public.official_funnel_snapshots drop constraint if exists official_funnel_snapshots_stage_check;
alter table public.official_funnel_snapshots add constraint official_funnel_snapshots_stage_check
  check (stage in ('insc', 'mfin', 'macad', 'findoc'));

-- 2. Tabelas inteiras dos relatórios.
--    report = 'ranking_unidades' → scope = 'bu_presencial' | 'bu_digital',
--             data = { rows: [{unidade, rkn, aa, d7, real, var_d7, meta, pct_aa, pct_meta_d7, pct_meta, pp}], total: {...} }
--    report = 'tecnico_cursos'   → scope = 'tecnico_presencial',
--             data = { cursos: [{curso, insc, fin, fin_doc, acad}] }
create table if not exists public.bi_report_details (
  report text not null check (report in ('ranking_unidades', 'tecnico_cursos')),
  scope text not null,
  academic_period text not null,
  reference_date date not null,
  data jsonb not null check (length(data::text) <= 200000),
  updated_at timestamptz not null default timezone('utc'::text, now()),
  primary key (report, scope, academic_period, reference_date)
);

alter table public.bi_report_details enable row level security;

drop policy if exists "Somente usuários autorizados" on public.bi_report_details;
create policy "Somente usuários autorizados" on public.bi_report_details
  as restrictive for all to anon, authenticated
  using (public.is_approved_user()) with check (public.is_approved_user());

drop policy if exists "Relatórios visíveis por usuários aprovados" on public.bi_report_details;
create policy "Relatórios visíveis por usuários aprovados" on public.bi_report_details
  for select to authenticated using (public.is_approved_user());

grant select on public.bi_report_details to authenticated;

-- Gravação pelo importador local (mesmo token das outras funções).
-- p_row: { report, scope, academic_period, reference_date, data }
create or replace function public.ingest_report_detail(p_token text, p_row jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.ingest_token_ok(p_token) then
    raise exception 'token de importação inválido ou revogado' using errcode = '28000';
  end if;
  insert into public.bi_report_details (report, scope, academic_period, reference_date, data, updated_at)
  values (
    p_row->>'report',
    p_row->>'scope',
    p_row->>'academic_period',
    (p_row->>'reference_date')::date,
    p_row->'data',
    timezone('utc'::text, now())
  )
  on conflict (report, scope, academic_period, reference_date) do update set
    data = excluded.data,
    updated_at = excluded.updated_at;
  return jsonb_build_object('processed', true);
end;
$$;

revoke execute on function public.ingest_report_detail(text, jsonb) from public, authenticated;
grant execute on function public.ingest_report_detail(text, jsonb) to anon;

-- Faz a API do Supabase enxergar a função na hora.
notify pgrst, 'reload schema';
