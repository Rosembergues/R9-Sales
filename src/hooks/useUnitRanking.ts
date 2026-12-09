import { supabase } from '../lib/supabase';
import { cachedLoader, useCachedLoader } from '../lib/supabasePages';
import type { UnitRankingRow } from '../lib/dbTypes';

interface UnitRanking {
  /** Linhas do dia mais recente de cada BU (uma por período; duas na virada de ciclo). */
  rows: UnitRankingRow[];
}

export type UnitRankingState = UnitRanking & { loading: boolean; error: string | null };

const BUS = ['bu_presencial', 'bu_digital'] as const;
const loader = cachedLoader(fetchUnitRanking);
const EMPTY: UnitRanking = { rows: [] };

export const useUnitRanking = (): UnitRankingState => useCachedLoader(loader, EMPTY, 'Erro ao carregar o ranking de unidades.');

async function fetchUnitRanking(): Promise<UnitRanking> {
  // Só o dia mais recente de cada BU: a tabela ganha uma linha por BU, dia e período.
  const results = await Promise.all(
    BUS.map((bu) =>
      supabase
        .from('unit_ranking_daily')
        .select('reference_date, bu, academic_period, our_rank, our_aa, our_meta, our_real, market_aa, market_meta, market_real')
        .eq('bu', bu)
        .order('reference_date', { ascending: false })
        .order('academic_period', { ascending: true })
        .limit(4)
    )
  );

  const rows: UnitRankingRow[] = [];
  for (const { data, error } of results) {
    if (error) throw error;
    const recent = (data || []) as UnitRankingRow[];
    rows.push(...recent.filter(r => r.reference_date === recent[0].reference_date));
  }
  return { rows };
}
