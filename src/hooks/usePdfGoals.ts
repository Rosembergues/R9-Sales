import { supabase } from '../lib/supabase';
import { allRows, cachedLoader, useCachedLoader } from '../lib/supabasePages';
import type { FunnelSnapshot } from '../lib/funnel';
import type { GoalDailyPoint } from '../lib/goalProgress';

interface PdfGoals {
  points: GoalDailyPoint[];
  lastImportAt: string | null;
  hasImports: boolean;
}

type MfinRow = Pick<FunnelSnapshot, 'academic_period' | 'goal_group' | 'reference_date' | 'aa' | 'meta' | 'atual' | 'meta_final'> & {
  updated_at: string;
};

/**
 * M.FIN dos PDFs da importação diária do Power BI, usado nos quadros oficiais
 * da Home. Vem de official_funnel_snapshots (etapa mfin), a mesma tabela do
 * Desempenho, do Bom Dia e do Relatório Semanal, então as telas não divergem.
 * O PDF traz o acumulado até a data; aqui vira o valor de cada dia (diferença
 * para o dia anterior) para usar as mesmas contas das metas do Excel (useExcelGoals).
 */
const loader = cachedLoader(fetchSnapshots);
const EMPTY: PdfGoals = { points: [], lastImportAt: null, hasImports: false };

export const usePdfGoals = () => useCachedLoader(loader, EMPTY, 'Erro ao carregar as metas oficiais.');

const num = (v: number | null): number | null => (v === null ? null : Number(v));

async function fetchSnapshots(): Promise<PdfGoals> {
  const rows = await allRows<MfinRow>((from, to) =>
    supabase
      .from('official_funnel_snapshots')
      .select('academic_period, goal_group, reference_date, aa, meta, atual, meta_final, updated_at')
      .eq('stage', 'mfin')
      .order('academic_period', { ascending: true })
      .order('goal_group', { ascending: true })
      .order('reference_date', { ascending: true })
      .range(from, to)
  );

  const previous = new Map<string, { aa: number; target: number; actual: number }>();
  const points = rows.map(row => {
    const key = `${row.academic_period}|${row.goal_group}`;
    const prior = previous.get(key);
    const aa = num(row.aa);
    const target = num(row.meta);
    const actual = num(row.atual);
    previous.set(key, { aa: aa ?? prior?.aa ?? 0, target: target ?? prior?.target ?? 0, actual: actual ?? prior?.actual ?? 0 });
    return {
      period: row.academic_period,
      group: row.goal_group,
      date: row.reference_date,
      aa: aa === null ? null : aa - (prior?.aa ?? 0),
      target: target === null ? null : target - (prior?.target ?? 0),
      actual: actual === null ? null : actual - (prior?.actual ?? 0),
      cycleTarget: num(row.meta_final),
    };
  });

  return {
    points,
    lastImportAt: rows.reduce<string | null>((latest, row) => !latest || row.updated_at > latest ? row.updated_at : latest, null),
    hasImports: rows.length > 0,
  };
}
