/**
 * Formato das linhas que o app lê do Supabase (ver supabase/schema.sql e scripts).
 *
 * O cliente do Supabase devolve as linhas sem tipo; estes tipos dizem o que cada
 * tela espera encontrar. Colunas que podem faltar em bancos antigos são opcionais.
 */

/** public.goal_imports — uma importação de metas do Power BI. */
export interface GoalImportRow {
  id: string;
  academic_period: string;
  product: string;
  goal_group: string;
  file_name: string;
  imported_by?: string | null;
  status: 'active' | 'replaced' | 'cancelled';
  imported_at: string;
}

/** public.goal_daily_data — um dia de uma importação de metas. */
export interface GoalDailyRow {
  id?: string;
  import_id: string;
  academic_period?: string;
  product?: string;
  goal_group?: string;
  reference_date: string;
  aa: number | null;
  target: number | null;
  actual: number | null;
}

/** public.unit_ranking_daily — posição do R9-Taquara e total do mercado, por BU. */
export interface UnitRankingRow {
  reference_date: string;
  bu: 'bu_presencial' | 'bu_digital';
  academic_period: string | null;
  our_rank: number | null;
  our_aa: number | null;
  our_meta: number | null;
  our_real: number | null;
  market_aa: number | null;
  market_meta: number | null;
  market_real: number | null;
}

/** public.metas_pesos — peso (%) de um consultor numa BU. */
export interface GoalWeightRow {
  user_id: string;
  bu: 'bu_presencial' | 'bu_digital' | 'pos' | 'tecnico';
  percentual: number;
}

/** public.tags_bucket — categoria de tarefa. */
interface TagBucketRow {
  id: string;
  nome: string;
  color?: string | null;
  description?: string | null;
  created_at?: string;
  updated_at?: string;
}

/** public.price_courses — um curso de uma importação do Comparador. */
export interface PriceCourseRow {
  id?: string;
  import_id: string;
  sort_order: number;
  campus: string | null;
  course_code: string | null;
  course_name: string;
  shift: string | null;
  modality: string | null;
  list_price: number | string | null;
  scholarship_label: string | null;
  scholarship_first_pct: number | string | null;
  scholarship_ct_pct: number | string | null;
  price_first: number | string | null;
  price_ct: number | string | null;
  our_price: number | string | null;
  competitors: unknown;
}

// ---------------------------------------------------------------------------
// Planejamento. Registros antigos usam outros nomes de coluna (inglês ou camelCase);
// as funções de leitura aceitam todos, por isso quase tudo é opcional.
// ---------------------------------------------------------------------------

/** Conteúdo do JSON public.tarefas.campos_customizados. */
export interface TaskCustomJson {
  fields?: unknown;
  values?: unknown;
  assigneeIds?: unknown;
  recurrenceDays?: unknown;
  userSubmissions?: unknown;
  completed_by_admin?: boolean;
  completedByAdmin?: boolean;
  finalizada_por_admin?: boolean;
  recurrenceSeriesId?: string;
}

/** public.tarefas — uma execução de tarefa. */
export interface TaskDbRow {
  id: string | number;
  titulo?: string | null;
  descricao?: string | null;
  prioridade?: string | null;
  recorrencia?: string | null;
  bucket?: string | null;
  status?: string | null;
  tags?: string[] | null;
  data_inicio?: string | null;
  data_fim?: string | null;
  data_agendada?: string | null;
  campos_customizados?: TaskCustomJson | unknown[] | null;
  comentarios?: unknown;
  responsavel_id?: string | null;
  modelo_id?: string | null;
  data_prevista?: string | null;
}

/** public.tarefas_modelo — o cadastro de uma tarefa. */
export interface TaskModelDbRow {
  id: string;
  titulo?: string | null;
  descricao?: string | null;
  prioridade?: string | null;
  bucket?: string | null;
  tags?: unknown;
  responsaveis_ids?: unknown;
  campos?: unknown;
  recorrencia?: string | null;
  dias_recorrencia?: unknown;
  data_inicio?: string | null;
  data_fim?: string | null;
  ativa?: boolean | null;
  criado_por?: string | null;
  criado_em?: string;
  atualizado_em?: string;
}

/** public.tags_bucket com os nomes alternativos aceitos na leitura. */
export interface TagDbRow extends Partial<TagBucketRow> {
  id: string;
  /** Colunas antigas que ainda existem em tags_bucket (o site grava em color e nome). */
  cor?: string | null;
  name?: string | null;
}
