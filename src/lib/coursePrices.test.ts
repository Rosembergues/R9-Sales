import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  daysAgoText,
  formatUpdatedAt,
  COMPARISON_MESSAGE_TEMPLATE,
  comparisonText,
  computeParcelaLeve,
  parcelaLeveEntryOr,
  defaultStartMonth,
  computeQuote,
  findOffer,
  normalizeBrPhone,
  normalizeSelection,
  optionsFor,
  parseCoursePriceSheet,
  parseNegotiation,
  parseOfferTerms,
  renderMessage,
  renderTemplate,
  searchCourses,
  titleCase,
  whatsappLink,
} from './coursePrices';

const HEADER = [
  'UF', 'NOME DO CAMPUS', 'COD CURSO', 'NOME DO CURSO', 'TURNO', 'GRAU ACADEMICO', 'MODALIDADE', 'MENSALIDADE INTEGRAL',
  'OFERTA VEST', 'OFERTA MSV', 'OFERTA TE', 'OFERTA REAB', 'COD_CURSO_ALTERADO', 'NOME DA BOLSA NEGOCIACAO', 'BOLSA NEGOCIACAO', 'DURACAO',
];
const POLO = 'POLO R9 - TAQUARA - RJ';
const CAMPUS = 'R9 - TAQUARA';
const SHEET = [
  HEADER,
  ['RJ', POLO, 7329, 'ADMINISTRACAO', 'VIRTUAL', 'BACHARELADO', 'EAD', '535.3', '159 1°S + 199 CT', '159 1°S + 199 CT', '129 CT', '129 CT', 'NAO', 'BOLSA NEGOCIACAO EAD 26.4 10% 1ºS', '10% 1°S', 8],
  // Código antigo: só reabertura, e não pode tomar o lugar do atual.
  ['RJ', POLO, 2, 'ADMINISTRACAO', 'VIRTUAL', 'BACHARELADO', 'EAD', '535.3', '-', '-', '-', '180 CT', 'SIM', null, null, 8],
  ['RJ', CAMPUS, 2, 'ADMINISTRACAO', 'MANHÃ', 'BACHARELADO', 'PRESENCIAL', '1622.91', '60% CT', '60% CT', '70% CT', '70% CT', 'NAO', 'BOLSA NEGOCIACAO PRES 27.1 10% 1ºS', '10% 1°S', 8],
  ['RJ', CAMPUS, 2, 'ADMINISTRACAO', 'NOITE', 'BACHARELADO', 'PRESENCIAL', '1475.33', '55% CT', '55% CT', '70% CT', '55% CT', 'NAO', null, '-', 8],
  ['RJ', POLO, 7413, 'ADMINISTRACAO', 'NOITE', 'BACHARELADO', 'SEMIPRESENCIAL', '964.71', '269 1°S + 329 CT', '269 1°S + 329 CT', '269 1°S + 329 CT', '269 1°S + 329 CT', 'NAO', 'BOLSA NEGOCIACAO SEMI 27.1 10% CT', '10% CT', 8],
  ['RJ', POLO, 4500, 'HISTORIA - FORMACAO PEDAGOGICA', 'VIRTUAL', 'LICENCIATURA', 'EAD', '347.0', '-', '-', '129 CT', '129 CT', 'NAO', null, null, 3],
  [null, null, null, null],
];

const parsed = parseCoursePriceSheet(SHEET, 'td.xlsx', 'TD.13');

test('formatos de oferta da planilha', () => {
  assert.deepEqual(parseOfferTerms('169 CT'), { label: '169 CT', first: null, ct: { kind: 'value', value: 169 } });
  assert.deepEqual(parseOfferTerms('179 1°S + 219 CT')?.first, { kind: 'value', value: 179 });
  assert.deepEqual(parseOfferTerms('55% 1°S + 50% CT'), {
    label: '55% 1°S + 50% CT', first: { kind: 'pct', pct: 0.55 }, ct: { kind: 'pct', pct: 0.5 },
  });
  assert.deepEqual(parseOfferTerms('63,95% CT')?.ct, { kind: 'pct', pct: 0.6395 });
  assert.equal(parseOfferTerms('-'), null);
  assert.equal(parseOfferTerms(null), null);
});

test('bolsa de negociação: 1º semestre ou curso todo', () => {
  assert.deepEqual(parseNegotiation('10% 1°S', 'Bolsa N'), { name: 'Bolsa N', pct: 0.1, scope: 'first' });
  assert.equal(parseNegotiation('10% CT', null)?.scope, 'all');
  assert.equal(parseNegotiation('-', null), null);
});

test('leitura: uma oferta por forma de ingresso; código antigo não substitui o atual', () => {
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.sourceRows, 6);
  const eadAdm = parsed.offers.filter(o => o.courseName === 'ADMINISTRACAO' && o.modality === 'EAD');
  assert.deepEqual(eadAdm.map(o => o.ingress).sort(), ['MSV', 'REAB', 'TE', 'VEST']);
  assert.equal(eadAdm.find(o => o.ingress === 'REAB')?.terms.label, '129 CT');
  // História só tem TE e REAB.
  assert.deepEqual(parsed.offers.filter(o => o.courseName.startsWith('HISTORIA')).map(o => o.ingress), ['TE', 'REAB']);
});

test('planilha sem cabeçalho conhecido vira erro, não tabela vazia silenciosa', () => {
  const bad = parseCoursePriceSheet([['A', 'B'], [1, 2]], 'x.xlsx', 'x');
  assert.equal(bad.offers.length, 0);
  assert.equal(bad.errors.length, 1);
});

test('selects encadeados só mostram combinações que existem', () => {
  const opts = optionsFor(parsed.offers, { course: 'ADMINISTRACAO' });
  assert.deepEqual(opts.shifts, ['MANHÃ', 'NOITE', 'VIRTUAL']);
  assert.deepEqual(optionsFor(parsed.offers, { course: 'ADMINISTRACAO', shift: 'NOITE' }).modalities, ['PRESENCIAL', 'SEMIPRESENCIAL']);
  assert.deepEqual(optionsFor(parsed.offers, { course: 'ADMINISTRACAO', shift: 'MANHÃ' }).modalities, ['PRESENCIAL']);
});

test('seleção marca sozinha o que só tem uma opção e começa em Simplificado', () => {
  const sel = normalizeSelection(parsed.offers, { course: 'ADMINISTRACAO', shift: 'VIRTUAL' });
  assert.deepEqual(sel, { course: 'ADMINISTRACAO', shift: 'VIRTUAL', modality: 'EAD', campus: POLO, ingress: 'VEST' });
  // Trocar o turno limpa a modalidade que não existe mais.
  const changed = normalizeSelection(parsed.offers, { ...sel, shift: 'NOITE' });
  assert.equal(changed.modality, undefined);
  // História não tem vestibular: começa na primeira que houver.
  assert.equal(normalizeSelection(parsed.offers, { course: 'HISTORIA - FORMACAO PEDAGOGICA' }).ingress, 'TE');
});

test('valores: fixo, percentual sobre a integral e bolsa extra', () => {
  const ead = findOffer(parsed.offers, normalizeSelection(parsed.offers, { course: 'ADMINISTRACAO', shift: 'VIRTUAL' }))!;
  const q = computeQuote(ead);
  assert.equal(q.firstSemester, 159);
  assert.equal(q.continuous, 199);
  assert.equal(q.firstPayment, 159);

  const pres = findOffer(parsed.offers, normalizeSelection(parsed.offers, { course: 'ADMINISTRACAO', shift: 'MANHÃ' }))!;
  const qp = computeQuote(pres);
  assert.equal(qp.firstSemester, null);
  assert.equal(qp.continuous, 649.16); // 1622,91 × 40%

  // Bolsa extra no 1º semestre sobre oferta só contínua: cria condição de 1º semestre.
  const qx = computeQuote(pres, { pct: 0.1, name: 'Bolsa negociação', scope: 'first' });
  assert.equal(qx.firstSemester, 584.24);
  assert.equal(qx.continuous, 649.16);
  // No curso todo: tudo cai 10%.
  const qa = computeQuote(ead, { pct: 0.1, name: '', scope: 'all' });
  assert.equal(qa.firstSemester, 143.1);
  assert.equal(qa.continuous, 179.1);
});

test('texto: variáveis, linha vazia some, nome opcional', () => {
  assert.equal(renderTemplate('A {x}\n{vazio}\nB {desconhecida}', { x: '1', vazio: '' }), 'A 1\nB {desconhecida}');
  const ead = findOffer(parsed.offers, normalizeSelection(parsed.offers, { course: 'ADMINISTRACAO', shift: 'VIRTUAL' }))!;
  const text = renderMessage('', computeQuote(ead), { candidateName: 'maria silva' });
  assert.match(text, /^Olá, Maria! Tudo bem\?/);
  assert.match(text, /\*Administração\* \(Bacharelado\)/);
  assert.match(text, /1º semestre: \*R\$\s159,00\*\/mês/);
  assert.match(text, /Demais semestres: \*R\$\s199,00\*\/mês/);
  assert.doesNotMatch(text, /🎁/); // sem bolsa extra, a linha some
  assert.match(renderMessage('', computeQuote(ead)), /^Olá! Tudo bem\?/);
});

test('telefone e link do WhatsApp', () => {
  assert.equal(normalizeBrPhone('(21) 99876-5432'), '21998765432');
  assert.equal(normalizeBrPhone('+55 21 99876-5432'), '21998765432');
  assert.equal(normalizeBrPhone('2133334444'), '2133334444');
  assert.equal(normalizeBrPhone('99876-5432'), null);
  assert.equal(whatsappLink('21 99876-5432', 'Olá & até'), 'https://wa.me/5521998765432?text=Ol%C3%A1%20%26%20at%C3%A9');
  assert.equal(whatsappLink('', 'oi'), 'https://wa.me/?text=oi');
});

test('busca de curso sem acento e por palavras', () => {
  const courses = optionsFor(parsed.offers, {}).courses;
  assert.deepEqual(searchCourses(courses, 'história pedag'), ['HISTORIA - FORMACAO PEDAGOGICA']);
  assert.deepEqual(searchCourses(courses, 'adm'), ['ADMINISTRACAO']);
});

test('nomes com acento e siglas para o texto do candidato', () => {
  assert.equal(titleCase('GESTAO PUBLICA'), 'Gestão Pública');
  assert.equal(titleCase('GOVERNANCA DE IA & AUDITORIA ALGORITMICA'), 'Governança de IA & Auditoria Algorítmica');
  assert.equal(titleCase('POLO R9 - TAQUARA - RJ'), 'Polo R9 - Taquara - RJ');
  assert.equal(titleCase('MANHÃ'), 'Manhã');
});

test('Parcela Leve: fórmula do regulamento (item 9.4)', () => {
  // Exemplo do próprio regulamento: integral R$ 500, 48 meses, Parcela Leve 3.
  const reg = computeParcelaLeve(500, 48, 3)!;
  assert.equal(reg.diluted, 1263);
  assert.equal(reg.installments, 45);
  assert.equal(reg.installment, 28.07);
  // Direito: integral R$ 2.164,52, 60 meses; o site mostra R$ 109,76 na Parcela Leve 3.
  assert.equal(computeParcelaLeve(2164.52, 60, 1)!.installment, 35.35);
  assert.equal(computeParcelaLeve(2164.52, 60, 2)!.installment, 71.91);
  assert.equal(computeParcelaLeve(2164.52, 60, 3)!.installment, 109.76);
  assert.equal(computeParcelaLeve(2164.52, 60, 0), null);
});

test('Parcela Leve na cotação: R$ 79 no início, parcela somada depois', () => {
  const pres = findOffer(parsed.offers, normalizeSelection(parsed.offers, { course: 'ADMINISTRACAO', shift: 'MANHÃ' }))!;
  // 1622,91 integral, 8 semestres = 48 meses, 60% CT → 649,16
  const q = computeQuote(pres, { parcelaLeveMonths: 2 });
  assert.equal(q.firstPayment, 79);
  assert.equal(q.parcelaLeve?.installment, 67.13); // (1622,91 − 79) × 2 ÷ 46
  assert.equal(q.afterParcelaLeve?.continuous, 716.29); // 649,16 + 67,13
  assert.equal(q.continuous, 649.16); // valor sem a parcela continua disponível
  const text = renderMessage('', q);
  assert.match(text, /2 primeiras mensalidades: \*R\$\s79,00\*/);
  assert.match(text, /Demais mensalidades: \*R\$\s716,29\*/);
  assert.match(text, /diluída em 46 parcelas de R\$\s67,13/);
  // Sem Parcela Leve, nenhuma linha dela no texto.
  assert.doesNotMatch(renderMessage('', computeQuote(pres)), /Parcela Leve/);
});

test('Parcela Leve com 1º semestre diferente e bolsa extra', () => {
  const ead = findOffer(parsed.offers, normalizeSelection(parsed.offers, { course: 'ADMINISTRACAO', shift: 'VIRTUAL' }))!;
  const q = computeQuote(ead, { parcelaLeveMonths: 1, extra: { pct: 0.1, name: 'B', scope: 'all' } });
  // 535,30 integral, 48 meses → (535,30 − 79) ÷ 47 = 9,71; 159 e 199 com 10% → 143,10 e 179,10
  assert.equal(q.parcelaLeve?.installment, 9.71);
  assert.deepEqual(q.afterParcelaLeve, { firstSemester: 152.81, continuous: 188.81 });
});

test('texto mês a mês: com e sem Parcela Leve, com o nome dos meses', () => {
  const pres = findOffer(parsed.offers, normalizeSelection(parsed.offers, { course: 'ADMINISTRACAO', shift: 'MANHÃ' }))!;
  // Sem Parcela Leve escolhida, o comparativo usa a 3: (1622,91 − 79) × 3 ÷ 45 = 102,93 → 649,16 + 102,93
  // (formatBRL usa espaço não separável depois do R$)
  assert.equal(comparisonText(computeQuote(pres), 1).replace(/ /g, ' '), [
    '*Com Parcela Leve*',
    'Os 3 primeiros meses *R$ 79,00* cada (Janeiro, Fevereiro e Março)',
    'Aí de Abril a Junho vai pagar *R$ 752,09*',
    'E de Julho ao fim do curso vai pagar *R$ 752,09*',
    '',
    '*Sem Parcela Leve*',
    '*R$ 649,16* nos 6 primeiros meses (de Janeiro a Junho)',
    '*R$ 649,16* no restante do curso (de Julho ao fim)',
  ].join('\n'));
  // Parcela Leve 1 escolhida, começando em agosto: os meses dão a volta no ano.
  const pl1 = comparisonText(computeQuote(pres, { parcelaLeveMonths: 1 }), 8);
  assert.match(pl1, /O primeiro mês \*R\$\s79,00\* \(Agosto\)/);
  assert.match(pl1, /Aí de Setembro a Janeiro vai pagar/);
  assert.match(pl1, /E de Fevereiro ao fim do curso/);
});

test('texto mês a mês com 1º semestre diferente e no modelo completo', () => {
  const ead = findOffer(parsed.offers, normalizeSelection(parsed.offers, { course: 'ADMINISTRACAO', shift: 'VIRTUAL' }))!;
  const text = renderMessage(COMPARISON_MESSAGE_TEMPLATE, computeQuote(ead, { parcelaLeveMonths: 2 }), { candidateName: 'ana', startMonth: 1 });
  // 159 no 1º semestre e 199 depois; parcela (535,30 − 79) × 2 ÷ 46 = 19,84
  assert.match(text, /Olá, Ana!/);
  assert.match(text, /Os 2 primeiros meses \*R\$\s79,00\* cada \(Janeiro e Fevereiro\)/);
  assert.match(text, /Aí de Março a Junho vai pagar \*R\$\s178,84\*/);
  assert.match(text, /E de Julho ao fim do curso vai pagar \*R\$\s218,84\*/);
  assert.match(text, /\*R\$\s159,00\* nos 6 primeiros meses/);
  assert.match(text, /\*R\$\s199,00\* no restante do curso/);
});

test('mês da 1ª mensalidade sugerido pela data', () => {
  assert.equal(defaultStartMonth(new Date(2026, 11, 7)), 1); // dezembro → janeiro
  assert.equal(defaultStartMonth(new Date(2027, 4, 10)), 7); // maio → julho
  assert.equal(defaultStartMonth(new Date(2027, 1, 10)), 2); // fevereiro → fevereiro
});

test('data da tabela: "dd/mm/aaaa às hh:mm" no fuso pedido, e hoje/ontem/há N dias', () => {
  assert.equal(formatUpdatedAt('2026-12-07T16:20:00Z', 'America/Sao_Paulo'), '07/12/2026 às 13:20');
  assert.equal(formatUpdatedAt('2026-12-08T01:05:00Z', 'America/Sao_Paulo'), '07/12/2026 às 22:05');
  assert.equal(formatUpdatedAt('lixo'), '');
  const now = new Date(2026, 11, 7, 18, 0);
  assert.equal(daysAgoText(new Date(2026, 11, 7, 8, 0).toISOString(), now), 'hoje');
  assert.equal(daysAgoText(new Date(2026, 11, 6, 23, 0).toISOString(), now), 'ontem');
  assert.equal(daysAgoText(new Date(2026, 10, 30, 9, 0).toISOString(), now), 'há 7 dias');
});

test('valor da Parcela Leve configurável: fórmula, cotação e mês a mês', () => {
  // (2164,52 − 89) × 3 ÷ 57 = 109,24
  assert.equal(computeParcelaLeve(2164.52, 60, 3, 89)!.installment, 109.24);
  assert.equal(computeParcelaLeve(80, 60, 3, 89), null); // integral menor que a entrada
  const pres = findOffer(parsed.offers, normalizeSelection(parsed.offers, { course: 'ADMINISTRACAO', shift: 'MANHÃ' }))!;
  const q = computeQuote(pres, { parcelaLeveMonths: 2, parcelaLeveEntry: 89 });
  assert.equal(q.firstPayment, 89);
  assert.equal(q.parcelaLeveEntry, 89);
  assert.match(renderMessage('', q), /2 primeiras mensalidades: \*R\$\s89,00\*/);
  // O comparativo mês a mês usa o mesmo valor, mesmo sem Parcela Leve escolhida.
  assert.match(comparisonText(computeQuote(pres, { parcelaLeveEntry: 89 }), 1), /Os 3 primeiros meses \*R\$\s89,00\*/);
  // Sem valor configurado (ou inválido), R$ 79.
  assert.equal(computeQuote(pres, { parcelaLeveMonths: 2 }).firstPayment, 79);
  assert.equal(parcelaLeveEntryOr(null), 79);
  assert.equal(parcelaLeveEntryOr('0'), 79);
  assert.equal(parcelaLeveEntryOr('89,9'), 89.9);
  assert.equal(parcelaLeveEntryOr(99), 99);
});
