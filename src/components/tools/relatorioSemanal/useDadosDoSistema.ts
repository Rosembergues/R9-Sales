import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { addDaysIso } from '../../../lib/dates';
import { errorText } from '../../../lib/errors';
import type { ReportDetail, Snapshot } from '../../../lib/relatorioSemanal/fromSystem';

/** Até quantos dias antes da reunião o funil é lido (a curva acumulada começa no 1º dia com dado). */
const DIAS_DE_HISTORICO = 200;
const PAGINA = 1000;

export interface DadosDoSistema {
  snaps: Snapshot[];
  details: ReportDetail[];
  deadlines: Record<string, string>;
}

const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Lê em páginas (o Supabase devolve no máximo 1000 linhas por vez). */
async function todasAsLinhas<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await consulta(de, de + PAGINA - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGINA) return out;
  }
}

/** Funil, tabelas inteiras (ranking e cursos do técnico) e datas limite, até a data da reunião. */
export function useDadosDoSistema(dataIso: string) {
  const [dados, setDados] = useState<DadosDoSistema | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const desde = addDaysIso(dataIso, -DIAS_DE_HISTORICO);
        const [snaps, details, deadlines] = await Promise.all([
          todasAsLinhas<Snapshot>((de, ate) =>
            supabase
              .from('official_funnel_snapshots')
              .select('academic_period, goal_group, stage, reference_date, aa, meta, atual, aa_final, meta_final')
              .gte('reference_date', desde)
              .lte('reference_date', dataIso)
              .order('reference_date', { ascending: true })
              .order('goal_group', { ascending: true })
              .order('stage', { ascending: true })
              .range(de, ate)
          ),
          todasAsLinhas<ReportDetail>((de, ate) =>
            supabase
              .from('bi_report_details')
              .select('report, scope, academic_period, reference_date, data')
              .gte('reference_date', addDaysIso(dataIso, -14))
              .lte('reference_date', dataIso)
              .order('reference_date', { ascending: true })
              .order('report', { ascending: true })
              .order('scope', { ascending: true })
              .range(de, ate)
          ).catch((err) => {
            // Tabela ainda não criada: o resto do relatório sai mesmo assim.
            if (/bi_report_details/.test(errorText(err, ''))) return [] as ReportDetail[];
            throw err;
          }),
          supabase.from('academic_period_deadlines').select('academic_period, closing_date'),
        ]);
        if (deadlines.error) throw deadlines.error;
        if (cancelado) return;
        setDados({
          snaps: snaps.map((s) => ({
            ...s,
            aa: numOrNull(s.aa),
            meta: numOrNull(s.meta),
            atual: numOrNull(s.atual),
            aa_final: numOrNull(s.aa_final),
            meta_final: numOrNull(s.meta_final),
          })),
          details,
          deadlines: Object.fromEntries((deadlines.data ?? []).map((r) => [r.academic_period as string, r.closing_date as string])),
        });
      } catch (err) {
        if (!cancelado) setError(errorText(err, 'Não consegui carregar os dados da importação do Power BI.'));
      } finally {
        if (!cancelado) setLoading(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [dataIso]);

  return { dados, loading, error };
}
