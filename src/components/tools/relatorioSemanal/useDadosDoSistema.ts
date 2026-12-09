import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { addDaysIso } from '../../../lib/dates';
import { errorText } from '../../../lib/errors';
import type { ReportDetail, Snapshot } from '../../../lib/relatorioSemanal/fromSystem';
import { latestPerPeriodAndGroup } from '../../../lib/goalImportService';
import {
  curvasDasMetas, GRUPOS_DA_CURVA, type CurvaExcel, type MetaDiaria, type MetaImportada,
} from '../../../lib/relatorioSemanal/curvaMetas';

/** Até quantos dias antes da reunião o funil é lido (a curva acumulada começa no 1º dia com dado). */
const DIAS_DE_HISTORICO = 200;
const PAGINA = 1000;

export interface DadosDoSistema {
  snaps: Snapshot[];
  details: ReportDetail[];
  deadlines: Record<string, string>;
  /** Curvas diárias da tela "Importar metas". */
  curvasMetas: CurvaExcel[];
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
  const diarios = await todasAsLinhas<MetaDiaria>((de, ate) =>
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
          curvasImportadas(),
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
