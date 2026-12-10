/**
 * Monta o Relatório Semanal com o que a importação diária do Power BI já gravou
 * no banco (scripts/run_daily_import.py), sem subir PDFs:
 *   - official_funnel_snapshots: funil acumulado do ciclo por modalidade e dia
 *     (INSC, M.FIN, M.ACAD e, no técnico, FIN. DOC);
 *   - bi_report_details: tabela inteira do Ranking de Unidades e os cursos do técnico.
 *
 * Datas: o relatório importado no dia D traz o acumulado até D−1. Por isso o
 * valor de um dia X é (importação de X+1) − (importação de X), e só existe
 * quando as duas importações existem. Dia sem as duas fica em branco.
 */
import { gruposDoFunil } from '../businessUnits';
import { limitesAtuais } from '../limites';
import { addDaysIso } from '../dates';
import { daysBetween } from '../dates';
import { BU_ORDER, titleCase } from './labels';
import { arquivosDaBu, corteDoExcel, curvaDoExcel, type CurvaExcel } from './curvaMetas';
import type {
  BoletosRanking, Bu, BuGroup, CurvaData, CurvePoint, DayValue, FunilData, FunilRow, Num, RankingData,
  RankingRow, RelatorioData, TecnicoData, TecnicoRow,
} from './types';

export type SnapshotStage = 'insc' | 'mfin' | 'macad' | 'findoc';

export interface Snapshot {
  academic_period: string;
  goal_group: string;
  stage: SnapshotStage;
  reference_date: string;
  aa: number | null;
  meta: number | null;
  atual: number | null;
  aa_final: number | null;
  meta_final: number | null;
}

export interface ReportDetail {
  report: 'ranking_unidades' | 'tecnico_cursos';
  scope: string;
  academic_period: string;
  reference_date: string;
  data: unknown;
}

export interface SistemaInput {
  snaps: Snapshot[];
  details: ReportDetail[];
  /** Data limite de cada período acadêmico (academic_periods). */
  deadlines: Record<string, string>;
  dataIso: string;
  /** Semana (7 dias) da tabela "Curva da semana". */
  semana: string[];
  boletos?: BoletosRanking;
  /** Curvas da tela "Importar metas" (Excel da Curva Funil): substituem a curva do sistema da mesma BU/período. */
  curvasMetas?: CurvaExcel[];
}

/** De onde saiu cada parte, para a tela mostrar. */
export interface GrupoInfo {
  bu: Bu;
  period: string;
  /** Data da importação usada no funil (null = sem dado). */
  funil: string | null;
  ranking: string | null;
  /** Dias com valor exato na curva diária. */
  diasCurva: number;
  /** Importações que faltam para completar a semana mostrada (rodar com --data). */
  importacoesFaltando: string[];
  /** Modalidades das metas importadas usadas na curva e a data da importação mais antiga (null = curva do sistema). */
  curvaMetas: { modalidades: string[]; importadoEm: string } | null;
}

export interface SistemaResultado {
  relatorio: RelatorioData;
  grupos: GrupoInfo[];
  tecnico: { period: string; funil: string; cursos: string | null } | null;
  /** BUs sem importação recente (mais de maxAtrasoDias() antes da data). */
  semDadoRecente: Bu[];
}

/** Grupos do funil de cada BU (composição em businessUnits.ts). */
export const BU_CONFIG: Record<Bu, { groups: string[]; ranking: string }> = {
  pres: { groups: gruposDoFunil('bu_presencial'), ranking: 'bu_presencial' },
  dig: { groups: gruposDoFunil('bu_digital'), ranking: 'bu_digital' },
};
const TECNICO_GROUP = 'tecnico_presencial';
/** Importação mais velha que isso (antes da data da reunião) não entra; Configurações → Limites e Alertas (padrão 7). */
export const maxAtrasoDias = () => limitesAtuais().atrasoRelatorioDias;

// ---------------------------------------------------------------------------
// Somas
// ---------------------------------------------------------------------------

interface Totais {
  aa: number;
  meta: number;
  atual: number;
  aaFinal: Num;
  metaFinal: Num;
}

const num = (v: unknown): Num => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** a / b em %: 0/0 = 0%; b vazio ou zero com a > 0 = sem valor. */
export const pct = (a: Num, b: Num): Num => {
  if (a === null || b === null) return null;
  if (b > 0) return (a / b) * 100;
  return a === 0 ? 0 : null;
};

/**
 * Soma das modalidades na data: de cada uma, a importação mais recente até `date`
 * (uma modalidade que faltou num dia entra com o dia anterior).
 */
export function totaisEm(snaps: Snapshot[], groups: string[], period: string, stage: SnapshotStage, date: string): Totais | null {
  const ultimos = groups
    .map((g) =>
      snaps
        .filter((s) => s.goal_group === g && s.academic_period === period && s.stage === stage && s.reference_date <= date)
        .reduce<Snapshot | null>((b, s) => (!b || s.reference_date > b.reference_date ? s : b), null)
    )
    .filter((s): s is Snapshot => s !== null);
  if (!ultimos.length) return null;
  const soma = (k: 'aa' | 'meta' | 'atual') => ultimos.reduce((t, s) => t + (num(s[k]) ?? 0), 0);
  const somaOuNull = (k: 'aa_final' | 'meta_final') =>
    ultimos.some((s) => num(s[k]) === null) ? null : ultimos.reduce((t, s) => t + (num(s[k]) ?? 0), 0);
  return { aa: soma('aa'), meta: soma('meta'), atual: soma('atual'), aaFinal: somaOuNull('aa_final'), metaFinal: somaOuNull('meta_final') };
}

/** Período mais recente (pela data da importação) das modalidades, até `date`. */
export function periodoMaisRecente(snaps: Snapshot[], groups: string[], date: string): { period: string; date: string } | null {
  let best: Snapshot | null = null;
  for (const s of snaps) {
    if (!groups.includes(s.goal_group) || s.reference_date > date) continue;
    if (!best || s.reference_date > best.reference_date || (s.reference_date === best.reference_date && s.academic_period > best.academic_period)) best = s;
  }
  if (!best) return null;
  const ultima = snaps
    .filter((s) => groups.includes(s.goal_group) && s.academic_period === best!.academic_period && s.reference_date <= date)
    .reduce((d, s) => (s.reference_date > d ? s.reference_date : d), '');
  return { period: best.academic_period, date: ultima };
}

/** Datas de importação (de qualquer modalidade do grupo) do período, até `date`. */
function datasImportadas(snaps: Snapshot[], groups: string[], period: string, stage: SnapshotStage, date: string): string[] {
  const set = new Set(
    snaps
      .filter((s) => groups.includes(s.goal_group) && s.academic_period === period && s.stage === stage && s.reference_date <= date)
      .map((s) => s.reference_date)
  );
  return [...set].sort();
}

// ---------------------------------------------------------------------------
// Funil
// ---------------------------------------------------------------------------

function linhaFunil(t: Totais | null, anterior: Totais | null): FunilRow {
  if (!t) {
    return {
      anterior: null, meta: null, atual: null, pctMeta: null, pctAa: null, convAa: null, convMeta: null, convAtual: null,
      finalAa: null, finalMeta: null, finalAtual: null, finalPctMeta: null, finalPctAa: null,
    };
  }
  return {
    anterior: t.aa,
    meta: t.meta,
    atual: t.atual,
    pctMeta: pct(t.atual, t.meta),
    pctAa: pct(t.atual, t.aa),
    convAa: anterior ? pct(t.aa, anterior.aa) : null,
    convMeta: anterior ? pct(t.meta, anterior.meta) : null,
    convAtual: anterior ? pct(t.atual, anterior.atual) : null,
    finalAa: t.aaFinal,
    finalMeta: t.metaFinal,
    finalAtual: t.atual,
    finalPctMeta: pct(t.atual, t.metaFinal),
    finalPctAa: pct(t.atual, t.aaFinal),
  };
}

/** Funil da BU. A conversão do M.FIN é sobre os inscritos (o CLAS saiu). */
export function funilDoSistema(snaps: Snapshot[], groups: string[], period: string, date: string): FunilData | null {
  const insc = totaisEm(snaps, groups, period, 'insc', date);
  const fin = totaisEm(snaps, groups, period, 'mfin', date);
  const acad = totaisEm(snaps, groups, period, 'macad', date);
  if (!fin) return null;
  return {
    rows: {
      INSC: linhaFunil(insc, null),
      'M.FIN': linhaFunil(fin, insc),
      'M.ACAD': linhaFunil(acad, fin),
    },
  };
}

// ---------------------------------------------------------------------------
// Curva
// ---------------------------------------------------------------------------

/**
 * Curva de mat. financeiras. Diária: só dias com as duas importações (X e X+1).
 * Acumulada: um ponto por importação, no dia a que ela se refere (data − 1), do
 * 1º dia com dado até a data limite do período (ou o último dia, sem data limite).
 */
export function curvaDoSistema(
  snaps: Snapshot[],
  groups: string[],
  period: string,
  date: string,
  closing: string | undefined,
): CurvaData | null {
  const datas = datasImportadas(snaps, groups, period, 'mfin', date);
  if (!datas.length) return null;
  const cum = datas.map((d) => ({ dia: addDaysIso(d, -1), t: totaisEm(snaps, groups, period, 'mfin', d)! }));

  const diaria = { aa: [] as DayValue[], meta: [] as DayValue[], realizado: [] as DayValue[] };
  for (let i = 1; i < datas.length; i++) {
    if (daysBetween(datas[i - 1], datas[i]) !== 1) continue;
    const dia = datas[i - 1];
    const a = cum[i - 1].t;
    const b = cum[i].t;
    diaria.aa.push({ date: dia, value: Math.max(0, b.aa - a.aa) });
    diaria.meta.push({ date: dia, value: Math.max(0, b.meta - a.meta) });
    diaria.realizado.push({ date: dia, value: Math.max(0, b.atual - a.atual) });
  }

  const inicio = cum[0].dia;
  const ultimo = cum[cum.length - 1].dia;
  const fim = closing && closing > ultimo ? closing : ultimo;
  const largura = Math.max(1, daysBetween(inicio, fim));
  const ponto = (dia: string, value: number): CurvePoint => ({ t: daysBetween(inicio, dia) / largura, value });
  const acumulada = {
    aa: cum.map((c) => ponto(c.dia, c.t.aa)),
    meta: cum.map((c) => ponto(c.dia, c.t.meta)),
    realizado: cum.map((c) => ponto(c.dia, c.t.atual)),
  };

  const acad = totaisEm(snaps, groups, period, 'macad', date);
  return {
    diaria,
    acumulada,
    acad: {
      realizado: acad?.atual ?? null,
      meta: acad?.metaFinal ?? null,
      pctMeta: acad && (acad.metaFinal ?? 0) > 0 ? pct(acad.atual, acad.metaFinal) : null,
    },
  };
}

/** Importações que faltam para a semana ter todos os dias (até a data da reunião). */
export function importacoesFaltando(snaps: Snapshot[], groups: string[], period: string, semana: string[], dataIso: string): string[] {
  const feitas = new Set(datasImportadas(snaps, groups, period, 'mfin', dataIso));
  const precisa = new Set<string>();
  for (const dia of semana) {
    if (dia >= dataIso) continue;
    for (const d of [dia, addDaysIso(dia, 1)]) if (d <= dataIso && !feitas.has(d)) precisa.add(d);
  }
  return [...precisa].sort();
}

// ---------------------------------------------------------------------------
// Ranking e técnico (tabelas inteiras)
// ---------------------------------------------------------------------------

function detalheMaisRecente(details: ReportDetail[], report: ReportDetail['report'], scope: string, period: string, date: string) {
  return details
    .filter((d) => d.report === report && d.scope === scope && d.academic_period === period && d.reference_date <= date)
    .reduce<ReportDetail | null>((b, d) => (!b || d.reference_date > b.reference_date ? d : b), null);
}

/** Posição ganha/perdida em 7 dias: ordem pelo % meta D-7 comparada com a ordem atual. */
export function comMovimento(rows: Omit<RankingRow, 'movimento'>[]): RankingRow[] {
  const out = rows.map((r) => ({ ...r, movimento: 0 }));
  const antes = out.map((r, i) => ({ i, v: r.pctMetaD7 ?? -Infinity })).sort((a, b) => b.v - a.v || a.i - b.i);
  antes.forEach((item, posAntes) => {
    out[item.i].movimento = posAntes - item.i;
  });
  return out;
}

export function rankingDoDetalhe(data: unknown): RankingData | null {
  const d = data as { rows?: unknown; total?: unknown } | null;
  if (!d || !Array.isArray(d.rows) || !d.total || typeof d.total !== 'object') return null;
  const campos = (r: Record<string, unknown>) => ({
    aa: num(r.aa), d7: num(r.d7), real: num(r.real), varD7: num(r.var_d7), meta: num(r.meta),
    pctAa: num(r.pct_aa), pctMetaD7: num(r.pct_meta_d7), pctMeta: num(r.pct_meta), pp: num(r.pp),
  });
  const rows = (d.rows as Record<string, unknown>[])
    .filter((r) => r && typeof r.unidade === 'string')
    .map((r) => ({ unidade: String(r.unidade), rkn: num(r.rkn), ...campos(r) }));
  if (!rows.length) return null;
  return { rows: comMovimento(rows), total: campos(d.total as Record<string, unknown>) };
}

function tecnicoDoSistema(snaps: Snapshot[], details: ReportDetail[], date: string): SistemaResultado['tecnico'] & { data: TecnicoData } | null {
  const p = periodoMaisRecente(snaps, [TECNICO_GROUP], date);
  if (!p || daysBetween(p.date, date) > maxAtrasoDias()) return null;
  const g = [TECNICO_GROUP];
  const t = (stage: SnapshotStage) => totaisEm(snaps, g, p.period, stage, date);
  const insc = t('insc');
  const fin = t('mfin');
  const doc = t('findoc');
  const acad = t('macad');
  const linha = (x: Totais | null, ant: Totais | null): TecnicoRow => {
    const { convAa: _convAa, ...resto } = linhaFunil(x, ant);
    return resto;
  };
  const det = detalheMaisRecente(details, 'tecnico_cursos', TECNICO_GROUP, p.period, date);
  const lista = (det?.data as { cursos?: unknown } | null)?.cursos;
  const cursos = (Array.isArray(lista) ? (lista as Record<string, unknown>[]) : [])
    .filter((c) => c && typeof c.curso === 'string')
    .map((c) => ({ curso: titleCase(String(c.curso)), insc: num(c.insc), fin: num(c.fin), finDoc: num(c.fin_doc), acad: num(c.acad) }))
    .sort((a, b) => (b.insc ?? 0) - (a.insc ?? 0) || (b.fin ?? 0) - (a.fin ?? 0));
  return {
    period: p.period,
    funil: p.date,
    cursos: det?.reference_date ?? null,
    data: {
      rows: { INSC: linha(insc, null), FIN: linha(fin, insc), 'FIN. DOC': linha(doc, fin), ACAD: linha(acad, doc) },
      cursos,
    },
  };
}

// ---------------------------------------------------------------------------

export function relatorioDoSistema(input: SistemaInput): SistemaResultado {
  const { snaps, details, deadlines, dataIso, semana } = input;
  const grupos: BuGroup[] = [];
  const infos: GrupoInfo[] = [];
  const semDadoRecente: Bu[] = [];

  for (const bu of BU_ORDER) {
    const cfg = BU_CONFIG[bu];
    const p = periodoMaisRecente(snaps, cfg.groups, dataIso);
    if (!p || daysBetween(p.date, dataIso) > maxAtrasoDias()) {
      semDadoRecente.push(bu);
      continue;
    }
    const det = detalheMaisRecente(details, 'ranking_unidades', cfg.ranking, p.period, dataIso);
    const rankingOk = det && daysBetween(det.reference_date, dataIso) <= maxAtrasoDias() ? det : null;
    const g: BuGroup = {
      bu,
      period: p.period,
      funil: funilDoSistema(snaps, cfg.groups, p.period, dataIso) ?? undefined,
      ranking: (rankingOk && rankingDoDetalhe(rankingOk.data)) || undefined,
      curva: curvaDoSistema(snaps, cfg.groups, p.period, dataIso, deadlines[p.period]) ?? undefined,
    };
    const excel = arquivosDaBu(input.curvasMetas ?? [], bu, p.period);
    const doExcel = curvaDoExcel(excel, dataIso, deadlines[p.period], corteDoExcel(input.curvasMetas ?? [], dataIso));
    if (doExcel) {
      const acad = g.curva?.acad ?? { realizado: null, meta: null, pctMeta: null };
      g.curva = { ...doExcel, acad, fonte: 'excel' };
    }
    grupos.push(g);
    infos.push({
      bu,
      period: p.period,
      funil: g.funil ? p.date : null,
      ranking: g.ranking ? rankingOk!.reference_date : null,
      diasCurva: g.curva?.diaria.realizado.length ?? 0,
      importacoesFaltando: doExcel ? [] : importacoesFaltando(snaps, cfg.groups, p.period, semana, dataIso),
      curvaMetas: doExcel
        ? { modalidades: excel.map((a) => a.modalidade), importadoEm: excel.map((a) => a.importadoEm).sort()[0] }
        : null,
    });
  }

  const tec = tecnicoDoSistema(snaps, details, dataIso);
  return {
    relatorio: {
      dataIso,
      grupos,
      tecnico: tec ? { period: tec.period, data: tec.data } : undefined,
      boletos: input.boletos,
    },
    grupos: infos,
    tecnico: tec ? { period: tec.period, funil: tec.funil, cursos: tec.cursos } : null,
    semDadoRecente,
  };
}
