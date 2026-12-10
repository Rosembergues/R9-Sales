import { BU_CONFIG, periodoMaisRecente, totaisEm, type Snapshot } from './relatorioSemanal/fromSystem';
import type { Bu } from './relatorioSemanal/types';

export type BusinessUnit = 'presencial' | 'digital';

export interface FunilSavaResult {
  bu: BusinessUnit;
  academicPeriod: string;
  metaFinal: number;
  metaDoDia: number;
  realizado: number;
  /** Data da importação usada (traz os números até o dia anterior). */
  importacao: string;
}

const BU_DO_SISTEMA: Record<BusinessUnit, Bu> = { presencial: 'pres', digital: 'dig' };

/**
 * Linha M.FIN do "Funil de Captação - Sava" de cada BU, pelo que a importação diária
 * gravou (composição em businessUnits.ts): BU Presencial = Presencial + Semi + Ao Vivo; BU Digital = EAD (o funil da BU
 * Digital, que já inclui o FLEX). Usa o período e a importação mais recentes até `dataIso`.
 * Meta do dia = META até a data; Realizado = ATUAL; Meta final = META da coluna de metas finais.
 */
export function bomDiaDoSistema(snaps: Snapshot[], bu: BusinessUnit, dataIso: string): FunilSavaResult | null {
  const groups = BU_CONFIG[BU_DO_SISTEMA[bu]].groups;
  const p = periodoMaisRecente(snaps.filter((s) => s.stage === 'mfin'), groups, dataIso);
  if (!p) return null;
  const t = totaisEm(snaps, groups, p.period, 'mfin', p.date);
  if (!t || t.metaFinal === null) return null;
  return { bu, academicPeriod: p.period, metaFinal: t.metaFinal, metaDoDia: t.meta, realizado: t.atual, importacao: p.date };
}
