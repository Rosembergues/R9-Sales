/** Junta os PDFs lidos em blocos por BU/período, na ordem dos slides. */
import { BU_LABEL, BU_ORDER, shortPeriod } from './parsers';
import type { BoletosRanking, Bu, BuGroup, ParsedReport, RelatorioData } from './types';

export interface LoadedReport {
  fileName: string;
  report: ParsedReport;
}

export const KIND_LABEL: Record<ParsedReport['kind'], string> = {
  funil: 'Funil de Captação - Sava',
  ranking: 'Ranking Unidades',
  curva: 'Curva Funil',
  tecnico: 'Cursos Técnicos',
};

export const groupLabel = (bu: Bu, period: string) => `${BU_LABEL[bu]} ${shortPeriod(period)}`;

const groupKey = (r: ParsedReport) => (r.kind === 'tecnico' ? `tecnico|${r.period}` : `${r.bu}|${r.period}`);

/** Mesmo relatório (tipo + BU + período) enviado duas vezes: vale o último. */
export function duplicateWarnings(list: LoadedReport[]): string[] {
  const visto = new Map<string, string>();
  const avisos: string[] = [];
  for (const { fileName, report } of list) {
    const k = `${report.kind}|${groupKey(report)}`;
    const anterior = visto.get(k);
    if (anterior) avisos.push(`"${anterior}" e "${fileName}" são o mesmo relatório; ficou valendo "${fileName}".`);
    visto.set(k, fileName);
  }
  return avisos;
}

export function buildGroups(list: LoadedReport[]): BuGroup[] {
  const grupos = new Map<string, BuGroup>();
  for (const { report } of list) {
    if (report.kind === 'tecnico') continue;
    const k = groupKey(report);
    const g = grupos.get(k) ?? { bu: report.bu, period: report.period };
    if (report.kind === 'funil') g.funil = report.data;
    if (report.kind === 'ranking') g.ranking = report.data;
    if (report.kind === 'curva') g.curva = report.data;
    grupos.set(k, g);
  }
  // Período mais novo primeiro; dentro do período, Presencial, Pres + Semi, Digital.
  return [...grupos.values()].sort(
    (a, b) => b.period.localeCompare(a.period) || BU_ORDER.indexOf(a.bu) - BU_ORDER.indexOf(b.bu)
  );
}

export function buildRelatorio(list: LoadedReport[], dataIso: string, boletos?: BoletosRanking): RelatorioData {
  const tecnicos = list.filter((l) => l.report.kind === 'tecnico').map((l) => l.report);
  const ultimoTecnico = tecnicos.at(-1);
  return {
    dataIso,
    grupos: buildGroups(list),
    tecnico: ultimoTecnico?.kind === 'tecnico' ? { period: ultimoTecnico.period, data: ultimoTecnico.data } : undefined,
    boletos,
  };
}

/** O que falta em cada bloco (cada bloco tem 3 slides: Funil, Ranking e Curva). */
export function missingParts(g: BuGroup): ParsedReport['kind'][] {
  const falta: ParsedReport['kind'][] = [];
  if (!g.funil) falta.push('funil');
  if (!g.ranking) falta.push('ranking');
  if (!g.curva) falta.push('curva');
  return falta;
}
