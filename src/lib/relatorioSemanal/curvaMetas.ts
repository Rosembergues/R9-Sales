import { BUS_GRADUACAO, BU_KEYS, modalidadesDaBu, type BuGraduacao } from '../businessUnits';
import { addDaysIso } from '../dates';
import type { Bu, CurvaData, CurvePoint, DayValue } from './types';

/**
 * Curva diária de mat. financeiras de uma modalidade, como a tela "Importar metas" grava
 * (goal_imports + goal_daily_data): o Excel exportado do visual Curva Funil do Power BI,
 * uma linha por dia com AA, META e REALIZADO do dia. A BU é a soma das modalidades.
 */
export interface CurvaExcel {
  /** Nome do arquivo importado. */
  nome: string;
  bu: Bu;
  period: string;
  /** Modalidade, para a tela mostrar. "BU inteira" quando o arquivo é da BU toda. */
  modalidade: string;
  /** goal_group: a mesma modalidade conta uma vez só. */
  chave: string;
  /** Quando foi importado (aaaa-mm-dd). */
  importadoEm: string;
  dias: { date: string; aa: number | null; meta: number | null; real: number | null }[];
}

const BU_CURTA: Record<BuGraduacao, Bu> = { bu_presencial: 'pres', bu_digital: 'dig' };

/** Modalidades e BU inteira de cada BU (composição em businessUnits.ts). */
const GRUPOS: Record<string, { bu: Bu; modalidade: string }> = Object.fromEntries(
  BU_KEYS.flatMap(bu => [
    ...modalidadesDaBu(bu).map(m => [m.group, { bu: BU_CURTA[bu], modalidade: m.nome.toLowerCase() }] as const),
    [BUS_GRADUACAO[bu].grupoDaBuInteira, { bu: BU_CURTA[bu], modalidade: 'BU inteira' }] as const,
  ]),
);

/** goal_groups da graduação que entram na curva das BUs. */
export const GRUPOS_DA_CURVA = Object.keys(GRUPOS);

export interface MetaImportada {
  id: string;
  academic_period: string;
  goal_group: string;
  file_name: string;
  imported_at: string;
}
export interface MetaDiaria {
  import_id: string;
  reference_date: string;
  aa: number | null;
  target: number | null;
  actual: number | null;
}

const n = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Importações de metas (a mais recente de cada período e modalidade) → curvas. */
export function curvasDasMetas(imports: MetaImportada[], diarios: MetaDiaria[]): CurvaExcel[] {
  const porImport = new Map<string, MetaDiaria[]>();
  for (const d of diarios) porImport.set(d.import_id, [...(porImport.get(d.import_id) ?? []), d]);
  const out: CurvaExcel[] = [];
  for (const i of imports) {
    const g = GRUPOS[i.goal_group];
    const linhas = porImport.get(i.id);
    if (!g || !linhas?.length) continue;
    out.push({
      nome: i.file_name,
      bu: g.bu,
      period: i.academic_period,
      modalidade: g.modalidade,
      chave: `${g.bu}|${i.academic_period}|${i.goal_group}`,
      importadoEm: i.imported_at.slice(0, 10),
      dias: linhas
        .map((d) => ({ date: d.reference_date.slice(0, 10), aa: n(d.aa), meta: n(d.target), real: n(d.actual) }))
        .sort((a, b) => a.date.localeCompare(b.date)),
    });
  }
  return out;
}

/** Arquivos que valem para a BU/período: sem repetir filtro; o da BU inteira, se houver, sozinho. */
export function arquivosDaBu(arquivos: CurvaExcel[], bu: Bu, period: string): CurvaExcel[] {
  const daBu = arquivos.filter((a) => a.bu === bu && a.period === period);
  const inteira = daBu.find((a) => a.modalidade === 'BU inteira');
  if (inteira) return [inteira];
  const porChave = new Map<string, CurvaExcel>();
  for (const a of daBu) porChave.set(a.chave, a);
  return [...porChave.values()];
}

/** Último dia antes da reunião com venda em algum Excel: até ele o Power BI já fechou os dias. */
export function corteDoExcel(arquivos: CurvaExcel[], dataIsoReuniao: string): string {
  let corte = '';
  for (const a of arquivos) for (const d of a.dias) if ((d.real ?? 0) > 0 && d.date < dataIsoReuniao && d.date > corte) corte = d.date;
  return corte;
}

/**
 * Curva da BU a partir dos Excel (soma das modalidades).
 * - Diária: ANTERIOR e META de todos os dias; REALIZADO só antes da reunião e até o
 *   último dia com venda em algum dos Excel (`corte`; depois dele o Power BI ainda não tem o dia).
 * - Acumulada: do 1º dia com meta ou realizado até a data limite do período
 *   (ou o último dia com meta); realizado até o último dia com dado.
 */
export function curvaDoExcel(
  arquivos: CurvaExcel[],
  dataIsoReuniao: string,
  closing: string | undefined,
  corte = corteDoExcel(arquivos, dataIsoReuniao),
): Omit<CurvaData, 'acad'> | null {
  if (!arquivos.length) return null;
  const soma = new Map<string, { aa: number; meta: number; real: number }>();
  const ultimoReal = corte;
  let ultimaMeta = '';
  let inicio = '';
  for (const a of arquivos) {
    for (const d of a.dias) {
      const s = soma.get(d.date) ?? { aa: 0, meta: 0, real: 0 };
      s.aa += d.aa ?? 0;
      s.meta += d.meta ?? 0;
      s.real += d.real ?? 0;
      soma.set(d.date, s);
      if ((d.meta ?? 0) > 0 && d.date > ultimaMeta) ultimaMeta = d.date;
      if (((d.meta ?? 0) > 0 || (d.real ?? 0) > 0) && (!inicio || d.date < inicio)) inicio = d.date;
    }
  }
  if (!inicio) return null;
  const fim = closing && closing > inicio ? closing : ultimaMeta || ultimoReal;
  const vazio = { aa: 0, meta: 0, real: 0 };

  const diaria = { aa: [] as DayValue[], meta: [] as DayValue[], realizado: [] as DayValue[] };
  const acumulada = { aa: [] as CurvePoint[], meta: [] as CurvePoint[], realizado: [] as CurvePoint[] };
  const primeiro = [...soma.keys()].sort()[0];
  const ultimo = [...soma.keys()].sort().at(-1)!;
  const largura = Math.max(1, Math.round((Date.parse(fim) - Date.parse(inicio)) / 86400000));
  let cum = { aa: 0, meta: 0, real: 0 };
  for (let dia = primeiro, i = 0; dia <= (ultimo > fim ? ultimo : fim) && i < 2000; dia = addDaysIso(dia, 1), i++) {
    const s = soma.get(dia) ?? vazio;
    cum = { aa: cum.aa + s.aa, meta: cum.meta + s.meta, real: cum.real + s.real };
    if (dia >= primeiro && dia <= ultimo) {
      diaria.aa.push({ date: dia, value: Math.round(s.aa) });
      diaria.meta.push({ date: dia, value: Math.round(s.meta) });
      if (ultimoReal && dia <= ultimoReal) diaria.realizado.push({ date: dia, value: Math.round(s.real) });
    }
    if (dia < inicio || dia > fim) continue;
    const t = Math.round((Date.parse(dia) - Date.parse(inicio)) / 86400000) / largura;
    acumulada.aa.push({ t, value: cum.aa });
    acumulada.meta.push({ t, value: cum.meta });
    if (ultimoReal && dia <= ultimoReal) acumulada.realizado.push({ t, value: cum.real });
  }
  return { diaria, acumulada };
}
