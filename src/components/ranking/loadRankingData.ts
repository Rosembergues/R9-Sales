import { supabase } from '../../lib/supabase';
import { allRows } from '../../lib/supabasePages';
import { normalizeRemoteSale } from '../../lib/salesMapper';
import type { DatabaseGoalRecord, RemoteSaleRow, Sale, UserGoalData } from '../../types';
import { parseGoalData } from './rankingUtils';

/** Metas e vendas de um período do Ranking (semana ou mês), direto do banco. */
export interface RankingData {
  /** Meta de cada consultor no período (user_id → meta). */
  goals: Record<string, UserGoalData>;
  /** Vendas que podem cair no período; a tela filtra pela data da venda. */
  sales: Sale[];
}

/**
 * Lê as metas e as vendas do período, todas as páginas (o Supabase devolve no máximo
 * 1000 linhas por consulta). Usado pelo Ranking e pelo Rank de boletos do Relatório Semanal.
 * Falha de leitura vira erro: nunca devolve um resultado parcial.
 */
export async function loadRankingData(
  range: { start: Date; end: Date; startIso: string; endIso: string },
  goalType: 'week' | 'month',
): Promise<RankingData> {
  // Margem de 24h para o fuso; o filtro exato é feito pela data da venda na tela.
  const qStart = new Date(range.start.getTime() - 86400000).toISOString();
  const qEnd = new Date(range.end.getTime() + 86400000).toISOString();

  const [goalRows, saleRows] = await Promise.all([
    allRows<DatabaseGoalRecord>((from, to) =>
      supabase
        .from('goals')
        .select('*')
        .eq('type', goalType)
        .gte('reference_start', range.startIso)
        .lte('reference_start', range.endIso)
        .order('id')
        .range(from, to),
    ),
    allRows<RemoteSaleRow>((from, to) =>
      supabase
        .from('sales')
        .select('*')
        .or(`and(sale_date.gte.${qStart},sale_date.lte.${qEnd}),and(created_at.gte.${qStart},created_at.lte.${qEnd})`)
        .order('id')
        .range(from, to),
    ),
  ]);

  const goals: Record<string, UserGoalData> = {};
  for (const g of goalRows) if (g.user_id) goals[g.user_id] = parseGoalData(g);
  return { goals, sales: saleRows.map(normalizeRemoteSale) };
}
