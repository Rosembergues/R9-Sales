import { stripAccents } from './text';
import { type ParsedCoursePriceSheet, type Row, parseCoursePriceSheet } from './coursePrices';
import { type DurationCatalog, catalogFromOffers, fillDurations, mergeDurationCatalogs } from './courseDurations';

/**
 * Unidades da área que entram na tabela de preços (coluna F da TD, "NOME DO CAMPUS").
 *
 * A TD vem com o Brasil todo; ao enviar, o site guarda só estes campus:
 *  - todos eles vão para o bot das unidades (course_price_tables.area_offers);
 *  - só os de Taquara vão para a tela do site e para o bot do R9 (course_price_tables.offers).
 *
 * `name` é como está escrito na planilha. `label` é o nome curto da lista do WhatsApp (até 24 letras).
 * Para incluir ou tirar uma unidade, mexa só aqui.
 */
export interface PriceCampus {
  name: string;
  label: string;
  /** Unidade (agrupamento das telas do Power BI). */
  unit: string;
  taquara?: boolean;
}

export const AREA_CAMPUSES: PriceCampus[] = [
  { unit: 'COPACABANA - DORIVAL CAYMMI', name: 'COPACABANA - DORIVAL CAYMMI', label: 'Copacabana' },
  { unit: 'COPACABANA - DORIVAL CAYMMI', name: 'POLO COPACABANA - RIO DE JANEIRO - RJ', label: 'Copacabana' },
  { unit: 'RECREIO', name: 'RECREIO', label: 'Recreio' },
  { unit: 'RECREIO', name: 'POLO BARRA WORLD - RECREIO - RJ', label: 'Recreio (Barra World)' },
  { unit: 'BARRA DA TIJUCA - TOM JOBIM', name: 'BARRA DA TIJUCA - TOM JOBIM', label: 'Barra (Tom Jobim)' },
  { unit: 'BARRA DA TIJUCA - TOM JOBIM', name: 'POLO TOM JOBIM - BARRA DA TIJUCA - RJ', label: 'Barra (Tom Jobim)' },
  { unit: 'BARRA DA TIJUCA - TOM JOBIM', name: 'POLO GERAL AO VIVO', label: 'Geral ao Vivo' },
  { unit: 'R9 - TAQUARA', name: 'R9 - TAQUARA', label: 'Taquara (R9)', taquara: true },
  { unit: 'R9 - TAQUARA', name: 'POLO R9 - TAQUARA - RJ', label: 'Taquara (R9)', taquara: true },
  { unit: 'CAMPO GRANDE RJ', name: 'CAMPO GRANDE (RJ)', label: 'Campo Grande' },
  { unit: 'CAMPO GRANDE RJ', name: 'POLO WEST SHOPPING - CAMPO GRANDE - RJ', label: 'Campo Grande (West)' },
  { unit: 'MARACANA', name: 'MARACANA', label: 'Maracanã' },
  { unit: 'MARACANA', name: 'POLO MARACANA - RIO DE JANEIRO - RJ', label: 'Maracanã' },
  { unit: 'SULACAP', name: 'SULACAP', label: 'Sulacap' },
  { unit: 'SULACAP', name: 'POLO SULACAP - RIO DE JANEIRO - RJ', label: 'Sulacap' },
  { unit: 'SANTA CRUZ', name: 'SANTA CRUZ', label: 'Santa Cruz' },
  { unit: 'SANTA CRUZ', name: 'POLO SANTA CRUZ - RIO DE JANEIRO - RJ', label: 'Santa Cruz' },
  { unit: 'BARRA III - VARGEM PEQUENA', name: 'BARRA III - VARGEM PEQUENA', label: 'Vargem Pequena' },
  { unit: 'BARRA III - VARGEM PEQUENA', name: 'POLO VARGEM PEQUENA - RIO DE JANEIRO - RJ', label: 'Vargem Pequena' },
  { unit: 'ANGRA DOS REIS', name: 'ANGRA DOS REIS', label: 'Angra dos Reis' },
  { unit: 'ANGRA DOS REIS', name: 'POLO JACUECANGA I - ANGRA DOS REIS - RJ', label: 'Angra (Jacuecanga)' },
  { unit: 'CENTRO I - PRESIDENTE VARGAS', name: 'CENTRO I - PRESIDENTE VARGAS', label: 'Centro (Pres. Vargas)' },
  { unit: 'CENTRO I - PRESIDENTE VARGAS', name: 'POLO CENTRO I - RIO DE JANEIRO - RJ', label: 'Centro I' },
];

/** Coluna da TD com o nome do campus (coluna F). */
export const CAMPUS_COLUMN = 'NOME DO CAMPUS';

/** Só letras e números, sem acento: "CAMPO GRANDE (RJ)" e "Campo Grande RJ" ficam iguais. */
const campusKey = (value: unknown) =>
  stripAccents(value).toUpperCase().replace(/[^A-Z0-9�]+/g, ' ').trim();

const BY_KEY = new Map(AREA_CAMPUSES.map(c => [campusKey(c.name), c]));

/**
 * Campus da lista para um nome da coluna F, ou nulo se não for da área.
 * Aceita a letra corrompida da planilha ("MARACAN�", de MARACANÃ) no lugar de qualquer letra.
 */
export function areaCampus(raw: unknown): PriceCampus | null {
  const key = campusKey(raw);
  if (!key) return null;
  const exact = BY_KEY.get(key);
  if (exact) return exact;
  if (key.indexOf('�') < 0) return null;
  for (const [k, c] of BY_KEY) {
    if (k.length !== key.length) continue;
    let same = true;
    for (let i = 0; i < k.length && same; i += 1) same = key[i] === '�' || key[i] === k[i];
    if (same) return c;
  }
  return null;
}

const BY_NAME = new Map(AREA_CAMPUSES.map(c => [c.name, c]));

export const isTaquaraCampus = (campus: string) => !!BY_NAME.get(campus)?.taquara;

/** Nome curto da unidade para a lista do WhatsApp (o próprio nome se não estiver na lista). */
export const campusLabel = (campus: string): string | null => BY_NAME.get(campus)?.label ?? null;

const headerKey = (value: unknown) => stripAccents(value).replace(/\s+/g, ' ').trim().toUpperCase();

/** Linhas antes do cabeçalho que vale a pena guardar (o leitor da TD procura o cabeçalho nas 20 primeiras). */
const HEADER_SEARCH_ROWS = 20;

export interface AreaRowFilter {
  /** Recebe a linha (com acesso a uma célula sem ler a linha toda) e diz se ficou. */
  push(cell: (col: number) => unknown, values: () => Row): void;
  rows: Row[];
  /** Linhas de curso de outros campus, descartadas. */
  skipped: number;
  /** Linhas por campus da lista (nome da planilha). */
  found: Map<string, number>;
  headerFound: boolean;
}

/**
 * Filtra a TD pela coluna "NOME DO CAMPUS", linha a linha, na ordem: guarda as linhas até o
 * cabeçalho e, depois dele, só as dos campus da lista, com o nome já trocado pelo da lista.
 */
export function createAreaRowFilter(): AreaRowFilter {
  let campusCol = -1;
  let seen = 0;
  const f: AreaRowFilter = {
    rows: [],
    skipped: 0,
    found: new Map(),
    headerFound: false,
    push(cell, values) {
      if (campusCol < 0) {
        if (seen >= HEADER_SEARCH_ROWS) { f.skipped += 1; return; }
        seen += 1;
        const row = values();
        f.rows.push(row);
        const idx = row.findIndex(v => headerKey(v) === CAMPUS_COLUMN);
        const isHeader = idx >= 0 && row.some(v => headerKey(v) === 'NOME DO CURSO');
        if (isHeader) { campusCol = idx; f.headerFound = true; }
        return;
      }
      const campus = areaCampus(cell(campusCol));
      if (!campus) { f.skipped += 1; return; }
      const row = values().slice();
      row[campusCol] = campus.name;
      f.rows.push(row);
      f.found.set(campus.name, (f.found.get(campus.name) ?? 0) + 1);
    },
  };
  return f;
}

/** Aplica o filtro a uma planilha já lida inteira (CSV, .xls ou .xlsx pequeno). */
export function filterAreaRows(rows: Row[]): AreaRowFilter {
  const f = createAreaRowFilter();
  for (const row of rows) {
    const r = row || [];
    f.push(col => r[col], () => r);
  }
  return f;
}

const MAX_LISTED = 8;

/**
 * Planilha já filtrada → ofertas: `areaOffers` com todas as unidades da lista e `offers` só com
 * Taquara. Sem Taquara não dá para publicar (a tela do site e o bot do R9 ficariam vazios).
 * Oferta sem duração (TD sem a coluna DURACAO) recebe a da lista guardada (lib/courseDurations.ts).
 */
export function parseAreaSheet(
  f: AreaRowFilter,
  fileName: string,
  sheetName: string,
  durations: DurationCatalog | null = null,
): ParsedCoursePriceSheet {
  const parsed = parseCoursePriceSheet(f.rows, fileName, sheetName);
  if (f.headerFound && !f.found.size) {
    return {
      ...parsed,
      offers: [],
      areaOffers: [],
      errors: [...parsed.errors.filter(e => !/Nenhuma oferta/.test(e)),
        `Nenhuma linha das unidades da área na coluna "${CAMPUS_COLUMN}". Confira se é a planilha TD de preços.`],
    };
  }
  // Durações da própria planilha (se tiver DURACAO) valem antes das guardadas.
  const sheetCatalog = catalogFromOffers(parsed.offers, fileName);
  const catalog = sheetCatalog ? mergeDurationCatalogs(durations, sheetCatalog) : durations;
  const fill = fillDurations(parsed.offers, catalog);
  const areaOffers = fill.offers;
  const offers = areaOffers.filter(o => isTaquaraCampus(o.campus));
  // Com a lista de durações, a falta da coluna DURACAO já não é problema: some do aviso.
  const warnings = parsed.warnings.flatMap(w => {
    const m = w.match(/^Colunas opcionais ausentes: (.*)\.$/);
    if (!m || !fill.filled) return [w];
    const rest = m[1].split(', ').filter(c => c !== 'DURACAO');
    return rest.length ? [`Colunas opcionais ausentes: ${rest.join(', ')}.`] : [];
  });
  if (fill.filled) {
    const when = durations?.updated_at ? ` (atualizada em ${new Date(durations.updated_at).toLocaleDateString('pt-BR')})` : '';
    warnings.push(`${fill.filled} ofertas vieram sem duração na planilha: a duração saiu da lista de durações guardada${when}. A Parcela Leve é calculada para elas.`);
  }
  if (fill.missing) {
    const list = fill.missingCourses.slice(0, MAX_LISTED).join(', ') + (fill.missingCourses.length > MAX_LISTED ? `, e mais ${fill.missingCourses.length - MAX_LISTED}` : '');
    warnings.push(`${fill.missing} ofertas (${fill.missingCourses.length} cursos) estão sem duração e ficam sem Parcela Leve: ${list}.`
      + (durations ? '' : ' A lista de durações ainda não está no banco: rode supabase/duracao-cursos.sql.'));
  }
  const missing = AREA_CAMPUSES.filter(c => !f.found.has(c.name)).map(c => c.name);
  if (missing.length && f.found.size) warnings.push(`Campus da lista sem nenhuma linha na planilha: ${missing.join(', ')}.`);
  const errors = [...parsed.errors];
  if (areaOffers.length && !offers.length) errors.push('A planilha não tem ofertas de R9 - Taquara: a tela do site e o bot do R9 ficariam vazios.');
  return { ...parsed, offers, areaOffers, warnings, errors, durationCatalog: sheetCatalog };
}
