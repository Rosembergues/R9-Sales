import { supabase } from '../lib/supabase';
import { latestPerPeriodAndGroup } from '../lib/goalImportService';
import { GoalDailyPoint } from '../lib/goalProgress';
import { allRows, cachedLoader, useCachedLoader } from '../lib/supabasePages';
import type { GoalDailyRow, GoalImportRow } from '../lib/dbTypes';

interface ExcelGoals {
  points: GoalDailyPoint[];
  /** Data/hora da importação mais recente entre as ativas. */
  lastImportAt: string | null;
  hasImports: boolean;
}

/**
 * Metas do Excel do Power BI enviadas na tela "Importar Metas" (goal_imports +
 * goal_daily_data): a importação ativa mais recente de cada (ciclo, modalidade),
 * com todos os dias. Os PDFs da importação diária ficam em usePdfGoals.
 */
const loader = cachedLoader(fetchExcelGoals);
const EMPTY: ExcelGoals = { points: [], lastImportAt: null, hasImports: false };

/** Depois de uma importação nova, a próxima tela busca de novo. */
export const invalidateExcelGoals = loader.invalidate;

export const useExcelGoals = () => useCachedLoader(loader, EMPTY, 'Erro ao carregar as metas importadas.');

async function fetchExcelGoals(): Promise<ExcelGoals> {
  const { data: imports, error } = await supabase
    .from('goal_imports')
    .select('id, academic_period, goal_group, imported_at')
    .eq('status', 'active')
    .order('imported_at', { ascending: false });
  if (error) throw error;

  const latest = latestPerPeriodAndGroup((imports || []) as GoalImportRow[]);
  if (!latest.length) return EMPTY;
  const byId = new Map(latest.map((i) => [i.id, i]));

  const rows = await allRows<GoalDailyRow>((from, to) =>
    supabase
      .from('goal_daily_data')
      .select('id, import_id, reference_date, aa, target, actual')
      .in('import_id', [...byId.keys()])
      .order('reference_date', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to)
  );

  const points: GoalDailyPoint[] = [];
  rows.forEach((r) => {
    const imp = byId.get(r.import_id);
    if (!imp) return;
    points.push({
      period: imp.academic_period,
      group: imp.goal_group,
      date: r.reference_date,
      aa: r.aa === null ? null : Number(r.aa),
      target: r.target === null ? null : Number(r.target),
      actual: r.actual === null ? null : Number(r.actual),
    });
  });

  return { points, lastImportAt: latest[0].imported_at, hasImports: true };
}
