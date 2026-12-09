import { supabase } from '../lib/supabase';
import { cachedLoader, useCachedLoader } from '../lib/supabasePages';

interface PeriodDeadlines {
  /** Período acadêmico → data limite (aaaa-mm-dd). */
  deadlines: Record<string, string>;
}

/** Data limite de cada período (academic_period_deadlines), cadastrada pelo admin no Desempenho. */
const loader = cachedLoader(async (): Promise<PeriodDeadlines> => {
  const { data, error } = await supabase.from('academic_period_deadlines').select('academic_period, closing_date');
  if (error) throw error;
  return { deadlines: Object.fromEntries((data ?? []).map(r => [r.academic_period as string, r.closing_date as string])) };
});

/** Depois de salvar uma data limite, a próxima tela busca de novo. */
export const invalidatePeriodDeadlines = loader.invalidate;

export const usePeriodDeadlines = () => useCachedLoader(loader, { deadlines: {} }, 'Erro ao carregar as datas limite.');
