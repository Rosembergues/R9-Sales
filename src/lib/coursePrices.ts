import { stripAccents } from './text';
import { cellNumber } from './cells';

/**
 * Consulta de Preços de Cursos — regras sem tela (reaproveitáveis pelo futuro bot de WhatsApp).
 *
 *  1. parseCoursePriceSheet: planilha TD (uma linha por curso/turno/modalidade/campus) → ofertas;
 *  2. optionsFor / findOffer: selects encadeados e busca da combinação escolhida;
 *  3. computeQuote: valores (com bolsa extra opcional);
 *  4. renderMessage: texto para o candidato a partir do modelo com {variáveis}.
 *
 * Formatos das colunas de oferta (OFERTA VEST/MSV/TE/REAB):
 *   "169 CT"            → R$ 169 por mês o curso todo
 *   "179 1°S + 219 CT"  → R$ 179 no 1º semestre, R$ 219 depois
 *   "60% CT"            → 60% de bolsa sobre a MENSALIDADE INTEGRAL, o curso todo
 *   "55% 1°S + 50% CT"  → 55% no 1º semestre, 50% depois
 *   "-" ou vazio        → sem oferta nessa forma de ingresso
 */

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/** Formas de ingresso = colunas OFERTA ... da planilha. Rótulos editáveis aqui. */
export const INGRESS_TYPES = [
  { key: 'VEST', column: 'OFERTA VEST', label: 'Simplificado' }, // coluna VEST da planilha
  { key: 'MSV', column: 'OFERTA MSV', label: 'Segunda graduação' },
  { key: 'TE', column: 'OFERTA TE', label: 'Transferência externa' },
  { key: 'REAB', column: 'OFERTA REAB', label: 'Reabertura' },
] as const;

export type IngressKey = (typeof INGRESS_TYPES)[number]['key'];

export const ingressLabel = (key: IngressKey): string => INGRESS_TYPES.find(t => t.key === key)?.label ?? key;

/** Bolsa: valor fixo (R$/mês) ou percentual (fração 0–1) sobre a mensalidade integral. */
export type PriceTerm = { kind: 'value'; value: number } | { kind: 'pct'; pct: number };

export interface OfferTerms {
  /** Texto como veio da planilha (ex.: "179 1°S + 219 CT"). */
  label: string;
  /** Condição do 1º semestre; nulo quando a oferta é só contínua. */
  first: PriceTerm | null;
  /** Condição do curso todo (ou dos semestres seguintes, quando há 1º semestre). */
  ct: PriceTerm | null;
}

/** Bolsa de negociação sugerida pela planilha (ex.: "10% 1°S"). */
export interface NegotiationHint {
  name: string | null;
  pct: number;
  scope: BonusScope;
}

export type BonusScope = 'first' | 'all';

/** Uma combinação vendável: curso + turno + modalidade + unidade + forma de ingresso. */
export interface CourseOffer {
  courseCode: string;
  courseName: string;
  shift: string;
  modality: string;
  campus: string;
  ingress: IngressKey;
  degree: string | null;
  /** Duração em semestres. */
  durationSemesters: number | null;
  area: string | null;
  fullPrice: number;
  terms: OfferTerms;
  negotiation: NegotiationHint | null;
}

export interface CoursePriceTable {
  fileName: string;
  sheetName: string;
  offers: CourseOffer[];
}

export interface ParsedCoursePriceSheet extends CoursePriceTable {
  /** Linhas de curso lidas (antes de abrir por forma de ingresso). */
  sourceRows: number;
  warnings: string[];
  errors: string[];
}

export type Row = unknown[];

// ---------------------------------------------------------------------------
// Números e textos
// ---------------------------------------------------------------------------

const normalize = (value: unknown) => stripAccents(value).replace(/\s+/g, ' ').trim().toUpperCase();

const clean = (value: unknown): string => String(value ?? '').replace(/\s+/g, ' ').trim();

const isBlank = (value: unknown) => {
  const s = clean(value);
  return s === '' || s === '-' || s === '—' || s.toLowerCase() === 'x';
};

const round2 = (n: number) => Math.round(n * 100) / 100;

const parseTerm = (raw: string): PriceTerm | null => {
  const m = raw.match(/(\d+(?:[.,]\d+)?)\s*(%)?/);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  if (m[2]) return n >= 0 && n <= 100 ? { kind: 'pct', pct: Math.round(n * 100) / 10000 } : null;
  return n > 0 ? { kind: 'value', value: n } : null;
};

/** É o rótulo do 1º semestre? ("1°S", "1ºS", "1oS", "1 SEM"). Sem acento, "º" vira "O". */
const isFirstSemesterTag = (part: string) => /1\s*[°O]?\s*S(EM)?\b/.test(normalize(part));

/** "179 1°S + 219 CT" → { first: R$179, ct: R$219 }. Nulo quando não há oferta. */
export const parseOfferTerms = (value: unknown): OfferTerms | null => {
  if (isBlank(value)) return null;
  const label = clean(value);
  let first: PriceTerm | null = null;
  let ct: PriceTerm | null = null;
  for (const part of label.split('+')) {
    const term = parseTerm(part);
    if (!term) continue;
    if (isFirstSemesterTag(part.replace(/^\s*\d+(?:[.,]\d+)?\s*%?/, ''))) first = term;
    else ct = term;
  }
  if (!first && !ct) return null;
  // "50% 1°S" sozinho: vale o 1º semestre; sem CT não sabemos o resto → trata como contínua.
  if (first && !ct) return { label, first: null, ct: first };
  return { label, first, ct };
};

/** "10% 1°S" → 10% no 1º semestre; "10% CT" → 10% o curso todo. */
export const parseNegotiation = (pctLabel: unknown, name: unknown): NegotiationHint | null => {
  if (isBlank(pctLabel)) return null;
  const label = clean(pctLabel);
  const m = label.match(/(\d+(?:[.,]\d+)?)\s*%/);
  if (!m) return null;
  const pct = Number(m[1].replace(',', '.')) / 100;
  if (!(pct > 0 && pct < 1)) return null;
  return {
    name: isBlank(name) ? null : clean(name),
    pct,
    scope: isFirstSemesterTag(label.slice(m.index! + m[0].length)) ? 'first' : 'all',
  };
};

/** Valor da mensalidade com a condição (fixo ou % sobre a integral). */
export const termValue = (term: PriceTerm, fullPrice: number): number =>
  term.kind === 'value' ? term.value : round2(fullPrice * (1 - term.pct));

// ---------------------------------------------------------------------------
// Leitura da planilha
// ---------------------------------------------------------------------------

const REQUIRED_COLUMNS = ['NOME DO CURSO', 'TURNO', 'MODALIDADE', 'NOME DO CAMPUS', 'MENSALIDADE INTEGRAL'] as const;
const OPTIONAL_COLUMNS = [
  'COD CURSO', 'GRAU ACADEMICO', 'DURACAO', 'AREA_CONHECIMENTO', 'COD_CURSO_ALTERADO',
  'NOME DA BOLSA NEGOCIACAO', 'BOLSA NEGOCIACAO',
] as const;

/** Linha do cabeçalho: a primeira (até a 20ª) que tem "NOME DO CURSO" e "MENSALIDADE INTEGRAL". */
const findHeaderRow = (rows: Row[]): number => {
  for (let i = 0; i < Math.min(rows.length, 20); i += 1) {
    const cells = (rows[i] || []).map(normalize);
    if (cells.includes('NOME DO CURSO') && cells.includes('MENSALIDADE INTEGRAL')) return i;
  }
  return -1;
};

/** Chave de uma combinação vendável (sem a forma de ingresso). */
export const comboKey = (o: Pick<CourseOffer, 'courseName' | 'shift' | 'modality' | 'campus'>) =>
  [o.courseName, o.shift, o.modality, o.campus].map(normalize).join('|');

/**
 * Lê a matriz de células da planilha TD. Cada linha de curso vira até 4 ofertas (uma por forma
 * de ingresso com valor). Cursos repetidos com código antigo (COD_CURSO_ALTERADO = SIM) só
 * completam as formas de ingresso que o código atual não tem.
 */
export function parseCoursePriceSheet(rows: Row[], fileName: string, sheetName: string): ParsedCoursePriceSheet {
  const warnings: string[] = [];
  const errors: string[] = [];
  const result = (offers: CourseOffer[], sourceRows: number): ParsedCoursePriceSheet =>
    ({ fileName, sheetName, offers, sourceRows, warnings, errors });

  const headerIndex = findHeaderRow(rows);
  if (headerIndex < 0) {
    errors.push('Não achei o cabeçalho da tabela (colunas "NOME DO CURSO" e "MENSALIDADE INTEGRAL"). Confira se é a planilha TD de preços.');
    return result([], 0);
  }
  const header = (rows[headerIndex] || []).map(normalize);
  const col = (name: string) => header.indexOf(normalize(name));

  const missing = [...REQUIRED_COLUMNS, ...INGRESS_TYPES.map(t => t.column)].filter(c => col(c) < 0);
  const missingIngress = INGRESS_TYPES.filter(t => col(t.column) < 0);
  const missingRequired = REQUIRED_COLUMNS.filter(c => col(c) < 0);
  if (missingRequired.length) {
    errors.push(`Faltam colunas obrigatórias: ${missingRequired.join(', ')}.`);
    return result([], 0);
  }
  if (missingIngress.length === INGRESS_TYPES.length) {
    errors.push('A planilha não tem nenhuma coluna de oferta (OFERTA VEST, OFERTA MSV, OFERTA TE, OFERTA REAB).');
    return result([], 0);
  }
  if (missing.length) warnings.push(`Colunas não encontradas (ignoradas): ${missing.join(', ')}.`);
  const missingOptional = OPTIONAL_COLUMNS.filter(c => col(c) < 0);
  if (missingOptional.length) warnings.push(`Colunas opcionais ausentes: ${missingOptional.join(', ')}.`);

  const get = (row: Row, name: string) => {
    const i = col(name);
    return i < 0 ? null : row[i];
  };

  // Para cada combinação + ingresso, guarda a oferta e se veio de um código antigo.
  const byKey = new Map<string, { offer: CourseOffer; legacy: boolean }>();
  let sourceRows = 0;
  let noPrice = 0;

  for (let i = headerIndex + 1; i < rows.length; i += 1) {
    const row = rows[i] || [];
    const courseName = clean(get(row, 'NOME DO CURSO'));
    if (!courseName) continue;
    sourceRows += 1;

    const fullPrice = cellNumber(get(row, 'MENSALIDADE INTEGRAL'));
    if (fullPrice === null || fullPrice <= 0) {
      noPrice += 1;
      continue;
    }
    const base = {
      courseCode: clean(get(row, 'COD CURSO')),
      courseName,
      shift: clean(get(row, 'TURNO')) || '—',
      modality: clean(get(row, 'MODALIDADE')) || '—',
      campus: clean(get(row, 'NOME DO CAMPUS')) || '—',
      degree: clean(get(row, 'GRAU ACADEMICO')) || null,
      durationSemesters: cellNumber(get(row, 'DURACAO')),
      area: clean(get(row, 'AREA_CONHECIMENTO')) || null,
      fullPrice: round2(fullPrice),
      negotiation: parseNegotiation(get(row, 'BOLSA NEGOCIACAO'), get(row, 'NOME DA BOLSA NEGOCIACAO')),
    };
    const legacy = normalize(get(row, 'COD_CURSO_ALTERADO')) === 'SIM';

    for (const t of INGRESS_TYPES) {
      const terms = parseOfferTerms(get(row, t.column));
      if (!terms) continue;
      const offer: CourseOffer = { ...base, ingress: t.key, terms };
      const key = `${comboKey(offer)}|${t.key}`;
      const prev = byKey.get(key);
      // Código atual vence o antigo; entre iguais, fica o primeiro.
      if (!prev || (prev.legacy && !legacy)) byKey.set(key, { offer, legacy });
    }
  }

  if (noPrice) warnings.push(`${noPrice} linha(s) sem MENSALIDADE INTEGRAL válida foram ignoradas.`);
  const offers = Array.from(byKey.values()).map(v => v.offer);
  if (!offers.length) errors.push('Nenhuma oferta com valor foi encontrada na planilha.');
  return result(offers, sourceRows);
}

// ---------------------------------------------------------------------------
// Selects encadeados
// ---------------------------------------------------------------------------

export interface Selection {
  course?: string;
  shift?: string;
  modality?: string;
  campus?: string;
  ingress?: IngressKey;
}

const sortPt = (a: string, b: string) => a.localeCompare(b, 'pt-BR');
const uniqueSorted = (values: string[]) => Array.from(new Set(values)).sort(sortPt);

/** Ofertas compatíveis com o que já foi escolhido (campos vazios não filtram). */
export const matchingOffers = (offers: CourseOffer[], sel: Selection): CourseOffer[] =>
  offers.filter(o =>
    (!sel.course || o.courseName === sel.course) &&
    (!sel.shift || o.shift === sel.shift) &&
    (!sel.modality || o.modality === sel.modality) &&
    (!sel.campus || o.campus === sel.campus) &&
    (!sel.ingress || o.ingress === sel.ingress));

/** Opções de cada select, considerando só as escolhas ANTERIORES (Curso → Turno → Modalidade → Unidade → Ingresso). */
export const optionsFor = (offers: CourseOffer[], sel: Selection) => {
  const byCourse = matchingOffers(offers, { course: sel.course });
  const byShift = matchingOffers(byCourse, { shift: sel.shift });
  const byModality = matchingOffers(byShift, { modality: sel.modality });
  const byCampus = matchingOffers(byModality, { campus: sel.campus });
  const ingressOrder = INGRESS_TYPES.map(t => t.key as IngressKey);
  return {
    courses: uniqueSorted(offers.map(o => o.courseName)),
    shifts: sel.course ? uniqueSorted(byCourse.map(o => o.shift)) : [],
    modalities: sel.shift ? uniqueSorted(byShift.map(o => o.modality)) : [],
    campuses: sel.modality ? uniqueSorted(byModality.map(o => o.campus)) : [],
    ingresses: sel.campus ? ingressOrder.filter(k => byCampus.some(o => o.ingress === k)) : [],
  };
};

/**
 * Ajusta a seleção depois de uma mudança: limpa o que deixou de existir e marca sozinho
 * os selects que só têm uma opção (forma de ingresso começa em Simplificado quando houver).
 */
export const normalizeSelection = (offers: CourseOffer[], sel: Selection): Selection => {
  const next: Selection = { course: sel.course };
  const steps: Array<['shift' | 'modality' | 'campus', 'shifts' | 'modalities' | 'campuses']> = [
    ['shift', 'shifts'], ['modality', 'modalities'], ['campus', 'campuses'],
  ];
  if (next.course && !offers.some(o => o.courseName === next.course)) return {};
  for (const [field, listName] of steps) {
    const list = optionsFor(offers, next)[listName];
    const wanted = sel[field];
    if (wanted && list.includes(wanted)) next[field] = wanted;
    else if (list.length === 1) next[field] = list[0];
    else return next;
  }
  const ingresses = optionsFor(offers, next).ingresses;
  if (sel.ingress && ingresses.includes(sel.ingress)) next.ingress = sel.ingress;
  else if (ingresses.length) next.ingress = ingresses[0];
  return next;
};

/** A oferta da combinação completa, ou nulo se ainda falta escolher algo. */
export const findOffer = (offers: CourseOffer[], sel: Selection): CourseOffer | null => {
  if (!sel.course || !sel.shift || !sel.modality || !sel.campus || !sel.ingress) return null;
  return matchingOffers(offers, sel)[0] ?? null;
};

/** Busca de curso sem acento e sem caixa; todas as palavras precisam aparecer. */
export const searchCourses = (courses: string[], query: string): string[] => {
  const words = normalize(query).split(' ').filter(Boolean);
  if (!words.length) return courses;
  return courses.filter(c => {
    const name = normalize(c);
    return words.every(w => name.includes(w));
  });
};

// ---------------------------------------------------------------------------
// Valores
// ---------------------------------------------------------------------------

export interface ExtraBonus {
  /** Fração 0–1 (0.1 = 10%). */
  pct: number;
  name: string;
  scope: BonusScope;
}

// ---------------------------------------------------------------------------
// Parcela Leve (regulamento 26.1)
// ---------------------------------------------------------------------------

/**
 * Valor pago nos meses com Parcela Leve, quando nada foi configurado.
 * O valor em uso fica em course_price_settings ("parcela_leve_entrada"), editável na Consulta de Preços.
 */
export const PARCELA_LEVE_ENTRY = 79;

/** Valor de entrada válido (número > 0) ou o padrão. */
export const parcelaLeveEntryOr = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : PARCELA_LEVE_ENTRY;
};
export const PARCELA_LEVE_OPTIONS = [1, 2, 3] as const;
export type ParcelaLeveMonths = 0 | (typeof PARCELA_LEVE_OPTIONS)[number];

export interface ParcelaLeve {
  /** Quantas das primeiras mensalidades saem pelo valor de entrada (1, 2 ou 3). */
  months: number;
  entry: number;
  /** Diferença diluída: (integral − entrada) × meses. */
  diluted: number;
  /** Quantidade de parcelas da diluição: duração em meses − meses com oferta. */
  installments: number;
  /** Parcela somada a cada mensalidade seguinte: diluído ÷ parcelas. */
  installment: number;
}

/** Duração do curso em meses (a planilha traz semestres). */
export const durationMonths = (offer: Pick<CourseOffer, 'durationSemesters'>): number | null =>
  offer.durationSemesters && offer.durationSemesters > 0 ? Math.round(offer.durationSemesters * 6) : null;

/** Medicina não tem Parcela Leve; sem duração não dá para calcular; integral precisa ser maior que a entrada. */
export const parcelaLeveAvailable = (offer: CourseOffer, entry: number = PARCELA_LEVE_ENTRY): boolean =>
  normalize(offer.courseName) !== 'MEDICINA' && (durationMonths(offer) ?? 0) > 6 && offer.fullPrice > entry;

/**
 * Regulamento, item 9.4: parcela = (integral − entrada) × meses ÷ (duração em meses − meses). Entrada padrão R$ 79.
 * Ex.: Direito, integral R$ 2.164,52, 60 meses, Parcela Leve 3 → 2.085,52 × 3 ÷ 57 = R$ 109,76.
 * A parcela é sobre a mensalidade INTEGRAL (sem bolsa) e é somada às mensalidades seguintes.
 */
export const computeParcelaLeve = (
  fullPrice: number,
  totalMonths: number,
  months: number,
  entry: number = PARCELA_LEVE_ENTRY,
): ParcelaLeve | null => {
  if (!(months > 0) || !(totalMonths > months) || !(fullPrice > entry)) return null;
  const diluted = round2((fullPrice - entry) * months);
  const installments = totalMonths - months;
  return { months, entry, diluted, installments, installment: round2(diluted / installments) };
};

export interface QuoteOptions {
  extra?: ExtraBonus | null;
  parcelaLeveMonths?: number;
  /** Valor dos meses com Parcela Leve (padrão PARCELA_LEVE_ENTRY). */
  parcelaLeveEntry?: number;
}

export interface Quote {
  offer: CourseOffer;
  fullPrice: number;
  /** Mensalidade do 1º semestre, quando a oferta tem condição própria para ele. */
  firstSemester: number | null;
  /** Mensalidade do curso todo (ou dos semestres seguintes, quando há 1º semestre). */
  continuous: number | null;
  /** Primeira mensalidade que o candidato paga (1º semestre ou contínua). */
  firstPayment: number | null;
  /** Valores antes da bolsa extra (para mostrar "de/por"). */
  base: { firstSemester: number | null; continuous: number | null };
  extra: ExtraBonus | null;
  /** Parcela Leve escolhida; os valores acima continuam SEM a parcela (ver withParcelaLeve). */
  parcelaLeve: ParcelaLeve | null;
  /** Com Parcela Leve: o que se paga depois dos meses de entrada (mensalidade com bolsa + parcela). */
  afterParcelaLeve: { firstSemester: number | null; continuous: number | null } | null;
  /** Valor de entrada da Parcela Leve usado nesta cotação (também no comparativo mês a mês). */
  parcelaLeveEntry: number;
}

/**
 * Valores da oferta. A bolsa extra é aplicada SOBRE o valor da oferta:
 * scope "first" → só no 1º semestre (se a oferta só tem contínua, o 1º semestre passa a existir);
 * scope "all" → em todas as mensalidades.
 */
export const computeQuote = (offer: CourseOffer, options: QuoteOptions | ExtraBonus | null = null): Quote => {
  const opts: QuoteOptions = options && 'pct' in options ? { extra: options } : (options ?? {});
  const extra = opts.extra ?? null;
  const baseFirst = offer.terms.first ? termValue(offer.terms.first, offer.fullPrice) : null;
  const baseCt = offer.terms.ct ? termValue(offer.terms.ct, offer.fullPrice) : null;
  const validExtra = extra && extra.pct > 0 && extra.pct < 1 ? extra : null;
  const apply = (v: number | null) => (v === null || !validExtra ? v : round2(v * (1 - validExtra.pct)));

  let firstSemester = baseFirst;
  let continuous = baseCt;
  if (validExtra) {
    if (validExtra.scope === 'all') {
      firstSemester = apply(baseFirst);
      continuous = apply(baseCt);
    } else {
      firstSemester = apply(baseFirst ?? baseCt);
    }
  }
  // 1º semestre igual ao contínuo não é condição diferente.
  if (firstSemester !== null && continuous !== null && Math.abs(firstSemester - continuous) < 0.005) firstSemester = null;

  const months = durationMonths(offer);
  const entry = opts.parcelaLeveEntry ?? PARCELA_LEVE_ENTRY;
  const parcelaLeve = opts.parcelaLeveMonths && months && parcelaLeveAvailable(offer, entry)
    ? computeParcelaLeve(offer.fullPrice, months, opts.parcelaLeveMonths, entry)
    : null;
  const plus = (v: number | null) => (v === null || !parcelaLeve ? v : round2(v + parcelaLeve.installment));
  // Com Parcela Leve em todos os 6 meses do 1º semestre não sobra mês de 1º semestre com bolsa.
  const firstAfter = parcelaLeve && parcelaLeve.months < 6 ? plus(firstSemester) : null;

  return {
    offer,
    fullPrice: offer.fullPrice,
    firstSemester,
    continuous,
    firstPayment: parcelaLeve ? parcelaLeve.entry : firstSemester ?? continuous,
    base: { firstSemester: baseFirst, continuous: baseCt },
    extra: validExtra,
    parcelaLeve,
    afterParcelaLeve: parcelaLeve ? { firstSemester: firstAfter, continuous: plus(continuous) } : null,
    parcelaLeveEntry: entry,
  };
};

/** Desconto (0–1) de um valor em relação à mensalidade integral. */
export const discountOf = (value: number | null, fullPrice: number): number | null =>
  value === null || fullPrice <= 0 ? null : Math.max(0, 1 - value / fullPrice);

// ---------------------------------------------------------------------------
// Texto para o candidato
// ---------------------------------------------------------------------------

export const formatBRL = (n: number | null): string =>
  n === null ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const formatPct = (fraction: number | null): string =>
  fraction === null ? '—' : `${(fraction * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

/**
 * A planilha vem em maiúsculas e sem acento ("GESTAO PUBLICA"). Para o texto do candidato,
 * devolvemos o acento das palavras conhecidas. Palavra nova sem acento: acrescente aqui.
 */
const ACCENTED_WORDS: Record<string, string> = Object.fromEntries(
  ('administração agronômica algorítmica análise animação autônomos biológicas cibernética ciência ciências ' +
    'comércio computação comunicação contábeis contemporânea conteúdo cosmética econômicas educação elétrica ' +
    'energética estética éticos farmácia física formação gestão governança gráfico história humanos imobiliários ' +
    'informação inglês inteligência investigação jurídicos língua logística manhã matemática mecânica mediação ' +
    'mídias negócios nutrição pedagógica perícia políticas portuária portuguesa produção pública química relações ' +
    'segurança serviço serviços terapêuticas trânsito transição tecnólogo tecnologias tecnologia')
    .split(' ')
    .map(w => [stripAccents(w).toLowerCase(), w]),
);
const KEEP_UPPER = new Set(['ia', 'ti', 'ead', 'rj', 'r9', 'ux', 'ui']);
const LOWER_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'para', 'a', 'o', 'com', 'no', 'na', 'ao']);

/** "ADMINISTRACAO PUBLICA" → "Administração Pública" (preposições em minúsculo, siglas em maiúsculo). */
export const titleCase = (value: string): string =>
  value
    .toLowerCase()
    .split(/(\s+|-|&|\/)/)
    .map((w, i) => {
      if (!w.trim() || /^(\s+|-|&|\/)$/.test(w)) return w;
      if (KEEP_UPPER.has(w)) return w.toUpperCase();
      if (i > 0 && LOWER_WORDS.has(w)) return w;
      const word = ACCENTED_WORDS[stripAccents(w)] ?? w;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join('');

export const DEFAULT_MESSAGE_TEMPLATE = `{saudacao} Tudo bem? 😊

Seguem os valores do curso que conversamos:

🎓 *{curso}* ({grau})
📍 {unidade}
🕒 {modalidade} · {turno}
⏳ Duração: {duracao}

💰 Mensalidade integral: ~{mensalidade_integral}~
{condicao}
{bolsa_extra}
{parcela_leve}

Ficou com alguma dúvida? Posso garantir essa condição para você agora mesmo!`;

/** Modelo "mês a mês": mostra com e sem Parcela Leve, com o nome dos meses. */
export const COMPARISON_MESSAGE_TEMPLATE = `{saudacao} Tudo bem? 😊

Seguem os valores do curso que conversamos:

🎓 *{curso}* ({grau})
📍 {unidade}
🕒 {modalidade} · {turno}
⏳ Duração: {duracao}

{comparativo}
{bolsa_extra}

Ficou com alguma dúvida? Posso garantir essa condição para você agora mesmo!`;

export type MessageStyle = 'padrao' | 'comparativo';

export const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
] as const;

/** Parcela Leve usada no comparativo quando nenhuma foi escolhida. */
export const COMPARISON_DEFAULT_PARCELA_LEVE = 3;

/**
 * Mês (1–12) da 1ª mensalidade sugerido para a data: matrícula de out–dez começa em janeiro,
 * de abr–jun começa em julho; nos outros meses, o próprio mês. O vendedor pode trocar na tela.
 */
export const defaultStartMonth = (date: Date = new Date()): number => {
  const m = date.getMonth() + 1;
  if (m >= 10) return 1;
  if (m >= 4 && m <= 6) return 7;
  return m;
};

/**
 * Data da tabela de preços: "07/12/2026 às 13:20".
 * Sem fuso = o do aparelho (site); o bot passa America/Sao_Paulo (a Vercel roda em UTC).
 */
export const formatUpdatedAt = (iso: string, timeZone?: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const opts = timeZone ? { timeZone } : {};
  const date = d.toLocaleDateString('pt-BR', { ...opts, day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('pt-BR', { ...opts, hour: '2-digit', minute: '2-digit' });
  return `${date} às ${time}`;
};

/** "hoje", "ontem" ou "há N dias" (dias de calendário no fuso do aparelho). */
export const daysAgoText = (iso: string, now: Date = new Date()): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days <= 0) return 'hoje';
  if (days === 1) return 'ontem';
  return `há ${days} dias`;
};

const monthAt = (start: number, offset: number) => MONTH_NAMES[(((start - 1 + offset) % 12) + 12) % 12];
const joinPt = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;

/**
 * Bloco "com e sem Parcela Leve" mês a mês. Usa a Parcela Leve da cotação (ou 3, se não houver);
 * curso sem Parcela Leve (ex.: Medicina) mostra só o "sem".
 *   *Com Parcela Leve*
 *   Os 3 primeiros meses *R$ 79,00* cada (Janeiro, Fevereiro e Março)
 *   Aí de Abril a Junho vai pagar *R$ 1.191,96*
 *   E de Julho ao fim do curso vai pagar *R$ 1.191,96*
 */
export const comparisonText = (quote: Quote, startMonth: number): string => {
  const { offer, extra } = quote;
  const start = startMonth >= 1 && startMonth <= 12 ? Math.round(startMonth) : 1;
  const total = durationMonths(offer);
  const lines: string[] = [];

  const plMonths = quote.parcelaLeve?.months ?? COMPARISON_DEFAULT_PARCELA_LEVE;
  const entry = quote.parcelaLeveEntry;
  const withPl = parcelaLeveAvailable(offer, entry) ? computeQuote(offer, { extra, parcelaLeveMonths: plMonths, parcelaLeveEntry: entry }) : null;
  const pl = withPl?.parcelaLeve;
  if (withPl && pl && withPl.afterParcelaLeve) {
    const after = withPl.afterParcelaLeve;
    const names = Array.from({ length: pl.months }, (_, i) => monthAt(start, i));
    lines.push('*Com Parcela Leve*');
    lines.push(pl.months === 1
      ? `O primeiro mês *${formatBRL(pl.entry)}* (${names[0]})`
      : `Os ${pl.months} primeiros meses *${formatBRL(pl.entry)}* cada (${joinPt(names)})`);
    const firstRest = after.firstSemester ?? after.continuous;
    if (firstRest !== null && pl.months < 6) {
      const range = pl.months === 5 ? `em ${monthAt(start, 5)}` : `de ${monthAt(start, pl.months)} a ${monthAt(start, 5)}`;
      lines.push(`Aí ${range} vai pagar *${formatBRL(firstRest)}*`);
    }
    if (after.continuous !== null) lines.push(`E de ${monthAt(start, 6)} ao fim do curso vai pagar *${formatBRL(after.continuous)}*`);
    lines.push('');
    lines.push('*Sem Parcela Leve*');
  }

  const without = computeQuote(offer, { extra, parcelaLeveEntry: entry });
  const first = without.firstSemester ?? without.continuous;
  const short = total !== null && total <= 6;
  if (first !== null) {
    lines.push(short
      ? `*${formatBRL(first)}* por mês (de ${monthAt(start, 0)} a ${monthAt(start, (total ?? 6) - 1)})`
      : `*${formatBRL(first)}* nos 6 primeiros meses (de ${monthAt(start, 0)} a ${monthAt(start, 5)})`);
  }
  if (!short && without.continuous !== null) {
    lines.push(`*${formatBRL(without.continuous)}* no restante do curso (de ${monthAt(start, 6)} ao fim)`);
  }
  return lines.join('\n');
};

/** Variáveis aceitas no modelo, com a explicação mostrada na tela. */
export const TEMPLATE_VARIABLES: Array<{ name: string; help: string }> = [
  { name: 'saudacao', help: '"Olá, Maria!" (ou "Olá!" sem nome)' },
  { name: 'nome', help: 'nome do candidato' },
  { name: 'curso', help: 'nome do curso' },
  { name: 'grau', help: 'Bacharelado, Tecnólogo...' },
  { name: 'turno', help: 'Manhã, Noite, Virtual' },
  { name: 'modalidade', help: 'EAD, Presencial...' },
  { name: 'unidade', help: 'unidade / polo' },
  { name: 'ingresso', help: 'forma de ingresso' },
  { name: 'duracao', help: '"8 semestres"' },
  { name: 'mensalidade_integral', help: 'mensalidade cheia' },
  { name: 'valor_com_desconto', help: 'primeira mensalidade com bolsa' },
  { name: 'valor_1s', help: 'mensalidade do 1º semestre' },
  { name: 'valor_ct', help: 'mensalidade dos demais semestres' },
  { name: 'desconto', help: '% de desconto da 1ª mensalidade' },
  { name: 'condicao', help: 'bloco pronto com os valores' },
  { name: 'bolsa_extra', help: 'linha da bolsa extra (some se não houver)' },
  { name: 'parcela_leve', help: 'explicação da Parcela Leve (some se não houver)' },
  { name: 'valor_parcela_leve', help: 'valor de cada parcela da diluição' },
  { name: 'comparativo', help: 'com e sem Parcela Leve, mês a mês' },
  { name: 'vendedor', help: 'seu nome' },
];

export interface MessageContext {
  candidateName?: string;
  sellerName?: string;
  /** Mês (1–12) da 1ª mensalidade, para o {comparativo}. Padrão: defaultStartMonth(). */
  startMonth?: number;
}

const firstName = (name: string) => clean(name).split(' ')[0] ?? '';

/** Valores de cada {variável} para a cotação. */
export const messageVariables = (quote: Quote, ctx: MessageContext = {}): Record<string, string> => {
  const { offer, extra } = quote;
  const name = clean(ctx.candidateName);
  const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const nome = name ? name.split(' ').map(w => cap(w.toLowerCase())).join(' ') : '';

  const conditionLines: string[] = [];
  const pl = quote.parcelaLeve;
  const after = quote.afterParcelaLeve;
  if (pl && after) {
    conditionLines.push(pl.months === 1
      ? `✅ 1ª mensalidade: *${formatBRL(pl.entry)}*`
      : `✅ ${pl.months} primeiras mensalidades: *${formatBRL(pl.entry)}*/mês`);
    if (after.firstSemester !== null) {
      conditionLines.push(`✅ Demais meses do 1º semestre: *${formatBRL(after.firstSemester)}*/mês`);
      if (after.continuous !== null) conditionLines.push(`✅ Demais semestres: *${formatBRL(after.continuous)}*/mês`);
    } else if (after.continuous !== null) {
      conditionLines.push(`✅ Demais mensalidades: *${formatBRL(after.continuous)}*/mês`);
    }
  } else if (quote.firstSemester !== null) {
    conditionLines.push(`✅ 1º semestre: *${formatBRL(quote.firstSemester)}*/mês`);
    if (quote.continuous !== null) conditionLines.push(`✅ Demais semestres: *${formatBRL(quote.continuous)}*/mês`);
  } else if (quote.continuous !== null) {
    conditionLines.push(`✅ Com bolsa: *${formatBRL(quote.continuous)}*/mês`);
  }

  const extraLine = extra
    ? `🎁 Já inclui ${extra.name.trim() || 'bolsa extra'} de ${formatPct(extra.pct)}${extra.scope === 'first' ? ' no 1º semestre' : ''}`
    : '';

  const parcelaLeveLine = pl
    ? `💡 Parcela Leve ${pl.months}: a diferença das ${pl.months === 1 ? 'primeira mensalidade' : `${pl.months} primeiras mensalidades`} é diluída em ${pl.installments} parcelas de ${formatBRL(pl.installment)}, já somadas aos valores acima.`
    : '';

  return {
    saudacao: nome ? `Olá, ${firstName(nome)}!` : 'Olá!',
    nome,
    curso: titleCase(offer.courseName),
    grau: offer.degree ? titleCase(offer.degree) : '',
    turno: titleCase(offer.shift),
    modalidade: offer.modality === 'EAD' ? 'EAD' : titleCase(offer.modality),
    unidade: titleCase(offer.campus),
    ingresso: ingressLabel(offer.ingress),
    duracao: offer.durationSemesters ? `${offer.durationSemesters} semestres` : '',
    mensalidade_integral: formatBRL(quote.fullPrice),
    valor_com_desconto: formatBRL(quote.firstPayment),
    valor_1s: formatBRL(quote.firstSemester ?? quote.continuous),
    valor_ct: formatBRL(quote.continuous),
    desconto: formatPct(discountOf(quote.firstPayment, quote.fullPrice)),
    condicao: conditionLines.join('\n'),
    bolsa_extra: extraLine,
    parcela_leve: parcelaLeveLine,
    valor_parcela_leve: pl ? formatBRL(pl.installment) : '',
    comparativo: comparisonText(quote, ctx.startMonth ?? defaultStartMonth()),
    vendedor: clean(ctx.sellerName),
  };
};

/**
 * Preenche o modelo. Variável desconhecida fica como está (o vendedor vê que errou o nome).
 * Linha que ficou vazia por causa de uma variável vazia some; sobra no máximo uma linha em branco seguida.
 */
export const renderTemplate = (template: string, vars: Record<string, string>): string => {
  const lines = template.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    let hadVar = false;
    const filled = line.replace(/\{([a-z0-9_]+)\}/gi, (whole, key: string) => {
      const k = key.toLowerCase();
      if (!(k in vars)) return whole;
      hadVar = true;
      return vars[k];
    });
    // Linha só com variáveis vazias (e pontuação/emoji soltos não contam: só remove se ficou em branco).
    if (hadVar && !filled.trim()) continue;
    out.push(filled.replace(/\s+$/, ''));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};

export const renderMessage = (template: string, quote: Quote, ctx: MessageContext = {}): string =>
  renderTemplate(template || DEFAULT_MESSAGE_TEMPLATE, messageVariables(quote, ctx));

// ---------------------------------------------------------------------------
// WhatsApp
// ---------------------------------------------------------------------------

/**
 * Telefone brasileiro → só DDD + número (10 ou 11 dígitos), sem o 55.
 * Nulo quando não dá para usar.
 */
export const normalizeBrPhone = (value: string): string | null => {
  let digits = value.replace(/\D/g, '');
  if (digits.length >= 12 && digits.startsWith('55')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits.length === 10 || digits.length === 11 ? digits : null;
};

/** Link wa.me com a mensagem. Sem telefone válido, abre o WhatsApp para escolher o contato. */
export const whatsappLink = (phone: string, text: string): string => {
  const normalized = normalizeBrPhone(phone);
  const encoded = encodeURIComponent(text);
  return normalized ? `https://wa.me/55${normalized}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
};
