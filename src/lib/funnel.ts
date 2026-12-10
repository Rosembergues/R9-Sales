// Página de Desempenho: funil oficial do Power BI (Inscritos, Mat Fin, Mat Acad).
//
// Os snapshots (official_funnel_snapshots) são o ACUMULADO do ciclo na data do
// relatório. Daqui saem:
//   - Últ. 7 dias: atual de hoje − atual de 7 dias atrás (o que entrou na semana);
//   - Meta Dia: a meta planejada para o dia. Mat Fin usa a mesma fonte da
//     "Meta do dia" da home (metas diárias importadas do Excel); Inscritos e
//     Mat Acad, que não estão no Excel, usam o quanto a meta acumulada do
//     Power BI subiu desde o relatório anterior;
//   - Pacing: ritmo necessário por dia até a data limite (o que falta para a
//     meta de fechamento ÷ dias restantes, igual ao "Ritmo nec." da home);
//   - Ritmo real: média por dia dos últimos 7 dias (compara com o Pacing).
import { BUS_GRADUACAO, BU_KEYS, gruposDaBu, gruposDoFunil, modalidadesDaBu } from './businessUnits';
import { addDaysIso, daysBetween } from './dates';

export type FunnelStage = 'insc' | 'mfin' | 'macad';
export const FUNNEL_STAGES: { key: FunnelStage; label: string }[] = [
  { key: 'insc', label: 'Inscritos' },
  { key: 'mfin', label: 'Mat Fin' },
  { key: 'macad', label: 'Mat Acad' },
];

export interface FunnelSnapshot {
  academic_period: string;
  goal_group: string;
  stage: FunnelStage;
  reference_date: string;
  aa: number | null;
  meta: number | null;
  atual: number | null;
  aa_final: number | null;
  meta_final: number | null;
}

export interface FunnelUnit {
  key: string;
  label: string;
  /** goal_groups gravados pelos PDFs da importação diária. */
  groups: string[];
  /**
   * goal_groups das metas do Excel (tela Importar Metas), quando diferem dos PDFs.
   * O PDF da BU Digital já vem inteiro (EAD + Flex) como graduacao_ead; no Excel,
   * graduacao_ead é só o EAD e o Flex vem em graduacao_dlex.
   */
  excelGroups?: string[];
  /** Soma de várias modalidades (BU). */
  isBu?: boolean;
}

/**
 * Cada BU (composição em businessUnits.ts) seguida das suas modalidades. Quando o funil da
 * BU vem num PDF só (BU Digital), as modalidades não têm funil próprio e não aparecem.
 */
export const FUNNEL_UNITS: FunnelUnit[] = [
  ...BU_KEYS.flatMap((bu): FunnelUnit[] => {
    const funil = gruposDoFunil(bu);
    const excel = gruposDaBu(bu);
    const unidade: FunnelUnit = {
      key: bu,
      label: BUS_GRADUACAO[bu].nome,
      groups: funil,
      ...(excel.join() !== funil.join() ? { excelGroups: excel } : {}),
      isBu: true,
    };
    if (BUS_GRADUACAO[bu].funilInteiroEm) return [unidade];
    return [unidade, ...modalidadesDaBu(bu).map(m => ({ key: m.group, label: m.nome, groups: [m.group] }))];
  }),
  { key: 'tecnico_presencial', label: 'Técnico', groups: ['tecnico_presencial'] },
];

export interface StageRow {
  stage: FunnelStage;
  label: string;
  aa: number;
  meta: number;
  atual: number;
  /** Entrou nos últimos 7 dias; null sem snapshot de 7+ dias atrás. */
  last7: number | null;
  /** Data do snapshot usado como D-7. */
  baseDate: string | null;
  aaFinal: number | null;
  metaFinal: number | null;
  /** Meta planejada para o dia. */
  metaDia: number | null;
  /** De onde veio a Meta Dia. */
  metaDiaSource: 'excel' | 'powerbi' | null;
  /** Necessário por dia até a data limite (0 se a meta já foi batida). */
  pacing: number | null;
  /** Feito por dia, em média, nos últimos 7 dias. */
  realPerDay: number | null;
}

/** Meta diária importada (Excel), no formato de useExcelGoals. */
export interface DailyTargetPoint {
  period: string;
  group: string;
  date: string;
  target: number | null;
}

export interface UnitView {
  unit: FunnelUnit;
  period: string | null;
  date: string | null;
  remainingDays: number | null;
  rows: StageRow[];
}


/** Dias da data do relatório até a data limite (igual ao "Ritmo nec." da home). */
export const remainingDaysUntil = (date: string, closing: string | null | undefined) =>
  closing ? Math.max(0, daysBetween(date, closing)) : null;

const n = (v: number | null | undefined) => (v === null || v === undefined ? 0 : Number(v));
const sumOrNull = (vals: (number | null | undefined)[]) =>
  vals.some(v => v === null || v === undefined) ? null : vals.reduce<number>((s, v) => s + Number(v), 0);

/** Período mais recente (pela data do relatório) que tenha dados para as modalidades. */
export function latestPeriod(snaps: FunnelSnapshot[], groups: string[], upTo: string): string | null {
  let best: FunnelSnapshot | null = null;
  for (const s of snaps) {
    if (!groups.includes(s.goal_group) || s.reference_date > upTo) continue;
    if (!best || s.reference_date > best.reference_date || (s.reference_date === best.reference_date && s.academic_period > best.academic_period)) best = s;
  }
  return best?.academic_period ?? null;
}

/**
 * Monta a visão de uma unidade (modalidade ou BU) na data `upTo` (ou na última
 * anterior a ela com dado). `deadlines` = data limite por período.
 */
export function buildUnitView(
  snaps: FunnelSnapshot[],
  unit: FunnelUnit,
  upTo: string,
  deadlines: Record<string, string>,
  dailyTargets: DailyTargetPoint[] = [],
): UnitView {
  const period = latestPeriod(snaps, unit.groups, upTo);
  const mine = snaps.filter(s => s.academic_period === period && unit.groups.includes(s.goal_group) && s.reference_date <= upTo);
  const date = mine.reduce<string | null>((d, s) => (!d || s.reference_date > d ? s.reference_date : d), null);
  const remainingDays = date && period ? remainingDaysUntil(date, deadlines[period]) : null;

  // Para cada modalidade: o snapshot mais recente de cada etapa e o de D-7 (o mais recente até data−7).
  const latestOf = (group: string, stage: FunnelStage, until: string) =>
    mine
      .filter(s => s.goal_group === group && s.stage === stage && s.reference_date <= until)
      .reduce<FunnelSnapshot | null>((b, s) => (!b || s.reference_date > b.reference_date ? s : b), null);

  const rows: StageRow[] = [];
  if (!date) return { unit, period, date, remainingDays, rows };
  const d7 = addDaysIso(date, -7);

  for (const { key, label } of FUNNEL_STAGES) {
    const now = unit.groups.map(g => latestOf(g, key, date)).filter((s): s is FunnelSnapshot => s !== null);
    if (!now.length) continue;
    const before = unit.groups.map(g => latestOf(g, key, d7));
    const presentGroups = now.map(s => s.goal_group);
    const beforeOfPresent = before.filter((_, i) => presentGroups.includes(unit.groups[i]));

    const aa = now.reduce((t, s) => t + n(s.aa), 0);
    const meta = now.reduce((t, s) => t + n(s.meta), 0);
    const atual = now.reduce((t, s) => t + n(s.atual), 0);
    const atualBefore = beforeOfPresent.some(s => s === null) ? null : beforeOfPresent.reduce((t, s) => t + n(s!.atual), 0);
    const last7 = atualBefore === null ? null : atual - atualBefore;
    const baseDate = beforeOfPresent.reduce<string | null>((d, s) => (s && (!d || s.reference_date < d) ? s.reference_date : d), null);
    const aaFinal = sumOrNull(now.map(s => s.aa_final));
    const metaFinal = sumOrNull(now.map(s => s.meta_final));

    let pacing: number | null = null;
    if (metaFinal !== null && remainingDays !== null) {
      const falta = Math.max(0, metaFinal - atual);
      pacing = remainingDays > 0 ? falta / remainingDays : falta > 0 ? null : 0;
    }
    const realPerDay = last7 !== null && baseDate ? last7 / Math.max(1, daysBetween(baseDate, date)) : null;

    let metaDia: number | null = null;
    let metaDiaSource: StageRow['metaDiaSource'] = null;
    const excel = key === 'mfin' ? excelTargetFor(dailyTargets, unit.excelGroups ?? unit.groups, period, date) : null;
    if (excel !== null) {
      metaDia = excel;
      metaDiaSource = 'excel';
    } else {
      // Subida da meta acumulada desde o relatório anterior, por dia.
      const prev = unit.groups.map(g =>
        mine
          .filter(s => s.goal_group === g && s.stage === key && s.reference_date < date)
          .reduce<FunnelSnapshot | null>((b, s) => (!b || s.reference_date > b.reference_date ? s : b), null));
      const prevOfPresent = prev.filter((_, i) => presentGroups.includes(unit.groups[i]));
      if (prevOfPresent.every(s => s !== null)) {
        metaDia = now.reduce((t, s, i) => {
          const p = prevOfPresent[i]!;
          return t + (n(s.meta) - n(p.meta)) / Math.max(1, daysBetween(p.reference_date, date));
        }, 0);
        metaDia = Math.max(0, metaDia);
        metaDiaSource = 'powerbi';
      }
    }

    rows.push({ stage: key, label, aa, meta, atual, last7, baseDate, aaFinal, metaFinal, metaDia, metaDiaSource, pacing, realPerDay });
  }
  return { unit, period, date, remainingDays, rows };
}

/**
 * Meta do dia no Excel importado (mesma fonte da "Meta do dia" da home), somada
 * nas modalidades da unidade. Prefere o período mostrado; se ele não tiver meta
 * no Excel, usa qualquer período. null quando o Excel não tem meta nesse dia.
 */
function excelTargetFor(points: DailyTargetPoint[], groups: string[], period: string | null, date: string): number | null {
  const ofDay = points.filter(p => p.date === date && groups.includes(p.group) && p.target !== null);
  const samePeriod = ofDay.filter(p => p.period === period);
  const use = samePeriod.length ? samePeriod : ofDay;
  return use.length ? use.reduce((t, p) => t + Number(p.target), 0) : null;
}
