-- =====================================================================
-- R9 Hub · Conferir o que ainda está em formato antigo no banco
--
-- SÓ LEITURA: não cria, não altera e não apaga nada. Pode rodar quantas
-- vezes quiser.
--
-- O código do site ainda aceita formatos antigos de metas, vendas, tarefas
-- e tags, e alguns SQL antigos ainda estão na lista do README. Esta consulta
-- conta quantas linhas do banco ainda usam cada formato.
--   quantidade = 0 (ou "coluna não existe") → o código pode deixar de
--   aceitar esse formato.
--   quantidade > 0 → ainda em uso: não remover.
--
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Sai uma tabela só;
-- copie o resultado (ou exporte em CSV) e mande de volta.
-- =====================================================================

with
cols as (
  select table_name::text as tabela, column_name::text as coluna
  from information_schema.columns
  where table_schema = 'public'
),

-- Conta linhas com uma condição, só se a tabela e a coluna existirem.
-- (query_to_xml roda a contagem montada no texto; continua sendo só leitura.)
checagens(ordem, grupo, item, tabela, coluna, condicao) as (
  -- Cada campo é lido como to_jsonb(t)->>'campo': se a coluna não existir
  -- no banco, vem vazio em vez de dar erro.
  values
  (101, 'Metas', 'Metas com tipo em português (mensal/semanal)', 'goals', 'id',
        $$t.type in ('mensal', 'semanal')$$),
  (102, 'Metas', 'Metas sem período de metas (goal_period_id vazio)', 'goals', 'id',
        $$nullif(trim(to_jsonb(t)->>'goal_period_id'), '') is null$$),
  (103, 'Metas', 'Metas só com Graduação, sem BU (o site divide 60/40)', 'goals', 'id',
        $$coalesce((to_jsonb(t)->>'target_graduacao')::numeric, 0) > 0 and coalesce((to_jsonb(t)->>'target_bu_presencial')::numeric, 0) = 0 and coalesce((to_jsonb(t)->>'target_bu_digital')::numeric, 0) = 0$$),
  (201, 'Vendas', 'Coluna antiga user_name preenchida', 'sales', 'id',
        $$nullif(trim(to_jsonb(t)->>'user_name'), '') is not null$$),
  (202, 'Vendas', 'Coluna antiga created_by_name preenchida', 'sales', 'id',
        $$nullif(trim(to_jsonb(t)->>'created_by_name'), '') is not null$$),
  (203, 'Vendas', 'Coluna antiga opportunity_number preenchida', 'sales', 'id',
        $$nullif(trim(to_jsonb(t)->>'opportunity_number'), '') is not null$$),
  (204, 'Vendas', 'Coluna antiga shift preenchida', 'sales', 'id',
        $$nullif(trim(to_jsonb(t)->>'shift'), '') is not null$$),
  (205, 'Vendas', 'Coluna antiga campaign_name preenchida', 'sales', 'id',
        $$nullif(trim(to_jsonb(t)->>'campaign_name'), '') is not null$$),
  (206, 'Vendas', 'Coluna antiga empresa_convenio preenchida', 'sales', 'id',
        $$nullif(trim(to_jsonb(t)->>'empresa_convenio'), '') is not null$$),
  (207, 'Vendas', 'Coluna antiga fdi_channel preenchida', 'sales', 'id',
        $$nullif(trim(to_jsonb(t)->>'fdi_channel'), '') is not null$$),
  (208, 'Vendas', 'Coluna antiga channel preenchida', 'sales', 'id',
        $$nullif(trim(to_jsonb(t)->>'channel'), '') is not null$$),
  (209, 'Vendas', 'Coluna antiga canal preenchida', 'sales', 'id',
        $$nullif(trim(to_jsonb(t)->>'canal'), '') is not null$$),
  (211, 'Vendas', 'Aluno só no custom_data', 'sales', 'custom_data',
        $$nullif(trim(to_jsonb(t)->>'client_name'), '') is null and nullif(trim(to_jsonb(t)->>'candidate_name'), '') is null and nullif(trim(t.custom_data->>'candidate_name'), '') is not null$$),
  (212, 'Vendas', 'Oportunidade só no custom_data', 'sales', 'custom_data',
        $$nullif(trim(to_jsonb(t)->>'opportunity'), '') is null and nullif(trim(t.custom_data->>'opportunity_number'), '') is not null$$),
  (213, 'Vendas', 'Venda sem oportunidade nenhuma (o site mostra OP- + id)', 'sales', 'custom_data',
        $$nullif(trim(to_jsonb(t)->>'opportunity'), '') is null and nullif(trim(to_jsonb(t)->>'opportunity_number'), '') is null and nullif(trim(t.custom_data->>'opportunity_number'), '') is null$$),
  (214, 'Vendas', 'Produto só em product_name ou no custom_data', 'sales', 'custom_data',
        $$nullif(trim(to_jsonb(t)->>'product'), '') is null and coalesce(nullif(trim(to_jsonb(t)->>'product_name'), ''), nullif(trim(t.custom_data->>'main_product'), '')) is not null$$),
  (215, 'Vendas', 'Turno só no custom_data ou na coluna shift', 'sales', 'custom_data',
        $$nullif(trim(to_jsonb(t)->>'turn'), '') is null and coalesce(nullif(trim(to_jsonb(t)->>'shift'), ''), nullif(trim(t.custom_data->>'shift'), '')) is not null$$),
  (216, 'Vendas', 'Modalidade só no custom_data', 'sales', 'custom_data',
        $$nullif(trim(to_jsonb(t)->>'modality'), '') is null and nullif(trim(t.custom_data->>'modality'), '') is not null$$),
  (217, 'Vendas', 'FDI só no custom_data ou em colunas antigas', 'sales', 'custom_data',
        $$nullif(trim(to_jsonb(t)->>'fdi'), '') is null and coalesce(nullif(trim(t.custom_data->>'fdi'), ''), nullif(trim(t.custom_data->>'fdi_channel'), ''), nullif(trim(t.custom_data->>'channel'), ''), nullif(trim(t.custom_data->>'canal'), ''), nullif(trim(to_jsonb(t)->>'fdi_channel'), ''), nullif(trim(to_jsonb(t)->>'channel'), ''), nullif(trim(to_jsonb(t)->>'canal'), '')) is not null$$),
  (218, 'Vendas', 'Consultor (id) só no custom_data', 'sales', 'custom_data',
        $$nullif(trim(to_jsonb(t)->>'seller_id'), '') is null and nullif(trim(to_jsonb(t)->>'collaborator_id'), '') is null and coalesce(nullif(trim(t.custom_data->>'seller_id'), ''), nullif(trim(t.custom_data->>'collaborator_id'), '')) is not null$$),
  (219, 'Vendas', 'Consultor (nome) só no custom_data ou em colunas antigas', 'sales', 'custom_data',
        $$nullif(trim(to_jsonb(t)->>'seller_name'), '') is null and nullif(trim(to_jsonb(t)->>'collaborator_name'), '') is null and coalesce(nullif(trim(t.custom_data->>'seller_name'), ''), nullif(trim(t.custom_data->>'collaborator_name'), ''), nullif(trim(to_jsonb(t)->>'user_name'), ''), nullif(trim(to_jsonb(t)->>'created_by_name'), '')) is not null$$),
  (220, 'Vendas', 'Venda sem data da venda (o site usa a data de criação)', 'sales', 'custom_data',
        $$nullif(trim(to_jsonb(t)->>'sale_date'), '') is null and nullif(trim(t.custom_data->>'sale_date'), '') is null$$),
  (221, 'Vendas', 'Vendas com campaign_id preenchido (tabela campaigns)', 'sales', 'custom_data',
        $$nullif(trim(to_jsonb(t)->>'campaign_id'), '') is not null$$),
  (301, 'Planejamento', 'Tarefas com tags gravadas como texto (não lista)', 'tarefas', 'id',
        $$jsonb_typeof(to_jsonb(t)->'tags') is distinct from 'array'$$),
  (302, 'Planejamento', 'Tarefas com chaves antigas em campos_customizados (customFields, customFieldValues, user_submissions)', 'tarefas', 'id',
        $$coalesce((to_jsonb(t)->'campos_customizados') ?| array['customFields', 'customFieldValues', 'user_submissions'], false)$$),
  (303, 'Planejamento', 'Tarefas com responsável que não é id nem e-mail de ninguém da equipe (o site tenta pelo nome)', 'tarefas', 'id',
        $$exists (
            select 1
            from (
              select to_jsonb(t)->>'responsavel_id' as v
              union all
              select jsonb_array_elements_text(case when jsonb_typeof((to_jsonb(t)->'campos_customizados')->'assigneeIds') = 'array'
                                                    then (to_jsonb(t)->'campos_customizados')->'assigneeIds' else '[]'::jsonb end)
            ) x
            where nullif(trim(x.v), '') is not null
              and x.v not in (select p.id::text from public.profiles p)
              and lower(trim(x.v)) not in (select lower(p.email) from public.profiles p where p.email is not null)
          )$$)
),
contagens as (
  select c.ordem, c.grupo, c.item,
    case
      when to_regclass('public.' || c.tabela) is null then null
      when not exists (select 1 from cols where cols.tabela = c.tabela and cols.coluna = c.coluna) then null
      else (xpath('/row/n/text()',
              query_to_xml(format('select count(*) as n from public.%I t where %s', c.tabela, c.condicao), false, true, '')
           ))[1]::text::bigint
    end as quantidade,
    case
      when to_regclass('public.' || c.tabela) is null then 'tabela não existe'
      when not exists (select 1 from cols where cols.tabela = c.tabela and cols.coluna = c.coluna) then 'coluna não existe'
      else ''
    end as detalhe
  from checagens c
),

-- Colunas com nome alternativo que o código ainda procura
alternativas(ordem, grupo, item, tabela, nomes) as (
  values
  (304, 'Planejamento', 'Colunas com nome alternativo em tarefas', 'tarefas',
        array['title', 'description', 'priority', 'recurrence', 'assigned_to', 'assignedTo', 'assignees', 'assigned_to_ids',
              'responsaveis_ids', 'start_date', 'startDate', 'end_date', 'endDate', 'scheduled_date', 'scheduledDate',
              'custom_fields', 'valores_customizados', 'comments', 'user_submissions', 'userSubmissions',
              'submissoes_usuarios', 'completed_by_admin', 'completedByAdmin', 'finalizada_por_admin',
              'recurrence_days', 'recurrenceDays', 'dias_recorrencia', 'categoria']),
  (401, 'Tags', 'Colunas com nome alternativo em tags_bucket', 'tags_bucket',
        array['name', 'titulo', 'tag', 'cor', 'tag_color', 'descricao', 'bucket', 'createdAt'])
),
alternativas_existentes as (
  select a.ordem, a.grupo, a.item,
    count(cols.coluna)::bigint as quantidade,
    coalesce(string_agg(cols.coluna, ', ' order by cols.coluna), '') as detalhe
  from alternativas a
  left join cols on cols.tabela = a.tabela and cols.coluna = any (a.nomes)
  group by a.ordem, a.grupo, a.item
),

-- Colunas que o site atual precisa (se faltar, o site grava no formato antigo)
precisa(ordem, grupo, item, tabela, coluna) as (
  values
  (104, 'Metas', 'Coluna goals.target_bu_presencial', 'goals', 'target_bu_presencial'),
  (105, 'Metas', 'Coluna goals.target_bu_digital', 'goals', 'target_bu_digital'),
  (106, 'Metas', 'Coluna goals.ajuste_manual', 'goals', 'ajuste_manual')
),
precisa_status as (
  select p.ordem, p.grupo, p.item,
    case when exists (select 1 from cols where cols.tabela = p.tabela and cols.coluna = p.coluna) then 0 else 1 end::bigint as quantidade,
    case when exists (select 1 from cols where cols.tabela = p.tabela and cols.coluna = p.coluna) then 'existe' else 'FALTA' end as detalhe
  from precisa p
),

-- SQL legado: tabelas e funções antigas que ainda existem
objetos(ordem, item, nome, tipo) as (
  values
  (501, 'Tabela goal_daily_inbox (Funil antigo, passo 10)', 'public.goal_daily_inbox', 'tabela'),
  (502, 'Tabela official_goal_snapshots (Home antiga, passo 13)', 'public.official_goal_snapshots', 'tabela'),
  (503, 'Tabela academic_period_deadlines (trocada por academic_periods)', 'public.academic_period_deadlines', 'tabela'),
  (504, 'Tabela campaigns', 'public.campaigns', 'tabela'),
  (505, 'Função ingest_funil_captacao (passo 12, Funil antigo)', 'ingest_funil_captacao', 'funcao'),
  (506, 'Função ingest_unit_ranking (passo 12, em uso)', 'ingest_unit_ranking', 'funcao')
),
objetos_status as (
  select o.ordem, 'SQL legado'::text as grupo, o.item,
    case
      when o.tipo = 'tabela' and to_regclass(o.nome) is not null
        then (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %s', o.nome), false, true, '')))[1]::text::bigint
      when o.tipo = 'funcao' and exists (select 1 from pg_proc pr join pg_namespace ns on ns.oid = pr.pronamespace
                                         where ns.nspname = 'public' and pr.proname = o.nome)
        then 1::bigint
      else null
    end as quantidade,
    case
      when o.tipo = 'tabela' and to_regclass(o.nome) is not null then 'existe (quantidade = linhas)'
      when o.tipo = 'funcao' and exists (select 1 from pg_proc pr join pg_namespace ns on ns.oid = pr.pronamespace
                                         where ns.nspname = 'public' and pr.proname = o.nome)
        then 'existe'
      else 'não existe'
    end as detalhe
  from objetos o
),

-- Informativo: regras de profiles (o schema.sql tem uma versão antiga)
regras_profiles as (
  select 601 as ordem, 'SQL legado'::text as grupo,
    'Regras (check) de profiles no banco'::text as item,
    null::bigint as quantidade,
    coalesce(string_agg(conname || ': ' || pg_get_constraintdef(oid), ' | ' order by conname), 'nenhuma') as detalhe
  from pg_constraint
  where conrelid = to_regclass('public.profiles') and contype = 'c'
),

-- Informativo: chaves usadas em campos_customizados das tarefas
chaves_tarefas as (
  select 305 as ordem, 'Planejamento'::text as grupo,
    'Chaves usadas em campos_customizados (tarefas com cada uma)'::text as item,
    null::bigint as quantidade,
    coalesce(string_agg(k || ': ' || n, ', ' order by k), '') as detalhe
  from (
    select k, count(*) as n
    from public.tarefas t, jsonb_object_keys(case when jsonb_typeof(t.campos_customizados) = 'object'
                                                  then t.campos_customizados else '{}'::jsonb end) k
    group by k
  ) s
)

select grupo, item, quantidade, detalhe
from (
  select * from contagens
  union all select * from alternativas_existentes
  union all select * from precisa_status
  union all select * from objetos_status
  union all select * from regras_profiles
  union all select * from chaves_tarefas
) r
order by ordem;
