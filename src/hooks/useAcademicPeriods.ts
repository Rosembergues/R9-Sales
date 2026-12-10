import { supabase } from '../lib/supabase';
import { cachedLoader, useCachedLoader } from '../lib/supabasePages';
import {
  AcademicPeriodRow,
  MISSING_TABLE_MESSAGE,
  comparePeriodCodes,
  deadlinesOf,
  isMissingPeriodsTable,
} from '../lib/academicPeriods';

interface AcademicPeriods {
  /** Todos os períodos cadastrados, do mais antigo para o mais novo. */
  periods: AcademicPeriodRow[];
  /** Período → data limite (aaaa-mm-dd). */
  deadlines: Record<string, string>;
}

/** Cadastro de períodos (academic_periods). Uma busca só, usada por todas as telas. */
const loader = cachedLoader(async (): Promise<AcademicPeriods> => {
  const { data, error } = await supabase.from('academic_periods').select('code, closing_date, is_active, created_at, updated_at');
  if (error) throw isMissingPeriodsTable(error) ? new Error(MISSING_TABLE_MESSAGE) : error;
  const periods = ((data ?? []) as AcademicPeriodRow[]).sort((a, b) => comparePeriodCodes(a.code, b.code));
  return { periods, deadlines: deadlinesOf(periods) };
});

/** Leitura fora de tela (ex.: recálculo das metas por peso). */
export const loadAcademicPeriods = loader.load;

/** Depois de mudar um período, a próxima tela busca de novo. */
export const invalidateAcademicPeriods = loader.invalidate;

export const useAcademicPeriods = () =>
  useCachedLoader(loader, { periods: [], deadlines: {} }, 'Erro ao carregar os períodos acadêmicos.');
