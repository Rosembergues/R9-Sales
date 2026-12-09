import { addDaysIso } from '../dates';
import type { Bu, CurvaData, CurvePoint, DayValue } from './types';

/**
 * Excel exportado do visual "Curva Funil" do Power BI ("Exportar dados" → .xlsx).
 *
 * Formato (conferido em dez/2026):
 *   linha 1: "Filtros aplicados:\nIncluídos (1) PRESENCIAL (BU)\nExcluídos (2) ...\nETAPA é MAT. FIN\nP_ACAD é 2027.1\n..."
 *   depois:  Data | ANTERIOR | META | REALIZADO   (valores do dia; META com casas decimais)
 *
 * O Power BI exporta uma modalidade por arquivo (o filtro "Excluídos" tira as outras),
 * então a BU é a soma dos arquivos de mesma BU e período.
 */
export interface CurvaExcel {
  nome: string;
  bu: Bu;
  period: string;
  /** Modalidade(s) do arquivo, para a tela mostrar. "BU inteira" quando não há filtro de modalidade. */
  modalidade: string;
  /** Chave do filtro: o mesmo filtro em dois arquivos conta uma vez só. */
  chave: string;
  dias: { date: string; aa: number | null; meta: number | null; real: number | null }[];
}

const MODALIDADES: Record<Bu, string[]> = {
  pres: ['PRESENCIAL', 'SEMIPRESENCIAL', 'AO VIVO'],
  dig: ['EAD', 'FLEX'],
};

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

function numero(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Data da célula: número de série do Excel, Date ou texto dd/mm/aaaa / aaaa-mm-dd. */
function dataIso(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

/** Lê as linhas de um Excel da Curva Funil. Erro com texto para a tela se não for um. */
export function lerCurvaExcel(nome: string, linhas: unknown[][]): CurvaExcel {
  const filtroBruto = linhas.map((l) => String(l?.[0] ?? '')).find((t) => /Filtros aplicados/i.test(t)) ?? '';
  const filtro = semAcento(filtroBruto);
  const cab = linhas.findIndex((l) => semAcento(String(l?.[0] ?? '')).trim() === 'DATA');
  const cols = cab >= 0 ? linhas[cab].map((c) => semAcento(String(c ?? '')).trim()) : [];
  const iAa = cols.indexOf('ANTERIOR');
  const iMeta = cols.indexOf('META');
  const iReal = cols.indexOf('REALIZADO');
  if (!filtro || iAa < 0 || iMeta < 0 || iReal < 0) {
    throw new Error(`"${nome}" não parece o Excel da Curva Funil (precisa do texto "Filtros aplicados" e das colunas Data, ANTERIOR, META e REALIZADO).`);
  }

  const etapa = filtro.match(/ETAPA E ([^\n]+)/)?.[1].trim();
  if (etapa && !/MAT\.? ?FIN/.test(etapa)) {
    throw new Error(`"${nome}" é da etapa ${etapa}; a curva do relatório usa MAT. FIN.`);
  }
  const period = filtro.match(/P_ACAD E (\d{4}\.\d)/)?.[1];
  const incluidos = filtro.match(/INCLUIDOS \(\d+\) ([^\n]+)/)?.[1] ?? '';
  const buTexto = incluidos.match(/(PRESENCIAL|DIGITAL) \(BU\)/)?.[1];
  if (!period || !buTexto) {
    throw new Error(`"${nome}": não achei a BU (PRESENCIAL/DIGITAL) e o período (P_ACAD) nos filtros do Excel.`);
  }
  const bu: Bu = buTexto === 'DIGITAL' ? 'dig' : 'pres';

  const excluidos = [...(filtro.match(/EXCLUIDOS \(\d+\) ([^\n]+)/)?.[1] ?? '').matchAll(/\+ ([A-Z ]+?) \(MODALIDADE\)/g)].map((m) => m[1]);
  const incluidas = [...incluidos.matchAll(/\+ ([A-Z ]+?) \(MODALIDADE\)/g)].map((m) => m[1]);
  const modalidades = incluidas.length
    ? incluidas
    : excluidos.length
      ? MODALIDADES[bu].filter((m) => !excluidos.includes(m))
      : [];
  const modalidade = modalidades.length ? modalidades.map((m) => m.toLowerCase()).join(' + ') : 'BU inteira';

  const dias: CurvaExcel['dias'] = [];
  for (const l of linhas.slice(cab + 1)) {
    const date = dataIso(l?.[0]);
    if (!date) continue;
    dias.push({ date, aa: numero(l[iAa]), meta: numero(l[iMeta]), real: numero(l[iReal]) });
  }
  if (!dias.length) throw new Error(`"${nome}" não tem nenhuma linha com data.`);
  return { nome, bu, period, modalidade, chave: `${bu}|${period}|${modalidades.sort().join('+') || '*'}`, dias };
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
