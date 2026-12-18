import {
  COMPARISON_DEFAULT_PARCELA_LEVE,
  COMPARISON_MESSAGE_TEMPLATE,
  DEFAULT_MESSAGE_TEMPLATE,
  INGRESS_TYPES,
  PARCELA_LEVE_OPTIONS,
  type BonusScope,
  type CourseOffer,
  type ExtraBonus,
  type IngressKey,
  type Selection,
  computeQuote,
  findOffer,
  formatBRL,
  formatPct,
  formatUpdatedAt,
  ingressLabel,
  normalizeSelection,
  optionsFor,
  parcelaLeveAvailable,
  parcelaLeveEntryOr,
  renderMessage,
  searchCourses,
  titleCase,
} from './coursePrices';
import { campusLabel } from './priceUnits';
import { stripAccents } from './text';

/**
 * Bot de WhatsApp da Consulta de Preços — conversa sem tela e sem banco.
 *
 * Não guarda estado: cada botão/item de lista leva no próprio ID tudo o que já foi escolhido
 * ("s:<tabela>:<curso>:<turno>:<modalidade>:<unidade>:<ingresso>:<parcela leve>:<bolsa %>:<bolsa onde>", com índices).
 * Ordem das perguntas: curso → turno → modalidade → unidade → ingresso → bolsa extra → Parcela Leve.
 * Se a tabela de preços mudar no meio da conversa, o ID não confere e o bot pede para recomeçar.
 *
 * Limites do WhatsApp respeitados aqui: até 3 botões (título ≤ 20), lista com até 10 itens
 * (título ≤ 24, descrição ≤ 72), corpo de mensagem interativa ≤ 1024 e texto ≤ 4096.
 */

/** Qual bot: o do R9 (só Taquara, número de sempre) ou o das unidades da área (segundo número). */
export type BotScope = 'taquara' | 'area';

export interface BotTable {
  id: string;
  /** Vazio = bot do R9. */
  scope?: BotScope;
  offers: CourseOffer[];
  /** Modelo do texto da equipe (course_price_settings); vazio = padrão. */
  template?: string | null;
  /** Quando a tabela foi publicada (ISO). */
  uploaded_at?: string | null;
  /** Valor dos meses com Parcela Leve (course_price_settings); vazio = PARCELA_LEVE_ENTRY. */
  parcelaLeveEntry?: number | null;
}

export type Incoming =
  | { type: 'text'; text: string }
  | { type: 'reply'; id: string }
  | { type: 'other' };

export type Outgoing =
  | { kind: 'text'; body: string }
  | { kind: 'buttons'; body: string; buttons: Array<{ id: string; title: string }> }
  | { kind: 'list'; body: string; button: string; rows: Array<{ id: string; title: string; description?: string }> };

const LIST_MAX = 10;
/** Valor de "pl" no estado para o texto mês a mês, com e sem Parcela Leve. */
const COMPARE = 4;
const PAGE_SIZE = 9; // 9 cursos + "Ver mais"

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);
const normalize = (v: string) => stripAccents(v).replace(/\s+/g, ' ').trim().toUpperCase();

/** Marca da tabela nos IDs. A do bot das unidades é outra: um botão de um bot não vale no outro. */
const tableTag = (table: BotTable) => {
  const tag = table.id.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'x';
  return table.scope === 'area' ? `u${tag.slice(1)}` : tag;
};

// ---------------------------------------------------------------------------
// Estado no ID
// ---------------------------------------------------------------------------

/**
 * Bolsa extra: "none" = sem; "sheet" = a bolsa negociação da planilha (% e onde vale vêm dela);
 * "pct" = percentual da lista ou digitado, com nome opcional (scope vazio = ainda falta dizer onde vale).
 */
type BotExtra = { kind: 'none' } | { kind: 'sheet' } | { kind: 'pct'; pct: number; name?: string; scope?: BonusScope };

interface State {
  sel: Selection;
  /** Vazio = ainda não perguntado. */
  extra?: BotExtra;
  /** -1 = ainda não perguntado; 0 = sem; 1–3 = meses; 4 = mês a mês, com e sem (Parcela Leve 3). */
  pl: number;
}

/** Percentuais oferecidos na lista de bolsa extra (a lista tem no máximo 10 itens). */
/** Tamanho máximo do nome da bolsa digitado (vai dentro do ID dos botões). */
const EXTRA_NAME_MAX = 40;

/** Nome da bolsa seguro para ir no ID: sem ":" (separador) nem quebras de linha. */
const cleanExtraName = (name: string) => cut(name.replace(/[:\r\n]+/g, ' ').replace(/\s+/g, ' ').trim(), EXTRA_NAME_MAX);

const encodeExtra = (extra?: BotExtra): [string, string, string] => {
  if (!extra) return ['-', '-', ''];
  if (extra.kind === 'none') return ['0', '-', ''];
  if (extra.kind === 'sheet') return ['n', '-', ''];
  return [String(extra.pct), extra.scope === 'first' ? 'f' : extra.scope === 'all' ? 'a' : '-', cleanExtraName(extra.name ?? '')];
};

/** Undefined = não perguntado; null = inválido. */
const decodeExtra = (bx: string, bs: string, name: string): BotExtra | undefined | null => {
  if (bx === '-') return undefined;
  if (bx === '0') return { kind: 'none' };
  if (bx === 'n') return { kind: 'sheet' };
  const pct = Number(bx);
  if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) return null;
  if (bs !== '-' && bs !== 'f' && bs !== 'a') return null;
  return { kind: 'pct', pct, name: name || undefined, scope: bs === 'f' ? 'first' : bs === 'a' ? 'all' : undefined };
};

/**
 * Texto digitado com a bolsa extra: o percentual (1 a 99, aceita vírgula e "%") e o resto vira o nome.
 * "15 Bolsa Indicação", "12,5% Convênio", "Convênio Empresa 20%". Nulo sem percentual válido.
 */
export const parseExtraInput = (text: string): { pct: number; name: string } | null => {
  const num = String.raw`(?<!\d)(\d{1,3}(?:[.,]\d{1,2})?)(?!\d)`;
  const m = text.match(new RegExp(`${num}\\s*%`)) ?? text.match(new RegExp(num));
  if (!m || m.index === undefined) return null;
  const pct = Number(m[1].replace(',', '.'));
  if (!(pct > 0 && pct < 100)) return null;
  const rest = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`
    .replace(/^[\s\-–—,.;:]+|[\s\-–—,.;:]+$/g, '');
  return { pct: Math.round(pct * 100) / 100, name: cleanExtraName(rest) };
};

const encodeState = (table: BotTable, st: State): string => {
  const { offers } = table;
  const idx = (list: string[], v?: string) => (v === undefined ? '-' : String(list.indexOf(v)));
  const o0 = optionsFor(offers, {});
  const o1 = optionsFor(offers, { course: st.sel.course });
  const o2 = optionsFor(offers, { course: st.sel.course, shift: st.sel.shift });
  const o3 = optionsFor(offers, { course: st.sel.course, shift: st.sel.shift, modality: st.sel.modality });
  return [
    's', tableTag(table),
    idx(o0.courses, st.sel.course), idx(o1.shifts, st.sel.shift), idx(o2.modalities, st.sel.modality),
    idx(o3.campuses, st.sel.campus), st.sel.ingress ?? '-', st.pl < 0 ? '-' : String(st.pl),
    ...encodeExtra(st.extra),
  ].join(':').replace(/:$/, ''); // sem nome de bolsa, o ID fica com 10 partes
};

/** Nulo quando o ID é de outra tabela ou não faz sentido. */
const decodeState = (table: BotTable, id: string): State | null => {
  const p = id.split(':');
  // IDs de antes da bolsa extra tinham 8 partes: continuam valendo (bolsa ainda não perguntada).
  if (p.length === 8) p.push('-', '-');
  if (p.length < 10 || p[0] !== 's' || p[1] !== tableTag(table)) return null;
  const extraName = p.slice(10).join(':');
  const { offers } = table;
  const pick = (list: string[], raw: string) => {
    if (raw === '-') return undefined;
    const v = list[Number(raw)];
    if (v === undefined) throw new Error('índice inválido');
    return v;
  };
  try {
    const sel: Selection = {};
    sel.course = pick(optionsFor(offers, {}).courses, p[2]);
    sel.shift = pick(optionsFor(offers, { course: sel.course }).shifts, p[3]);
    sel.modality = pick(optionsFor(offers, { ...sel }).modalities, p[4]);
    sel.campus = pick(optionsFor(offers, { ...sel }).campuses, p[5]);
    if (p[6] !== '-') {
      if (!INGRESS_TYPES.some(t => t.key === p[6])) return null;
      sel.ingress = p[6] as IngressKey;
    }
    const pl = p[7] === '-' ? -1 : Number(p[7]);
    if (!Number.isInteger(pl) || pl < -1 || pl > COMPARE) return null;
    const extra = decodeExtra(p[8], p[9], extraName);
    if (extra === null) return null;
    return { sel, extra, pl };
  } catch {
    return null;
  }
};

// ---------------------------------------------------------------------------
// Mensagens
// ---------------------------------------------------------------------------

const WELCOME = '👋 Olá! Eu sou o bot de preços do *R9*.\n\nDigite o *nome do curso* (ou parte dele) e eu te passo os valores.\nEx.: _direito_, _adm_, _análise de sistemas_';

const NEW_QUERY_BUTTON = { id: 'novo', title: '🔄 Nova consulta' };

const AREA_WELCOME = '👋 Olá! Eu sou o *R9Hub*, o bot de preços da Estácio.\n\nDigite o *nome do curso* (ou parte dele) e eu te passo os valores.\nEx.: _direito_, _adm_, _análise de sistemas_';

const welcomeFor = (table: BotTable): Outgoing[] => [{ kind: 'text', body: table.scope === 'area' ? AREA_WELCOME : WELCOME }];

/** Lista de cursos para a busca, com paginação ("Ver mais"). */
const courseList = (table: BotTable, query: string, page: number): Outgoing[] => {
  const courses = optionsFor(table.offers, {}).courses;
  const found = searchCourses(courses, query);
  if (!found.length) {
    return [{ kind: 'text', body: `Não encontrei nenhum curso com "${cut(query, 40)}". 🤔\n\nTente só uma parte do nome, por exemplo: _adm_, _direito_, _enfermagem_.` }];
  }
  if (found.length === 1) return nextStep(table, { sel: { course: found[0] }, pl: -1 });

  const start = page * PAGE_SIZE;
  const slice = found.slice(start, start + PAGE_SIZE);
  const hasMore = found.length > start + PAGE_SIZE;
  const rows = slice.map(course => {
    const title = titleCase(course);
    return {
      id: encodeState(table, { sel: { course }, pl: -1 }),
      title: cut(title, 24),
      description: title.length > 24 ? cut(title, 72) : undefined,
    };
  });
  // O texto da busca vai no ID para a próxima página (ID até 200 caracteres).
  if (hasMore) rows.push({ id: `p:${page + 1}:${cut(query, 150)}`, title: 'Ver mais cursos ➡️', description: `${found.length - start - PAGE_SIZE} curso(s) a mais` });
  return [{
    kind: 'list',
    body: `Encontrei *${found.length}* cursos com "${cut(query, 40)}". Qual deles?`,
    button: 'Escolher curso',
    rows: rows.slice(0, LIST_MAX),
  }];
};

/** Botões (até 3) ou lista (até 10) para uma etapa. */
const choice = (body: string, button: string, options: Array<{ id: string; title: string; description?: string }>): Outgoing => {
  if (options.length <= 3 && options.every(o => !o.description && o.title.length <= 20)) {
    return { kind: 'buttons', body, buttons: options.map(o => ({ id: o.id, title: cut(o.title, 20) })) };
  }
  return {
    kind: 'list',
    body,
    button,
    rows: options.slice(0, LIST_MAX).map(o => ({ id: o.id, title: cut(o.title, 24), description: o.description && cut(o.description, 72) })),
  };
};

const scopeText = (scope: BonusScope) => (scope === 'first' ? 'só no 1º semestre' : 'no curso todo');

/** A bolsa extra escolhida, nos termos do cálculo. */
const resolveExtra = (offer: CourseOffer, extra?: BotExtra): ExtraBonus | null => {
  if (extra?.kind === 'sheet' && offer.negotiation) {
    return { pct: offer.negotiation.pct, name: '', scope: offer.negotiation.scope };
  }
  if (extra?.kind === 'pct' && extra.scope) return { pct: extra.pct / 100, name: extra.name ?? '', scope: extra.scope };
  return null;
};

const header = (sel: Selection, extra?: ExtraBonus | null) => {
  const parts = [
    sel.course && `🎓 *${titleCase(sel.course)}*`,
    [sel.shift && titleCase(sel.shift), sel.modality && (sel.modality === 'EAD' ? 'EAD' : titleCase(sel.modality))].filter(Boolean).join(' · '),
    sel.campus && `📍 ${titleCase(sel.campus)}`,
    sel.ingress && `🚪 ${ingressLabel(sel.ingress)}`,
    extra && `🎁 ${extra.name || 'Bolsa extra'} de ${formatPct(extra.pct)} ${scopeText(extra.scope)}`,
  ].filter(Boolean);
  return parts.join('\n');
};

/** Prefixo do item "Digitar % e nome": o bot passa a esperar o texto dessa conversa. */
const TYPE_EXTRA_PREFIX = 'd:';

const TYPE_EXTRA_PROMPT = '✏️ Digite o *percentual* e o *nome da bolsa*, numa mensagem só.\n\n'
  + 'Ex.: _15 Bolsa Indicação_ ou _12,5% Convênio Empresa_\n\nPara voltar à lista, digite *cancelar*.';

/** Lista "Tem bolsa extra?": sem, digitar, a da planilha (se houver) e percentuais. */
/**
 * Bolsa extra: só "Sem bolsa extra" ou "Digitar % e nome" (dois botões).
 * IDs antigos com a bolsa da planilha ou % da lista continuam valendo.
 */
const extraChoice = (table: BotTable, sel: Selection): Outgoing => ({
  kind: 'buttons',
  body: `${header(sel)}

Tem *bolsa extra*? (desconto a mais, sobre o valor da oferta)`,
  buttons: [
    { id: encodeState(table, { sel, extra: { kind: 'none' }, pl: -1 }), title: 'Sem bolsa extra' },
    { id: TYPE_EXTRA_PREFIX + encodeState(table, { sel, pl: -1 }), title: '✏️ Digitar % e nome' },
  ],
});

/** Prefixo da página seguinte da lista de unidades: "u:<página>:<estado>". */
const CAMPUS_PAGE_PREFIX = 'u:';

/**
 * Lista com mais de 10 opções, em páginas: 9 opções + "Ver mais"; a última volta ao começo.
 * `pageId(n)` = ID do item que abre a página n.
 */
const pagedChoice = (
  body: string,
  button: string,
  options: Array<{ id: string; title: string; description?: string }>,
  page: number,
  pageId: (page: number) => string,
): Outgoing => {
  if (options.length <= LIST_MAX) return choice(body, button, options);
  const pages = Math.ceil(options.length / PAGE_SIZE);
  const p = Math.min(Math.max(0, page), pages - 1);
  const slice = options.slice(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE);
  const left = options.length - (p + 1) * PAGE_SIZE;
  const more = left > 0
    ? { id: pageId(p + 1), title: 'Ver mais unidades ➡️', description: `Mais ${left} opção(ões)` }
    : { id: pageId(0), title: '⬅️ Voltar ao começo', description: 'Primeiras opções da lista' };
  return choice(body, button, [...slice, more]);
};

/** Pergunta o próximo item que falta (os que só têm uma opção já vêm marcados). */
const nextStep = (table: BotTable, raw: State, campusPage = 0): Outgoing[] => {
  const { offers } = table;
  const sel = normalizeSelection(offers, raw.sel);
  if (!sel.course) return welcomeFor(table);
  const st: State = { sel, extra: raw.extra, pl: raw.pl };
  const opts = optionsFor(offers, sel);
  const top = header(sel);
  const opt = (patch: Partial<Selection>, title: string, description?: string) =>
    ({ id: encodeState(table, { sel: { ...sel, ...patch }, pl: -1 }), title, description });

  if (!sel.shift) {
    return [choice(`${top}\n\nQual *turno*?`, 'Escolher turno', opts.shifts.map(v => opt({ shift: v }, titleCase(v))))];
  }
  if (!sel.modality) {
    return [choice(`${top}\n\nQual *modalidade*?`, 'Escolher modalidade',
      opts.modalities.map(v => opt({ modality: v }, v === 'EAD' ? 'EAD' : titleCase(v))))];
  }
  if (!sel.campus) {
    // Bot das unidades: nome curto da unidade no título e o nome do campus/polo embaixo.
    const area = table.scope === 'area';
    const options = opts.campuses.map(v => {
      const label = area ? campusLabel(v) : null;
      return opt({ campus: v }, label ?? titleCase(v), label ? titleCase(v) : undefined);
    });
    if (area) options.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
    const here = encodeState(table, { sel, pl: -1 });
    return [pagedChoice(`${top}\n\nQual *unidade*?`, 'Escolher unidade', options, campusPage, n => `${CAMPUS_PAGE_PREFIX}${n}:${here}`)];
  }
  // Forma de ingresso: normalizeSelection começa em Simplificado; aqui o vendedor confirma.
  if (raw.sel.ingress === undefined && opts.ingresses.length > 1) {
    return [choice(`${header({ ...sel, ingress: undefined })}\n\nQual a *forma de ingresso*?`, 'Escolher ingresso',
      opts.ingresses.map(k => opt({ ingress: k }, ingressLabel(k))))];
  }

  const offer = findOffer(offers, sel);
  if (!offer) return [{ kind: 'text', body: 'Não achei essa combinação na tabela. Digite o nome do curso para começar de novo.' }];

  // Bolsa extra: primeiro o %, depois (se não veio da planilha) onde ela vale.
  if (!st.extra || (st.extra.kind === 'sheet' && !offer.negotiation)) return [extraChoice(table, sel)];
  if (st.extra.kind === 'pct' && !st.extra.scope) {
    const { pct, name } = st.extra;
    const to = (scope: BonusScope) => encodeState(table, { sel, extra: { kind: 'pct', pct, name, scope }, pl: -1 });
    return [{
      kind: 'buttons',
      body: `${header(sel)}\n\nA ${name ? `*${name}*` : 'bolsa extra'} de *${formatPct(pct / 100)}* vale para:`,
      buttons: [{ id: to('first'), title: 'Só 1º semestre' }, { id: to('all'), title: 'Curso todo' }],
    }];
  }
  const extra = resolveExtra(offer, st.extra);

  const entry = parcelaLeveEntryOr(table.parcelaLeveEntry);
  if (st.pl < 0 && parcelaLeveAvailable(offer, entry)) {
    const base = computeQuote(offer, { extra, parcelaLeveEntry: entry });
    const rows = [0, ...PARCELA_LEVE_OPTIONS].map(n => {
      const q = computeQuote(offer, { extra, parcelaLeveMonths: n, parcelaLeveEntry: entry });
      const after = q.afterParcelaLeve?.firstSemester ?? q.afterParcelaLeve?.continuous;
      return {
        id: encodeState(table, { sel, extra: st.extra, pl: n }),
        title: n === 0 ? 'Sem Parcela Leve' : `Parcela Leve ${n}`,
        description: n === 0
          ? `${formatBRL(base.firstPayment)}/mês desde o início`
          : `${n}× ${formatBRL(entry)}, depois ${formatBRL(after ?? null)}/mês`,
      };
    });
    rows.push({
      id: encodeState(table, { sel, extra: st.extra, pl: COMPARE }),
      title: 'Com e sem (mês a mês)',
      description: `Os dois jeitos, com o nome dos meses (Parcela Leve ${COMPARISON_DEFAULT_PARCELA_LEVE})`,
    });
    return [{ kind: 'list', body: `${header(sel, extra)}\n\nVai usar *Parcela Leve*? (${formatBRL(entry)} nas primeiras mensalidades)`, button: 'Escolher', rows }];
  }
  return finalMessages(table, offer, { sel, extra: st.extra, pl: Math.max(0, st.pl) });
};

const finalMessages = (table: BotTable, offer: CourseOffer, st: State): Outgoing[] => {
  const compare = st.pl === COMPARE;
  const extra = resolveExtra(offer, st.extra);
  const entry = parcelaLeveEntryOr(table.parcelaLeveEntry);
  const quote = computeQuote(offer, { extra, parcelaLeveMonths: compare ? COMPARISON_DEFAULT_PARCELA_LEVE : st.pl, parcelaLeveEntry: entry });
  const template = compare
    ? COMPARISON_MESSAGE_TEMPLATE
    : table.template && table.template.trim() ? table.template : DEFAULT_MESSAGE_TEMPLATE;
  const text = renderMessage(template, quote);
  const buttons = [NEW_QUERY_BUTTON];
  if (parcelaLeveAvailable(offer, entry)) buttons.push({ id: encodeState(table, { sel: st.sel, extra: st.extra, pl: -1 }), title: 'Mudar Parcela Leve' });
  buttons.push({ id: encodeState(table, { sel: st.sel, pl: -1 }), title: 'Mudar bolsa extra' });
  return [
    { kind: 'text', body: text },
    { kind: 'buttons', body: '☝️ Encaminhe a mensagem acima para o candidato (segure a mensagem → Encaminhar).', buttons },
  ];
};

// ---------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------

const GREETINGS = new Set(['OI', 'OLA', 'OIE', 'BOM DIA', 'BOA TARDE', 'BOA NOITE', 'MENU', 'INICIO', 'AJUDA', 'HELP', 'COMECAR', 'NOVO', 'NOVA CONSULTA']);

const STALE: Outgoing[] = [{ kind: 'text', body: '🔄 A tabela de preços foi atualizada. Digite o nome do curso para começar de novo.' }];

export interface BotReply {
  messages: Outgoing[];
  /**
   * O que a conversa deve lembrar até a próxima mensagem de texto: um estado = esperando a bolsa
   * digitada; null = não espera mais nada; undefined = deixa como estava.
   */
  pending?: string | null;
}

/**
 * Resposta do bot para uma mensagem recebida. `pending` é o estado guardado quando o vendedor
 * escolheu "Digitar % e nome" (o servidor guarda por alguns minutos; null = nada esperado).
 */
export function replyTo(input: Incoming, table: BotTable | null, pending: string | null = null): BotReply {
  if (!table || !table.offers.length) {
    return { messages: [{ kind: 'text', body: 'A tabela de preços ainda não foi carregada. Tente de novo mais tarde. 🙏' }] };
  }
  if (input.type === 'other') return { messages: welcomeFor(table) };

  if (input.type === 'text') {
    const text = input.text.trim();
    const norm = normalize(text).replace(/[!?.,]/g, '').trim();
    // Esperando a bolsa digitada: com percentual, segue a conversa; sem, a espera acaba.
    if (pending) {
      const st = decodeState(table, pending);
      if (!st) return { messages: STALE, pending: null };
      if (norm === 'CANCELAR' || norm === 'VOLTAR') return { messages: nextStep(table, st), pending: null };
      const typed = parseExtraInput(text);
      if (typed) {
        return { messages: nextStep(table, { ...st, extra: { kind: 'pct', pct: typed.pct, name: typed.name || undefined }, pl: -1 }), pending: null };
      }
    }
    const after = pending ? null : undefined;
    if (!norm || GREETINGS.has(norm) || norm.length < 2) return { messages: welcomeFor(table), pending: after };
    return { messages: courseList(table, text, 0), pending: after };
  }

  // Resposta de botão ou lista
  const { id } = input;
  if (id === NEW_QUERY_BUTTON.id) return { messages: welcomeFor(table) };
  if (id.startsWith('p:')) {
    const [, page, ...rest] = id.split(':');
    return { messages: courseList(table, rest.join(':'), Math.max(0, Number(page) || 0)) };
  }
  if (id.startsWith(CAMPUS_PAGE_PREFIX)) {
    const [, page, ...rest] = id.split(':');
    const st = decodeState(table, rest.join(':'));
    if (!st) return { messages: STALE };
    return { messages: nextStep(table, st, Math.max(0, Number(page) || 0)) };
  }
  if (id.startsWith(TYPE_EXTRA_PREFIX)) {
    const stateId = id.slice(TYPE_EXTRA_PREFIX.length);
    if (!decodeState(table, stateId)) return { messages: STALE };
    return { messages: [{ kind: 'text', body: TYPE_EXTRA_PROMPT }], pending: stateId };
  }
  const st = decodeState(table, id);
  if (!st) return { messages: STALE };
  return { messages: nextStep(table, st) };
}

/**
 * Aviso da data da tabela, mandado antes da 1ª resposta do dia para cada número
 * (quem decide se é a primeira do dia é o servidor). Horário de Brasília.
 */
export function tableDateNotice(table: BotTable | null): Outgoing | null {
  const when = table?.uploaded_at ? formatUpdatedAt(table.uploaded_at, 'America/Sao_Paulo') : '';
  return when ? { kind: 'text', body: `📅 Tabela de preços atualizada em *${when}*.` } : null;
}
