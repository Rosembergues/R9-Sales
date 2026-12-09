/** Formatos do Relatório Semanal: o que sai do sistema e o que entra no PowerPoint. */

/** BU como aparece nos títulos do PowerPoint. */
export type Bu = 'pres' | 'dig';

/** Valor que pode faltar (célula vazia no relatório). */
export type Num = number | null;

export interface FunilRow {
  anterior: Num;
  meta: Num;
  atual: Num;
  pctMeta: Num;
  pctAa: Num;
  convAa: Num;
  convMeta: Num;
  convAtual: Num;
  finalAa: Num;
  finalMeta: Num;
  finalAtual: Num;
  finalPctMeta: Num;
  finalPctAa: Num;
}

/** Etapas do slide do funil (CLAS e SAVA saíram: não vêm do sistema). */
export const FUNIL_ETAPAS = ['INSC', 'M.FIN', 'M.ACAD'] as const;
export type FunilEtapa = (typeof FUNIL_ETAPAS)[number];

export interface FunilData {
  rows: Record<FunilEtapa, FunilRow>;
}

export interface RankingRow {
  unidade: string;
  rkn: Num;
  aa: Num;
  d7: Num;
  real: Num;
  varD7: Num;
  meta: Num;
  pctAa: Num;
  pctMetaD7: Num;
  pctMeta: Num;
  pp: Num;
  /** Posições ganhas (+) ou perdidas (−) em 7 dias, comparando % meta D-7 com % meta atual. */
  movimento: number;
}

export interface RankingData {
  rows: RankingRow[];
  total: Omit<RankingRow, 'unidade' | 'rkn' | 'movimento'>;
}

/** Ponto de uma curva diária: data aaaa-mm-dd e valor. */
export type DayValue = { date: string; value: number };

export interface CurvaSeries {
  aa: DayValue[];
  meta: DayValue[];
  realizado: DayValue[];
}

/** Ponto de uma curva acumulada: t = posição horizontal (0 = início, 1 = fim do período). */
export type CurvePoint = { t: number; value: number };

export interface CurvaAcumulada {
  aa: CurvePoint[];
  meta: CurvePoint[];
  realizado: CurvePoint[];
}

export interface CurvaData {
  /** Curva diária de mat. financeiras (valores do dia). Dia sem dado não aparece. */
  diaria: CurvaSeries;
  /** Curva acumulada de mat. financeiras (para o desenho do gráfico). */
  acumulada: CurvaAcumulada;
  acad: { realizado: Num; meta: Num; pctMeta: Num };
  /** 'excel' = curva do Excel exportado do Power BI (dias completos e meta até o fim do ciclo). */
  fonte?: 'sistema' | 'excel';
}

export interface TecnicoRow {
  anterior: Num;
  meta: Num;
  atual: Num;
  pctMeta: Num;
  pctAa: Num;
  convMeta: Num;
  convAtual: Num;
  finalAa: Num;
  finalMeta: Num;
  finalAtual: Num;
  finalPctMeta: Num;
  finalPctAa: Num;
}

export const TECNICO_ETAPAS = ['INSC', 'FIN', 'FIN. DOC', 'ACAD'] as const;
export type TecnicoEtapa = (typeof TECNICO_ETAPAS)[number];

export interface TecnicoData {
  rows: Record<TecnicoEtapa, TecnicoRow>;
  cursos: { curso: string; insc: Num; fin: Num; finDoc: Num; acad: Num }[];
}

/** Ranking de boletos do mês (vem das vendas do próprio site). */
export interface BoletosRanking {
  /** Data de referência (aaaa-mm-dd) do mês. */
  monthIso: string;
  /** Na ordem do Ranking do site (empate desempatado pelo % da meta). */
  consultores: { nome: string; boletos: number }[];
  total: number;
  /** Soma das metas do mês (0 = sem meta). */
  meta: number;
}

/** Uma BU/período com os três slides (Funil, Ranking, Curva). */
export interface BuGroup {
  bu: Bu;
  period: string;
  funil?: FunilData;
  ranking?: RankingData;
  curva?: CurvaData;
}

export interface RelatorioData {
  /** Data da reunião (aaaa-mm-dd). */
  dataIso: string;
  grupos: BuGroup[];
  tecnico?: { period: string; data: TecnicoData };
  boletos?: BoletosRanking;
}
