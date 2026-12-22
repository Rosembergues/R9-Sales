# Banco de dados (Supabase)

Todos os scripts são rodados no Supabase em **SQL Editor → colar o arquivo inteiro → Run**.
Todos podem ser rodados mais de uma vez sem estragar nada, exceto quando o próprio arquivo avisa.

## Montar um banco do zero (na ordem)

| # | Arquivo | O que faz |
|---|---------|-----------|
| 1 | `schema.sql` | Tabelas principais (perfis, metas, importações de metas, vendas, mensagens, tarefas, tags) com RLS e gatilhos. **Só para banco novo:** no banco em produção ele falha e traria de volta proteções antigas. |
| 2 | `vendas-ajustes.sql` | Colunas de vendas que o app grava, regra "consultor lança para colega" e correções de vendas antigas. |
| 3 | `vendas-duplicadas.sql` | Lista vendas com a mesma oportunidade e cria o índice que impede duplicar. Pode pedir para resolver duplicadas antes. |
| 4 | `comparador-precos.sql` | Tabelas do Comparador de Preços (importações, cursos, limite de ofensividade). |
| 5 | `acesso-autorizacao.sql` | Cadastro só com @estacio.br/@yduqs.com.br, aprovação por admin e a trava "somente usuários autorizados" em **todas** as tabelas existentes. |
| 6 | `tarefas-modelo.sql` | Planejamento: cadastro de tarefas × execuções, gerador de execuções e regras de quem edita. |
| 7 | `metas-pesos.sql` | Peso de cada consultor por BU e marcação de ajuste manual nas metas. |
| 8 | `equipe-protecoes.sql` | Só admin muda função; ninguém se bloqueia; o último admin não pode ser removido. |
| 9 | `vendas-completas.sql` | Recusa venda nova incompleta e mostra quantas vendas antigas estão incompletas. |
| 10 | `automacao-funil-captacao.sql` | **Legado** (sem uso desde 09/12/2026): caixa de entrada antiga (`goal_daily_inbox`) do Funil de Captação. Fica na ordem porque o passo 12 a referencia. |
| 11 | `automacao-ranking-unidades.sql` | Caixa de entrada (`unit_ranking_inbox`) e tabela `unit_ranking_daily` com a posição do R9-Taquara e o total do mercado, gravados pela importação diária a partir do relatório "Ranking Unidades". Uma linha por dia, BU e período (o período entrou na chave em 09/12/2026: se instalou antes, rode de novo). |
| 12 | `automacao-token-importacao.sql` | Acesso restrito da importação diária (script Python): tokens guardados só como hash e as funções `ingest_funil_captacao` / `ingest_unit_ranking`, que só gravam nas caixas de entrada. |
| 13 | `separacao-metas-automacao.sql` | **Legado** (sem uso desde 09/12/2026): `official_goal_snapshots`, que a Home lia antes de passar para `official_funnel_snapshots` (passo 17). Num banco novo pode pular. |
| 14 | `equipe-remover-bloqueado.sql` | Ao bloquear ou excluir alguém, tira a pessoa de todas as tarefas do Planejamento (cadastro e execuções) e limpa quem já está bloqueado. Rode depois do passo 6. |
| 15 | `consulta-precos-cursos.sql` | Consulta de Preços de Cursos: tabelas de preço enviadas (planilha TD já lida, em jsonb) e o modelo do texto para o candidato. Autenticados leem; só admin grava. Se `acesso-autorizacao.sql` já rodou, também aplica a trava de autorizados. |
| 16 | `bot-whatsapp.sql` | Função `bot_course_price_data()` que entrega ao bot de WhatsApp só a tabela de preços ativa e o modelo do texto. Rode depois do passo 15. |
| 17 | `desempenho-funil.sql` | Etapas do funil por dia (`official_funnel_snapshots`: INSC, M.FIN, M.ACAD), a única gravação do funil, e a antiga tabela de data limite (`academic_period_deadlines`, substituída no passo 22). Quadros oficiais da Home, Desempenho, Bom Dia e Relatório Semanal. Depois do passo 12. |
| 18 | `relatorio-semanal-sistema.sql` | Etapa FIN. DOC do técnico e as tabelas inteiras dos relatórios (`bi_report_details`: ranking de unidades e cursos do técnico) para o Relatório Semanal. Depois do passo 17. |
| 19 | `login-avisos.sql` | **Não rodar mais.** Revelava a qualquer visitante se um e-mail tem conta; o passo 31 remove essa função e o login mostra um aviso único. |
| 20 | `tarefas-salvar-envios.sql` | Função `update_task_with_submissions` usada ao salvar uma tarefa do Planejamento. Depois do passo 6. |
| 21 | `vendas-consultor-bloqueado.sql` | Venda nova não pode ir para consultor bloqueado ou aguardando autorização. |
| 22 | `periodos-academicos.sql` | Cadastro de períodos acadêmicos (`academic_periods`: código, data limite, em captação/encerrado), editado em Configurações → Períodos Acadêmicos. Copia as datas de `academic_period_deadlines` (que deixa de ser usada), cadastra os períodos que já têm dados e liga o gatilho que cadastra sozinho período novo das importações. Depois do passo 17. |
| 23 | `coordenacao-cursos.sql` | Cursos da Coordenação (`coordenacao_cursos`: curso, coordenador, meta de fechamento, ordem), `app_settings` (configurações gerais; hoje, o crescimento da Meta Dia) e a função `salvar_cursos_coordenacao`. Já vem com os 18 cursos que estavam no código. |
| 24 | `textos-e-parcela-leve.sql` | Valor da Parcela Leve (`course_price_settings.parcela_leve_entrada`, padrão R$ 79) também para o bot: nova versão de `bot_course_price_data()`. Os textos editáveis do Fechamento Diário e do Bom Dia usam `app_settings` e não precisam de tabela nova. Depois dos passos 16 e 23. |
| 25 | `tarefas-prioridades.sql` | Prioridades das tarefas (`tarefas_prioridades`: nome, cor, ordem, padrão), editadas em Configurações → Prioridades das Tarefas, e a função `salvar_prioridades_tarefas` (renomear leva as tarefas junto; remover passa para a padrão). Já vem com Urgente, Alta (padrão), Média e Baixa. Depois do passo 6. |
| 26 | `promessas-pagamento.sql` | Promessas de Pagamento (`payment_promises`): candidatos que ficaram de pagar, com o dia prometido, em Vendas → Promessas de Pagamento. Convertida em venda, guarda o id da venda. Todos os autorizados veem e convertem em venda (`converter_promessa_pagamento`); editar, desistir e excluir: o consultor, quem cadastrou ou admin. Depois do passo 5. |
| 27 | `bot-unidades.sql` | Bot de WhatsApp das unidades da área (segundo número): coluna `course_price_tables.area_offers` (todas as unidades da lista de `src/lib/priceUnits.ts`; `offers` continua só com Taquara) e a função `bot_course_price_data_area()`. Depois dos passos 16 e 24. |
| 28 | `duracao-cursos.sql` | Lista de duração dos cursos (`course_price_settings.course_durations`) para a Parcela Leve quando a TD vem sem a coluna DURACAO. Carga inicial: só a duração da TD.03 de 10/12/2026. Toda TD publicada com DURACAO substitui o que trouxer. Depois do passo 15. |
| 29 | `base-contatos.sql` | Menu **Base** (substitui a planilha CLASSIFICADOS do SharePoint): cadastro do candidato (`base_candidatos`), uploads (`base_importacoes`), base do dia com o consultor de cada candidato (`base_dia`), contatos/histórico (`base_contatos`), documentos pendentes do Gap de doc (`base_documentos`) e desistências a lançar no Salesforce (`base_desistencias`). Só admin publica a base (`publicar_base_do_dia`, tudo ou nada); cada consultor grava os seus contatos. Depois dos passos 5 e 26. |
| 30 | `base-configuracoes.sql` | Libera `base_dia` para bases criadas em Configurações → Bases de Contato (a configuração fica em `app_settings.base_definicoes`) e cria `base_backups`: o .zip de cada dia da Base, guardado ao publicar o dia seguinte (só admin). Depois do passo 29. |
| 31 | `seguranca.sql` | Reforço de segurança: tira do visitante sem login a permissão nas tabelas e em quase todas as funções, trava nome/e-mail/meta do próprio cadastro, exige autorização para gerar tarefas e limita as funções do bot. No fim mostra uma conferência em que tudo tem de dar 0. **Sempre o último**: rode de novo depois de qualquer SQL novo. |

Limpezas únicas, só para o banco em produção (não precisam rodar num banco novo):

- `tarefas-modelo-limpeza.sql`: depois da migração das tarefas antigas.
- `limpeza-legado-automacao.sql`: tira o acesso do Power Automate (não usado) e apaga as 2 importações de metas criadas pelo gatilho antigo.
- `aposentar-metas-pdf-antigas.sql`: apaga `goal_daily_inbox`, `official_goal_snapshots` e suas funções, que pararam de receber dados em 09/12/2026. Rode depois de alguns dias com a Home certa; apaga o histórico dessas tabelas.
- `aposentar-tabelas-sem-uso.sql`: apaga `campaigns` (vazia, sem uso) e `academic_period_deadlines` (trocada por `academic_periods`). Confere antes que todo período já foi copiado e, se faltar algum, para sem apagar nada. Depois do passo 22.

Conferência (só leitura, não muda nada):

- `conferir-legado.sql`: conta quantas metas, vendas, tarefas e tags ainda estão em formato antigo e quais tabelas e funções legadas ainda existem. Onde der 0 (ou "coluna não existe"), o código pode deixar de aceitar aquele formato.

> Tabela nova criada depois do passo 5 precisa da sua própria política
> "Somente usuários autorizados" (veja `metas-pesos.sql` como exemplo), ou o passo 5 deve ser rodado de novo.

## Regras que valem para qualquer SQL novo

- **`profiles.id` é texto** no banco em produção. Coluna que aponta para um perfil é `text`, e comparações usam `auth.uid()::text`.
- Comece o arquivo com um cabeçalho dizendo o que ele faz e se pode rodar mais de uma vez.
- Prefira `create ... if not exists`, `drop policy if exists` e `create or replace function` para o script poder ser repetido.
- Rotinas chamadas pelo SQL Editor não têm `auth.uid()` (fica nulo); os gatilhos de proteção deixam essas passar.
- **Segurança:** tabela nova precisa de RLS ligado e da política "Somente usuários autorizados". Função nova não fica mais aberta sozinha: dê `grant execute ... to authenticated` (ou `to anon`, só se for mesmo para visitante, e inclua o nome na lista de `seguranca.sql`).
- Não use canal `broadcast` do Supabase para dados: ele não passa pelas regras do banco. Use `postgres_changes`.
