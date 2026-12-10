import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { addDaysIso } from '../../../lib/dates';
import { errorText } from '../../../lib/errors';
import { allRows } from '../../../lib/supabasePages';
import type { ReportDetail, Snapshot } from '../../../lib/relatorioSemanal/fromSystem';
import { latestPerPeriodAndGroup } from '../../../lib/goalImportService';
import { MISSING_TABLE_MESSAGE, isMissingPeriodsTable } from '../../../lib/academicPeriods';
import {
  curvasDasMetas, GRUPOS_DA_CURVA, type CurvaExcel, type MetaDiaria, type MetaImportada,
} from '../../../lib/relatorioSemanal/curvaMetas';

/** Até quantos dias antes da reunião o funil é lido (a curva acumulada começa no 1º dia com dado). */
const DIAS_DE_HISTORICO = 200;

export interface DadosDoSistema {
  snaps: Snapshot[];
  details: ReportDetail[];
  deadlines: Record<string, string>;
  /** Curvas diárias da tela "Importar metas". */
  curvasMetas: CurvaExcel[];
}

const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Curva diária de cada modalidade da graduação gravada pela tela "Importar metas" (a importação ativa mais recente). */
async function curvasImportadas(): Promise<CurvaExcel[]> {
  const { data, error } = await supabase
    .from('goal_imports')
    .select('id, academic_period, goal_group, file_name, imported_at')
    .eq('status', 'active')
    .in('goal_group', GRUPOS_DA_CURVA)
    .order('imported_at', { ascending: false });
  if (error) throw error;
  const imports = latestPerPeriodAndGroup((data ?? []) as MetaImportada[]);
  if (!imports.length) return [];
  const ids = imports.map((i) => i.id);
  const diarios = await allRows<MetaDiaria>((de, ate) =>
    supabase
      .from('goal_daily_data')
      .select('import_id, reference_date, aa, target, actual')
      .in('import_id', ids)
      .order('import_id', { ascending: true })
      .order('reference_date', { ascending: true })
      .range(de, ate)
  );
  return curvasDasMetas(imports, diarios);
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
        const [snaps, details, deadlines, curvasMetas] = await Promise.all([
          allRows<Snapshot>((de, ate) =>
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
          allRows<ReportDetail>((de, ate) =>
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
          supabase.from('academic_periods').select('code, closing_date'),
          curvasImportadas(),
        ]);
        if (deadlines.error) throw isMissingPeriodsTable(deadlines.error) ? new Error(MISSING_TABLE_MESSAGE) : deadlines.error;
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
          deadlines: Object.fromEntries((deadlines.data ?? []).filter((r) => r.closing_date).map((r) => [r.code as string, r.closing_date as string])),
          curvasMetas,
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
