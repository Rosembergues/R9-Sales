// Página de Desempenho: funil oficial do Power BI (Inscritos, Mat Fin, Mat Acad).
//
// Os snapshots (official_funnel_snapshots) são o ACUMULADO do ciclo na data do
// relatório. Daqui saem:
//   - Últ. 7 dias: atual de hoje − atual de 7 dias atrás (o que entrou na semana);
//   - Meta Dia: quanto falta para a meta de fechamento ÷ dias até a data limite;
//   - Pacing: projeção no fechamento (atual + ritmo dos últimos 7 dias × dias
//     restantes) comparada com a meta de fechamento.
import { addDaysIso } from './dates';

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
  groups: string[];
  /** Soma de várias modalidades (BU). */
  isBu?: boolean;
}

export const FUNNEL_UNITS: FunnelUnit[] = [
  { key: 'bu_presencial', label: 'BU Presencial', groups: ['graduacao_presencial', 'graduacao_semipresencial', 'graduacao_aovivo'], isBu: true },
  { key: 'graduacao_presencial', label: 'Presencial', groups: ['graduacao_presencial'] },
  { key: 'graduacao_semipresencial', label: 'Semipresencial', groups: ['graduacao_semipresencial'] },
  { key: 'graduacao_aovivo', label: 'Ao Vivo', groups: ['graduacao_aovivo'] },
  { key: 'bu_digital', label: 'BU Digital', groups: ['graduacao_ead'], isBu: true },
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
  /** Necessário por dia até a data limite (0 se a meta já foi batida). */
  metaDia: number | null;
  projection: number | null;
  /** projeção ÷ meta de fechamento, em %. */
  pacing: number | null;
}

export interface UnitView {
  unit: FunnelUnit;
  period: string | null;
  date: string | null;
  remainingDays: number | null;
  rows: StageRow[];
}

const DAY_MS = 86400000;
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)) - Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))) / DAY_MS);

/** Dias até a data limite contando o dia do relatório (que traz os números até a véspera). */
export const remainingDaysUntil = (date: string, closing: string | null | undefined) =>
  closing ? Math.max(0, daysBetween(date, closing) + 1) : null;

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
export function buildUnitView(snaps: FunnelSnapshot[], unit: FunnelUnit, upTo: string, deadlines: Record<string, string>): UnitView {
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
    const beforeOfPresent = before.filter((s, i) => presentGroups.includes(unit.groups[i]));

    const aa = now.reduce((t, s) => t + n(s.aa), 0);
    const meta = now.reduce((t, s) => t + n(s.meta), 0);
    const atual = now.reduce((t, s) => t + n(s.atual), 0);
    const atualBefore = beforeOfPresent.some(s => s === null) ? null : beforeOfPresent.reduce((t, s) => t + n(s!.atual), 0);
    const last7 = atualBefore === null ? null : atual - atualBefore;
    const baseDate = beforeOfPresent.reduce<string | null>((d, s) => (s && (!d || s.reference_date < d) ? s.reference_date : d), null);
    const aaFinal = sumOrNull(now.map(s => s.aa_final));
    const metaFinal = sumOrNull(now.map(s => s.meta_final));

    let metaDia: number | null = null;
    let projection: number | null = null;
    if (metaFinal !== null && remainingDays !== null) {
      const falta = Math.max(0, metaFinal - atual);
      metaDia = remainingDays > 0 ? falta / remainingDays : falta > 0 ? null : 0;
    }
    if (remainingDays !== null && last7 !== null && baseDate) {
      const span = Math.max(1, daysBetween(baseDate, date));
      projection = atual + (last7 / span) * remainingDays;
    }
    const pacing = projection !== null && metaFinal ? (projection / metaFinal) * 100 : null;

    rows.push({ stage: key, label, aa, meta, atual, last7, baseDate, aaFinal, metaFinal, metaDia, projection, pacing });
  }
  return { unit, period, date, remainingDays, rows };
}
