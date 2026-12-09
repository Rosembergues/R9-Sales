-- =====================================================================
-- R9 Hub · Aposenta o caminho antigo do M.FIN (banco em produção)
--
-- Desde 09/12/2026 a Home lê o M.FIN de official_funnel_snapshots, a mesma
-- tabela do Desempenho, do Bom Dia e do Relatório Semanal, e a importação
-- diária não grava mais em goal_daily_inbox. Este arquivo apaga o caminho
-- antigo, que parou de receber dados:
--   goal_daily_inbox → gatilho → official_goal_snapshots, e a função
--   ingest_funil_captacao.
--
-- ATENÇÃO: apaga as duas tabelas de vez, com o histórico delas (inclusive
-- 21 e 23/11/2026, que só existem ali; o funil começa em 24/11).
-- Rode só depois de alguns dias com a Home mostrando os números certos.
--
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- =====================================================================

drop trigger if exists ingest_goal_daily_from_inbox on public.goal_daily_inbox;
drop function if exists public.ingest_goal_daily_from_inbox();
drop function if exists public.ingest_funil_captacao(text, jsonb);
drop table if exists public.official_goal_snapshots;
drop table if exists public.goal_daily_inbox;
