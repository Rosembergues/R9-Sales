import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useSales } from '../../../context/SalesContext';
import { getRealSaleDate } from '../../../lib/salesMapper';
import { toLocalIso, parseLocalIso } from '../../../lib/dates';
import { errorText } from '../../../lib/errors';
import { getRankingOperationTarget, saleMatchesRankingOperation } from '../../ranking/rankingUtils';
import { loadRankingData, type RankingData } from '../../ranking/loadRankingData';
import type { Sale } from '../../../types';
import type { BoletosRanking } from '../../../lib/relatorioSemanal/types';


/**
 * Ranking de boletos (Graduação Total) do mês da data escolhida, com as mesmas regras
 * da tela Ranking → Mensal: data da venda, consultores fora do ranking não entram.
 */
export function useBoletosDoMes(dataIso: string) {
  const { profiles } = useAuth();
  const { sales: contextSales } = useSales();
  const [remote, setRemote] = useState<RankingData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(() => {
    const d = parseLocalIso(dataIso);
    const start = new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
    return { start, end, startIso: toLocalIso(start), endIso: toLocalIso(end) };
  }, [dataIso]);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      setLoading(true);
      setError(null);
      // Sem isto, um erro no mês novo deixaria o ranking do mês anterior entrar no relatório.
      setRemote(null);
      try {
        const data = await loadRankingData(range, 'month');
        if (!cancelado) setRemote(data);
      } catch (err) {
        if (!cancelado) setError(errorText(err, 'Não consegui carregar as vendas do mês.'));
      } finally {
        if (!cancelado) setLoading(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [range]);

  const ranking = useMemo<BoletosRanking | null>(() => {
    if (!remote) return null;
    const porId = new Map<string, Sale>();
    contextSales.forEach((s) => porId.set(s.id, s));
    remote.sales.forEach((s) => porId.set(s.id, s));
    const doMes = [...porId.values()].filter((s) => {
      const d = getRealSaleDate(s);
      return d && d >= range.start && d <= range.end && saleMatchesRankingOperation(s, 'graduacao_total');
    });

    const consultores = profiles
      .filter((p) => p.status !== 'inactive')
      .map((p) => {
        const nome = (p.name || '').trim().toLowerCase();
        const boletos = doMes.filter(
          (s) =>
            s.seller_id === p.id ||
            (s.seller_name || '').trim().toLowerCase() === nome ||
            (s.custom_data?.seller_name || '').trim().toLowerCase() === nome
        ).length;
        // Mesmas regras de meta da tela de Ranking (mensal, Graduação Total).
        const g = remote.goals[p.id];
        let alvoGrad = g?.target_graduacao ?? 0;
        let alvoTotal = g?.target_total ?? alvoGrad + (g?.target_pos ?? 0) + (g?.target_tecnico ?? 0);
        let alvo = getRankingOperationTarget(g, 'graduacao_total');
        if (alvoTotal <= 0 && p.target_monthly && p.target_monthly > 0) {
          alvoTotal = p.target_monthly >= 1000 ? 30 : Math.round(p.target_monthly);
          alvoGrad = alvoTotal;
        }
        if (alvo <= 0 && alvoGrad <= 0 && alvoTotal > 0) alvo = alvoTotal;
        return { nome: p.name, boletos, pct: alvo > 0 ? Math.round((boletos / alvo) * 100) : 0 };
      })
      // Mesma ordem da tela de Ranking: mais boletos primeiro, empate pelo % da meta.
      .sort((a, b) => b.boletos - a.boletos || b.pct - a.pct)
      .map(({ nome, boletos }) => ({ nome, boletos }));
    // Meta coletiva como na tela de Ranking: soma das metas mensais cadastradas.
    const meta = Object.values(remote.goals).reduce((s, g) => s + getRankingOperationTarget(g, 'graduacao_total'), 0);
    return { monthIso: dataIso, consultores, total: doMes.length, meta };
  }, [remote, contextSales, profiles, range, dataIso]);

  return { ranking, loading, error };
}
