/**
 * Leitura dos PDFs do Power BI usados no Relatório Semanal:
 *   - Funil de Captação - Sava (por BU)
 *   - Ranking Unidades (por BU)
 *   - Curva Funil (por BU) — os números diários saem das linhas do gráfico
 *   - Cursos Técnicos - Funil de Captação
 *
 * As colunas são achadas pela posição do cabeçalho (cada valor vai para o cabeçalho
 * mais próximo na horizontal), então a ordem dos textos no PDF não importa.
 * Valor que não é número vira erro com o nome do arquivo, nunca zero inventado.
 */
import { parsePowerBiNumber } from '../powerBiNumber';
import { stripAccents } from '../text';
import { addDaysIso, parseLocalIso, toLocalIso } from '../dates';
import {
  FUNIL_ETAPAS,
  TECNICO_ETAPAS,
  type Bu,
  type CurvaAcumulada,
  type CurvaData,
  type CurvaSeries,
  type CurvePoint,
  type DayValue,
  type FunilData,
  type FunilEtapa,
  type FunilRow,
  type Num,
  type ParsedReport,
  type PdfPage,
  type PdfPath,
  type PdfText,
  type RankingData,
  type RankingRow,
  type TecnicoData,
  type TecnicoEtapa,
  type TecnicoRow,
} from './types';

/** Texto sem acento, maiúsculo e com espaços simples (para comparar rótulos). */
export const norm = (s: string) => stripAccents(s).toUpperCase().replace(/\s+/g, ' ').trim();
const compact = (s: string) => norm(s).replace(/\s+/g, '');
const center = (t: PdfText) => t.x + t.w / 2;
const hasLetterOrDigit = (s: string) => /[\p{L}\d]/u.test(s);

/** "2027.1" → "27.1" (como aparece nos títulos). */
export const shortPeriod = (period: string) => period.replace(/^\d{2}(\d{2})\./, '$1.');

/** Número de uma célula: null para vazio/"-"; erro se for texto que não é número. */
function cellNumber(raw: string | undefined, fileName: string, what: string): Num {
  if (raw === undefined) return null;
  const v = raw.trim();
  if (!v || /^[-–]$/.test(v)) return null;
  const n = parsePowerBiNumber(v);
  if (n === null) {
    throw new Error(`"${what}" em "${fileName}" não é um número ("${raw}"). O layout do relatório pode ter mudado.`);
  }
  return n;
}

// ---------------------------------------------------------------------------
// Identificação do relatório (tipo, BU e período)
// ---------------------------------------------------------------------------

function filterValue(page: PdfPage, label: RegExp): string | null {
  const lbl = page.texts.find((t) => label.test(norm(t.str)));
  if (!lbl) return null;
  const value = page.texts
    .filter((t) => t.y < lbl.y && lbl.y - t.y < 80 && Math.abs(t.x - lbl.x) < 40 && hasLetterOrDigit(t.str))
    .sort((a, b) => b.y - a.y)[0];
  return value?.str ?? null;
}

function detectKind(page: PdfPage): ParsedReport['kind'] | null {
  const all = page.texts.map((t) => norm(t.str));
  if (all.some((s) => /^CURSOS TECNICOS\s*-\s*FUNIL DE CAPTACAO/.test(s))) return 'tecnico';
  if (all.some((s) => /^FUNIL DE CAPTACAO\s*-\s*SAVA/.test(s))) return 'funil';
  if (all.some((s) => s === 'RANKING UNIDADES')) return 'ranking';
  if (all.some((s) => s === 'CURVA FUNIL')) return 'curva';
  return null;
}

/** BU pelo filtro "BU / MODALIDADE"; se vier "Várias seleções"/"Todos", usa o nome do arquivo. */
export function detectBu(filtro: string | null, fileName: string): Bu | null {
  const f = norm(filtro ?? '');
  const n = norm(fileName);
  const semi = /SEMI/.test(f) || /SEMI/.test(n);
  if (/DIGITAL/.test(f)) return 'dig';
  if (/PRESENC/.test(f)) return semi ? 'pres_semi' : 'pres';
  if (semi) return 'pres_semi';
  if (/\bDIG/.test(n)) return 'dig';
  if (/\bPRES/.test(n)) return 'pres';
  return null;
}

export const BU_LABEL: Record<Bu, string> = {
  pres: 'B.U. PRES.',
  pres_semi: 'B.U. PRES. + SEMI',
  dig: 'B.U. DIG.',
};

/** Ordem dos grupos no PowerPoint. */
export const BU_ORDER: Bu[] = ['pres', 'pres_semi', 'dig'];

export function identify(page: PdfPage, fileName: string): { kind: ParsedReport['kind']; bu: Bu | null; period: string } {
  const kind = detectKind(page);
  if (!kind) {
    throw new Error(
      `"${fileName}" não é um dos relatórios esperados (Funil de Captação - Sava, Ranking Unidades, Curva Funil ou Cursos Técnicos).`
    );
  }
  const period = filterValue(page, /^PERIODO ACADEMICO$/) ?? '';
  if (!/^\d{4}\.\d$/.test(period)) {
    throw new Error(`Não consegui ler o período acadêmico de "${fileName}"${period ? ` (veio "${period}")` : ''}.`);
  }
  if (kind === 'tecnico') return { kind, bu: null, period };
  const filtroBu = filterValue(page, /^BU \/ MODALIDADE$/);
  const bu = detectBu(filtroBu, fileName);
  if (!bu) {
    throw new Error(
      `Não consegui identificar a BU de "${fileName}" (filtro "BU / MODALIDADE": "${filtroBu ?? 'vazio'}"). ` +
        'Coloque PRES, SEMI ou DIG no nome do arquivo.'
    );
  }
  return { kind, bu, period };
}

// ---------------------------------------------------------------------------
// Tabelas (linhas por rótulo à esquerda, colunas pelo cabeçalho)
// ---------------------------------------------------------------------------

/** Cabeçalho da tabela: os textos na mesma linha de `anchor`, da esquerda para a direita. */
function headerLine(page: PdfPage, anchor: PdfText, minX = -Infinity): PdfText[] {
  return page.texts
    .filter((t) => Math.abs(t.y - anchor.y) <= 4 && t.x >= minX && hasLetterOrDigit(t.str))
    .sort((a, b) => a.x - b.x);
}

/** Distribui valores pelas colunas: cada valor vai para o cabeçalho mais próximo. */
function toColumns(headers: PdfText[], values: PdfText[]): (string | undefined)[] {
  const out: { str: string; dist: number }[] = [];
  for (const v of values) {
    const cx = center(v);
    let best = 0;
    for (let i = 1; i < headers.length; i++) {
      if (Math.abs(center(headers[i]) - cx) < Math.abs(center(headers[best]) - cx)) best = i;
    }
    const dist = Math.abs(center(headers[best]) - cx);
    if (!out[best] || dist < out[best].dist) out[best] = { str: v.str, dist };
  }
  return headers.map((_, i) => out[i]?.str);
}

/**
 * Linhas de uma tabela cujo rótulo fica à esquerda (ex.: INSC, CLAS, M.FIN).
 * Os valores de uma linha podem ficar alguns pontos abaixo do rótulo; cada valor vai
 * para o rótulo mais próximo na vertical.
 */
function rowsByLabel<K extends string>(
  page: PdfPage,
  labels: readonly K[],
  opts: { maxLabelX: number; minValueX: number; belowY: number },
): Partial<Record<K, PdfText[]>> {
  const found: { key: K; t: PdfText }[] = [];
  for (const key of labels) {
    // O rótulo mais próximo abaixo do cabeçalho (o mesmo texto pode aparecer em outras tabelas).
    const t = page.texts
      .filter((x) => x.x < opts.maxLabelX && x.y < opts.belowY && compact(x.str) === compact(key))
      .sort((a, b) => b.y - a.y)[0];
    if (t) found.push({ key, t });
  }
  const out: Partial<Record<K, PdfText[]>> = {};
  for (const v of page.texts) {
    if (v.x < opts.minValueX || v.y >= opts.belowY) continue;
    if (!/^[-–(\d]/.test(v.str)) continue;
    let best: { key: K; d: number } | null = null;
    for (const { key, t } of found) {
      const d = Math.abs(v.y - (t.y - 6));
      if (d <= 30 && (!best || d < best.d)) best = { key, d };
    }
    if (best) (out[best.key] ??= []).push(v);
  }
  for (const { key } of found) out[key] ??= [];
  return out;
}

// ---------------------------------------------------------------------------
// Funil de Captação - Sava
// ---------------------------------------------------------------------------

const FUNIL_COLS: (keyof FunilRow)[] = [
  'anterior', 'meta', 'atual', 'pctMeta', 'pctAa',
  'convAa', 'convMeta', 'convAtual',
  'finalAa', 'finalMeta', 'finalAtual', 'finalPctMeta', 'finalPctAa',
];

export function parseFunil(page: PdfPage, fileName: string): FunilData {
  const anchor = page.texts.find((t) => norm(t.str) === 'ANTERIOR');
  if (!anchor) throw new Error(`Não encontrei a tabela do funil (coluna "ANTERIOR") em "${fileName}".`);
  const headers = headerLine(page, anchor);
  if (headers.length !== FUNIL_COLS.length) {
    throw new Error(
      `A tabela do funil de "${fileName}" tem ${headers.length} colunas (esperava ${FUNIL_COLS.length}). O layout pode ter mudado.`
    );
  }
  const linhas = rowsByLabel(page, FUNIL_ETAPAS, { maxLabelX: anchor.x - 20, minValueX: anchor.x - 40, belowY: anchor.y - 10 });
  const rows = {} as Record<FunilEtapa, FunilRow>;
  for (const etapa of FUNIL_ETAPAS) {
    const valores = linhas[etapa];
    if (!valores) throw new Error(`Não encontrei a linha "${etapa}" do funil em "${fileName}".`);
    const cols = toColumns(headers, valores);
    const row = {} as FunilRow;
    FUNIL_COLS.forEach((col, i) => {
      row[col] = cellNumber(cols[i], fileName, `${etapa} / ${headers[i].str}`);
    });
    rows[etapa] = row;
  }
  if (rows['M.FIN'].atual === null) {
    throw new Error(`A linha "M.FIN" de "${fileName}" veio sem o valor atual.`);
  }
  return { rows };
}

// ---------------------------------------------------------------------------
// Ranking Unidades
// ---------------------------------------------------------------------------

const RANKING_COLS = ['rkn', 'aa', 'd7', 'real', 'varD7', 'meta', 'pctAa', 'pctMetaD7', 'pctMeta', 'pp'] as const;

export function parseRanking(page: PdfPage, fileName: string): RankingData {
  const anchor = page.texts.find((t) => norm(t.str) === 'RKN');
  const unidadeHeader = anchor && page.texts.find((t) => norm(t.str) === 'UNIDADE' && Math.abs(t.y - anchor.y) <= 4);
  if (!anchor || !unidadeHeader) throw new Error(`Não encontrei a tabela "Mat Fin x Unidade" em "${fileName}".`);
  const headers = headerLine(page, anchor, anchor.x - 20);
  if (headers.length !== RANKING_COLS.length) {
    throw new Error(
      `A tabela do ranking de "${fileName}" tem ${headers.length} colunas (esperava ${RANKING_COLS.length}). O layout pode ter mudado.`
    );
  }

  const nomes = page.texts
    .filter((t) => t.y < anchor.y - 10 && t.x < anchor.x - 40 && t.x > unidadeHeader.x - 20 && /\p{L}/u.test(t.str))
    .sort((a, b) => b.y - a.y);

  const lerLinha = (nome: PdfText) => {
    const valores = page.texts.filter((t) => Math.abs(t.y - nome.y) <= 4 && t.x >= anchor.x - 40);
    const cols = toColumns(headers, valores);
    const out = {} as Record<(typeof RANKING_COLS)[number], Num>;
    RANKING_COLS.forEach((c, i) => {
      out[c] = cellNumber(cols[i], fileName, `${nome.str} / ${headers[i].str}`);
    });
    return out;
  };

  const rows: RankingRow[] = [];
  let total: RankingData['total'] | null = null;
  for (const nome of nomes) {
    const v = lerLinha(nome);
    if (norm(nome.str) === 'TOTAL') {
      const { rkn: _rkn, ...resto } = v;
      total = resto;
      break;
    }
    rows.push({ unidade: nome.str, ...v, movimento: 0 });
  }
  if (!rows.length) throw new Error(`O ranking de "${fileName}" veio sem unidades.`);
  if (!total) throw new Error(`Não encontrei a linha "Total" do ranking em "${fileName}".`);

  // O PDF já vem ordenado por % de atingimento da meta. O ícone de movimento não dá para ler
  // (é o mesmo caractere para subir e descer), então ele é recalculado: posição pelo
  // % meta D-7 comparada com a posição atual.
  const antes = rows
    .map((r, i) => ({ i, v: r.pctMetaD7 ?? -Infinity }))
    .sort((a, b) => b.v - a.v || a.i - b.i);
  antes.forEach((item, posAntes) => {
    rows[item.i].movimento = posAntes - item.i;
  });
  return { rows, total };
}

// ---------------------------------------------------------------------------
// Curva Funil
// ---------------------------------------------------------------------------

const MESES: Record<string, number> = {
  JAN: 1, FEB: 2, FEV: 2, MAR: 3, APR: 4, ABR: 4, MAY: 5, MAI: 5, JUN: 6, JUL: 7,
  AUG: 8, AGO: 8, SEP: 9, SET: 9, OCT: 10, OUT: 10, NOV: 11, DEC: 12, DEZ: 12,
};

const LEGENDA = ['AA-1', 'AA', 'META', 'REALIZADO'] as const;
const COR_PADRAO: Record<(typeof LEGENDA)[number], string> = {
  'AA-1': '#36c7f7',
  AA: '#f5a6a6',
  META: '#71c77d',
  REALIZADO: '#000000',
};
const SERIE_DA_LEGENDA: Record<(typeof LEGENDA)[number], keyof CurvaSeries> = {
  'AA-1': 'aa1',
  AA: 'aa',
  META: 'meta',
  REALIZADO: 'realizado',
};

interface ChartRegion {
  x0: number;
  x1: number;
  /** Linha da legenda (embaixo do gráfico). */
  yLegend: number;
  /** Título (em cima do gráfico). */
  yTitle: number;
  title: PdfText;
}

function chartRegion(page: PdfPage, titleText: string, fileName: string): ChartRegion {
  const title = page.texts.find((t) => norm(t.str) === titleText);
  if (!title) throw new Error(`Não encontrei o gráfico "${titleText}" em "${fileName}".`);
  // Outro gráfico na mesma linha (à direita) limita a largura.
  const vizinho = page.texts
    .filter((t) => t !== title && Math.abs(t.y - title.y) <= 4 && t.x > title.x + 100 && /^CURVA/.test(norm(t.str)))
    .sort((a, b) => a.x - b.x)[0];
  const x0 = title.x - 60;
  const x1 = vizinho ? vizinho.x - 30 : page.width;
  const legenda = page.texts
    .filter((t) => norm(t.str) === 'AA-1' && t.y < title.y && t.x >= x0 && t.x < x1)
    .sort((a, b) => b.y - a.y)[0];
  if (!legenda) throw new Error(`Não encontrei a legenda do gráfico "${titleText}" em "${fileName}".`);
  return { x0, x1, yLegend: legenda.y, yTitle: title.y, title };
}

const inRegion = (r: ChartRegion, p: { x: number; y: number }) =>
  p.x >= r.x0 && p.x <= r.x1 && p.y > r.yLegend && p.y < r.yTitle;

/** Cor de cada série, pela bolinha ao lado do nome na legenda. */
function legendColors(page: PdfPage, r: ChartRegion): Record<(typeof LEGENDA)[number], string> {
  const cores = { ...COR_PADRAO };
  for (const nome of LEGENDA) {
    const label = page.texts.find(
      (t) => norm(t.str) === nome && Math.abs(t.y - r.yLegend) <= 4 && t.x >= r.x0 && t.x < r.x1
    );
    if (!label) continue;
    const bolinha = page.paths.find((p) => {
      if (p.kind !== 'fill' || !p.color) return false;
      const pts = p.subpaths.flat();
      if (!pts.length) return false;
      const xs = pts.map((q) => q.x);
      const ys = pts.map((q) => q.y);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const size = Math.max(...xs) - Math.min(...xs);
      return size < 30 && cx < label.x && label.x - cx < 30 && Math.abs(cy - (label.y + 5)) < 15;
    });
    if (bolinha) cores[nome] = bolinha.color;
  }
  return cores;
}

/** "0.25K" → 250, "40" → 40. */
function axisValue(s: string): number | null {
  const m = /^(-?[\d.,]+)\s*(K|MIL)?$/i.exec(s.trim());
  if (!m) return null;
  const n = parsePowerBiNumber(m[1]);
  if (n === null) return null;
  return m[2] ? n * 1000 : n;
}

/** Converte a altura no PDF em valor, pelas marcas do eixo Y (ligadas às linhas de grade). */
function yScale(page: PdfPage, r: ChartRegion, fileName: string): (y: number) => number {
  const labels = page.texts
    .filter((t) => Math.abs(t.x - r.title.x) <= 60 && t.y > r.yLegend && t.y < r.yTitle - 5)
    .map((t) => ({ y: t.y, v: axisValue(t.str) }))
    .filter((l): l is { y: number; v: number } => l.v !== null);
  const grades = page.paths
    .filter((p) => p.kind === 'stroke' && p.subpaths.length === 1 && p.subpaths[0].length === 2)
    .map((p) => p.subpaths[0])
    .filter(([a, b]) => Math.abs(a.y - b.y) < 0.5 && Math.abs(b.x - a.x) > 200 && inRegion(r, a))
    .map(([a]) => a.y);
  const pares = labels
    .map((l) => {
      const g = grades.filter((gy) => gy - l.y >= -2 && gy - l.y <= 15).sort((a, b) => a - l.y - (b - l.y))[0];
      return { y: g ?? l.y + 5, v: l.v };
    })
    .sort((a, b) => a.y - b.y);
  const distintos = pares.filter((p, i) => i === 0 || p.v !== pares[i - 1].v);
  if (distintos.length < 2) throw new Error(`Não consegui ler o eixo do gráfico "${r.title.str}" em "${fileName}".`);
  const a = distintos[0];
  const b = distintos[distintos.length - 1];
  const k = (b.v - a.v) / (b.y - a.y);
  return (y) => a.v + (y - a.y) * k;
}

function seriesPaths(page: PdfPage, r: ChartRegion, color: string): PdfPath[] {
  return page.paths.filter(
    (p) => p.kind === 'stroke' && p.color === color && p.subpaths.flat().length > 1 && p.subpaths.flat().every((q) => inRegion(r, q))
  );
}

/** Ano mais próximo da data de referência para "Nov 15", "Dec 27"... */
function tickDate(mes: number, dia: number, refIso: string): string {
  const ref = parseLocalIso(refIso);
  const opcoes = [ref.getFullYear() - 1, ref.getFullYear(), ref.getFullYear() + 1].map(
    (ano) => new Date(ano, mes - 1, dia, 12)
  );
  opcoes.sort((a, b) => Math.abs(a.getTime() - ref.getTime()) - Math.abs(b.getTime() - ref.getTime()));
  return toLocalIso(opcoes[0]);
}

/** Converte a posição horizontal em data, pelas marcas do eixo X ("Nov 15", "Nov 29"...). */
function xToDate(page: PdfPage, r: ChartRegion, refIso: string, fileName: string): (x: number) => string {
  const ticks = page.texts
    .filter((t) => t.x >= r.x0 && t.x <= r.x1 && t.y > r.yLegend && t.y < r.yTitle)
    .map((t) => {
      const m = /^([A-Za-z]{3})\.?\s+(\d{1,2})$/.exec(t.str);
      const mes = m && MESES[norm(m[1])];
      return mes ? { cx: center(t), iso: tickDate(mes, Number(m[2]), refIso) } : null;
    })
    .filter((t): t is { cx: number; iso: string } => t !== null)
    .sort((a, b) => a.cx - b.cx);
  if (ticks.length < 2) throw new Error(`Não consegui ler as datas do gráfico "${r.title.str}" em "${fileName}".`);
  const a = ticks[0];
  const b = ticks[ticks.length - 1];
  const dias = Math.round((parseLocalIso(b.iso).getTime() - parseLocalIso(a.iso).getTime()) / 86400000);
  const passo = (b.cx - a.cx) / dias;
  return (x) => addDaysIso(a.iso, Math.round((x - a.cx) / passo));
}

function readDaily(page: PdfPage, refIso: string, fileName: string): CurvaSeries {
  const r = chartRegion(page, 'CURVA DE MAT. FINANCEIRAS (DIARIA)', fileName);
  const cores = legendColors(page, r);
  const valor = yScale(page, r, fileName);
  const data = xToDate(page, r, refIso, fileName);
  const out: CurvaSeries = { aa1: [], aa: [], meta: [], realizado: [] };
  for (const nome of LEGENDA) {
    const porDia = new Map<string, number>();
    for (const p of seriesPaths(page, r, cores[nome])) {
      for (const q of p.subpaths.flat()) porDia.set(data(q.x), Math.max(0, Math.round(valor(q.y))));
    }
    out[SERIE_DA_LEGENDA[nome]] = [...porDia.entries()]
      .map(([date, value]): DayValue => ({ date, value }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }
  return out;
}

function readCumulative(page: PdfPage, fileName: string): CurvaAcumulada {
  const r = chartRegion(page, 'CURVA DE MAT. FINANCEIRAS', fileName);
  const cores = legendColors(page, r);
  const valor = yScale(page, r, fileName);
  const linhas = LEGENDA.map((nome) => ({
    nome,
    pts: seriesPaths(page, r, cores[nome]).flatMap((p) => p.subpaths.flat()),
  }));
  const xs = linhas.flatMap((l) => l.pts.map((p) => p.x));
  const out: CurvaAcumulada = { aa1: [], aa: [], meta: [], realizado: [] };
  if (!xs.length) return out;
  const xMin = Math.min(...xs);
  const largura = Math.max(...xs) - xMin || 1;
  for (const { nome, pts } of linhas) {
    out[SERIE_DA_LEGENDA[nome]] = pts
      .map((p): CurvePoint => ({ t: (p.x - xMin) / largura, value: Math.max(0, valor(p.y)) }))
      .sort((a, b) => a.t - b.t);
  }
  return out;
}

function readAcad(page: PdfPage, fileName: string): CurvaData['acad'] {
  const label = page.texts.find((t) => /^#?MAT\. ACADEMICAS$/.test(norm(t.str)));
  if (!label) return { realizado: null, meta: null, pctMeta: null };
  const header = page.texts.find((t) => norm(t.str) === 'REALIZADO' && t.y > label.y && t.y - label.y < 80);
  if (!header) return { realizado: null, meta: null, pctMeta: null };
  const headers = headerLine(page, header, label.x + 100);
  const valores = page.texts.filter((t) => Math.abs(t.y - label.y) <= 4 && t !== label);
  const cols = toColumns(headers, valores);
  const pega = (nome: string) => {
    const i = headers.findIndex((h) => norm(h.str) === nome);
    const raw = i >= 0 ? cols[i] : undefined;
    return raw && /blank/i.test(raw) ? null : cellNumber(raw, fileName, `Mat. acadêmicas / ${nome}`);
  };
  return { realizado: pega('REALIZADO'), meta: pega('META'), pctMeta: pega('% META') };
}

/** `refIso` é a data do relatório (para descobrir o ano das datas do gráfico). */
export function parseCurva(page: PdfPage, fileName: string, refIso: string): CurvaData {
  return {
    diaria: readDaily(page, refIso, fileName),
    acumulada: readCumulative(page, fileName),
    acad: readAcad(page, fileName),
  };
}

// ---------------------------------------------------------------------------
// Cursos Técnicos - Funil de Captação
// ---------------------------------------------------------------------------

const TECNICO_COLS: (keyof TecnicoRow)[] = [
  'anterior', 'meta', 'atual', 'pctMeta', 'pctAa',
  'convMeta', 'convAtual',
  'finalAa', 'finalMeta', 'finalAtual', 'finalPctMeta', 'finalPctAa',
];

const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em']);
/** "ANÁLISES CLÍNICAS" → "Análises Clínicas". */
export const titleCase = (s: string) =>
  s
    .toLocaleLowerCase('pt-BR')
    .split(/\s+/)
    .map((w, i) => (i > 0 && MINUSCULAS.has(w) ? w : w.charAt(0).toLocaleUpperCase('pt-BR') + w.slice(1)))
    .join(' ');

export function parseTecnico(page: PdfPage, fileName: string): TecnicoData {
  const anchor = page.texts.find((t) => norm(t.str) === 'ANTERIOR');
  if (!anchor) throw new Error(`Não encontrei a tabela do funil (coluna "ANTERIOR") em "${fileName}".`);
  const headers = headerLine(page, anchor);
  if (headers.length !== TECNICO_COLS.length) {
    throw new Error(
      `A tabela do funil de "${fileName}" tem ${headers.length} colunas (esperava ${TECNICO_COLS.length}). O layout pode ter mudado.`
    );
  }
  // A tabela por curso fica abaixo; limita a busca à faixa do funil.
  const tituloCurso = page.texts.find((t) => t.str === 'Curso' && t.y < anchor.y);
  const linhas = rowsByLabel(page, TECNICO_ETAPAS, {
    maxLabelX: anchor.x - 20,
    minValueX: anchor.x - 40,
    belowY: anchor.y - 10,
  });
  const rows = {} as Record<TecnicoEtapa, TecnicoRow>;
  for (const etapa of TECNICO_ETAPAS) {
    const valores = (linhas[etapa] ?? []).filter((v) => !tituloCurso || v.y > tituloCurso.y);
    if (!linhas[etapa]) throw new Error(`Não encontrei a linha "${etapa}" do funil em "${fileName}".`);
    const cols = toColumns(headers, valores);
    const row = {} as TecnicoRow;
    TECNICO_COLS.forEach((col, i) => {
      row[col] = cellNumber(cols[i], fileName, `${etapa} / ${headers[i].str}`);
    });
    rows[etapa] = row;
  }

  const cursos: TecnicoData['cursos'] = [];
  const cabCurso = tituloCurso && page.texts.find((t) => norm(t.str) === 'CURSO' && t.y < tituloCurso.y && tituloCurso.y - t.y < 100);
  if (cabCurso) {
    const cab = headerLine(page, cabCurso);
    const fim = page.texts.find((t) => t.str === 'Campus' && t.y < cabCurso.y)?.y ?? -Infinity;
    const idx = (nome: string) => cab.findIndex((h) => norm(h.str) === nome);
    const iInsc = idx('INSC ATUAL');
    const iFin = idx('M. FIN ATUAL');
    const iDoc = idx('M. FIN DOC ATUAL');
    const iAcad = idx('M. ACAD ATUAL');
    if ([iInsc, iFin, iDoc, iAcad].some((i) => i < 0)) {
      throw new Error(`A tabela por curso de "${fileName}" mudou de colunas.`);
    }
    const nomes = page.texts.filter(
      (t) => t.y < cabCurso.y - 10 && t.y > fim && t.x < cab[1].x - 40 && /\p{L}/u.test(t.str)
    );
    for (const nome of nomes) {
      const valores = page.texts.filter((t) => Math.abs(t.y - nome.y) <= 4 && t.x >= cab[1].x - 40);
      if (!valores.length) continue; // nome quebrado em duas linhas
      const cols = toColumns(cab, valores);
      const n = (i: number) => cellNumber(cols[i], fileName, `${nome.str} / ${cab[i].str}`);
      cursos.push({ curso: titleCase(nome.str), insc: n(iInsc), fin: n(iFin), finDoc: n(iDoc), acad: n(iAcad) });
    }
    cursos.sort((a, b) => (b.insc ?? 0) - (a.insc ?? 0) || (b.fin ?? 0) - (a.fin ?? 0));
  }
  return { rows, cursos };
}

// ---------------------------------------------------------------------------

/** Lê um relatório já extraído do PDF. */
export function parseReport(page: PdfPage, fileName: string, refIso: string): ParsedReport {
  const { kind, bu, period } = identify(page, fileName);
  switch (kind) {
    case 'funil':
      return { kind, bu: bu as Bu, period, data: parseFunil(page, fileName) };
    case 'ranking':
      return { kind, bu: bu as Bu, period, data: parseRanking(page, fileName) };
    case 'curva':
      return { kind, bu: bu as Bu, period, data: parseCurva(page, fileName, refIso) };
    case 'tecnico':
      return { kind, period, data: parseTecnico(page, fileName) };
  }
}
