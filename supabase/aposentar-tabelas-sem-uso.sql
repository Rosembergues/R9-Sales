-- =====================================================================
-- R9 Hub · Apaga duas tabelas que o site não usa mais (banco em produção)
--
-- - campaigns: campanhas de venda antigas. Estava vazia em 10/12/2026 e
--   nada no site, no bot ou na importação lê essa tabela. A coluna
--   sales.campaign_id continua (é só histórico de vendas antigas).
-- - academic_period_deadlines: data limite de cada período, trocada por
--   academic_periods (passo 22). Só é apagada se todo período dela já
--   estiver em academic_periods; senão o script para com um aviso e não
--   apaga nada.
--
-- ATENÇÃO: apaga as tabelas de vez. Rode periodos-academicos.sql (passo
-- 22) antes. Rodar no Supabase: SQL Editor → colar tudo → Run.
-- Pode rodar mais de uma vez.
-- =====================================================================

do $$
declare
  faltando text;
begin
  if to_regclass('public.academic_period_deadlines') is not null then
    if to_regclass('public.academic_periods') is null then
      raise exception 'academic_periods não existe: rode periodos-academicos.sql antes.';
    end if;
    execute $q$
      select string_agg(d.academic_period, ', ')
      from public.academic_period_deadlines d
      where not exists (select 1 from public.academic_periods p where p.code = d.academic_period)
    $q$ into faltando;
    if faltando is not null then
      raise exception 'Períodos de academic_period_deadlines que não estão em academic_periods: %. Rode periodos-academicos.sql de novo.', faltando;
    end if;
  end if;

  if to_regclass('public.campaigns') is not null then
    if exists (select 1 from public.campaigns) then
      raise exception 'A tabela campaigns não está vazia; nada foi apagado.';
    end if;
  end if;
end $$;

drop table if exists public.academic_period_deadlines;
drop table if exists public.campaigns;
