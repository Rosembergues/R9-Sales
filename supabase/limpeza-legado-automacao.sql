-- =====================================================================
-- R9 Hub · Limpeza única do legado da automação (banco em produção)
--
-- 1. Tira o acesso do Power Automate (role power_automate_ingest), que não é
--    mais usado: a importação diária grava pelas funções ingest_* com token.
-- 2. Apaga as 2 importações de metas criadas pelo gatilho antigo
--    ("automacao-funil-captacao"). Elas já estão como replaced e nenhuma
--    tela as lê.
--
-- Não precisa rodar num banco novo. Pode rodar mais de uma vez.
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Se der erro, nada é gravado.
-- =====================================================================

-- 1. Power Automate
drop policy if exists "Automação grava na caixa de entrada" on public.goal_daily_inbox;
drop policy if exists "Automação relê a própria caixa de entrada" on public.goal_daily_inbox;
drop policy if exists "Automação grava na caixa de entrada" on public.unit_ranking_inbox;
drop policy if exists "Automação relê a própria caixa de entrada" on public.unit_ranking_inbox;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'power_automate_ingest') then
    revoke all on public.goal_daily_inbox, public.unit_ranking_inbox from power_automate_ingest;
    revoke usage on schema public from power_automate_ingest;
    drop role power_automate_ingest;
  end if;
end $$;

-- 2. Importações do gatilho antigo (só as que não estão ativas)
delete from public.goal_daily_data
where import_id in (
  select id from public.goal_imports
  where file_name = 'automacao-funil-captacao' and status <> 'active'
);
delete from public.goal_imports
where file_name = 'automacao-funil-captacao' and status <> 'active';
