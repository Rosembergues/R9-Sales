import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectBu, identify, parseFunil, parseRanking, shortPeriod, titleCase } from './parsers';
import { buildGroups } from './relatorio';
import { corDaMeta, dataPorExtenso, fmtDec1, fmtInt, fmtPct, fmtPct1, semanaDe } from './pptxFill';
import { milLabel, niceAxis } from './curveChart';
import type { ParsedReport, PdfPage, PdfText } from './types';

/** Página de mentira: cada texto com largura proporcional ao tamanho. */
const page = (texts: [string, number, number][]): PdfPage => ({
  width: 2000,
  height: 1800,
  paths: [],
  texts: texts.map(([str, x, y]): PdfText => ({ str, x, y, w: str.length * 10 })),
});

test('BU pelo filtro do PDF e, sem filtro claro, pelo nome do arquivo', () => {
  assert.equal(detectBu('PRESENCIAL', 'Funil.pdf'), 'pres');
  assert.equal(detectBu('DIGITAL', 'x.pdf'), 'dig');
  assert.equal(detectBu('PRESENCIAL', 'Funil Sava - BU PRES SEMI 26.4.pdf'), 'pres_semi');
  assert.equal(detectBu('Multiple selections', 'Funil - BU PRES + SEMI.pdf'), 'pres_semi');
  assert.equal(detectBu('All', 'Rankings DIGITAL 26.4.pdf'), 'dig');
  assert.equal(detectBu('All', 'relatorio.pdf'), null);
});

test('período curto e nomes de curso', () => {
  assert.equal(shortPeriod('2027.1'), '27.1');
  assert.equal(titleCase('ANÁLISES CLÍNICAS'), 'Análises Clínicas');
  assert.equal(titleCase('GESTÃO DE RECURSOS HUMANOS'), 'Gestão de Recursos Humanos');
});

test('identifica tipo, BU e período pelos filtros do topo', () => {
  const p = page([
    ['Funil de Captação - Sava', 345, 1703],
    ['PERIODO ACADEMICO', 219, 1632],
    ['BU / MODALIDADE', 460, 1632],
    ['2027.1', 223, 1587],
    ['PRESENCIAL', 465, 1587],
  ]);
  assert.deepEqual(identify(p, 'a.pdf'), { kind: 'funil', bu: 'pres', period: '2027.1' });
  assert.throws(() => identify(page([['Outro relatório', 10, 10]]), 'b.pdf'), /não é um dos relatórios/);
});

const FUNIL_HEADERS: [string, number][] = [
  ['ANTERIOR', 225], ['META', 405], ['ATUAL', 559], ['% META', 700], ['% AA', 824], ['AA', 936], ['META', 1015],
  ['ATUAL', 1120], ['AA', 1300], ['META', 1447], ['ATUAL', 1595], ['% META', 1753], ['% AA', 1924],
];

test('funil: valores vão para a coluna mais próxima, mesmo um pouco abaixo do rótulo', () => {
  const linha = (label: string, y: number, vals: string[]): [string, number, number][] => [
    [label, 49, y],
    ...vals.map((v, i): [string, number, number] => [v, FUNIL_HEADERS[i][1] + 20, y - 8]),
  ];
  const p = page([
    ...FUNIL_HEADERS.map(([s, x]): [string, number, number] => [s, x, 1179]),
    ...linha('INSC', 1137, ['431', '631', '426', '67%', '99%', '-', '-', '-', '459', '691', '426', '62%', '93%']),
    ...linha('CLAS', 1058, ['424', '628', '419', '67%', '99%', '98%', '99%', '98%', '452', '685', '419', '61%', '93%']),
    ...linha('M.FIN', 983, ['150', '116', '111', '95%', '74%', '35%', '19%', '26%', '165', '134', '111', '83%', '67%']),
    ...linha('M. ACAD', 909, ['127', '101', '94', '93%', '74%', '85%', '87%', '85%', '150', '118', '94', '80%', '63%']),
    // SAVA sem meta: as células vazias não existem no PDF
    ['SAVA', 51, 834], ['18', 274, 834], ['76', 581, 834], ['14%', 930, 834], ['81%', 1135, 834], ['20', 1303, 834], ['76', 1620, 834],
  ]);
  const f = parseFunil(p, 'f.pdf');
  assert.equal(f.rows['M.FIN'].atual, 111);
  assert.equal(f.rows['M.FIN'].finalMeta, 134);
  assert.equal(f.rows.INSC.convAtual, null);
  assert.equal(f.rows.SAVA.meta, null);
  assert.equal(f.rows.SAVA.atual, 76);
  assert.equal(f.rows.SAVA.finalAa, 20);
});

test('ranking: lê as unidades e calcula o movimento pela % meta D-7', () => {
  const headers: [string, number][] = [
    ['RKN', 992], ['AA', 1140], ['D-7', 1308], ['REAL', 1496], ['VAR D-7', 1681], ['META', 1902],
    ['% ATING AA', 2051], ['% ATING META D-7', 2218], ['% ATING META', 2476], ['PP', 2704],
  ];
  const linha = (nome: string, y: number, vals: string[]): [string, number, number][] => [
    [nome, 102, y],
    ...vals.map((v, i): [string, number, number] => [v, headers[i][1] + 30, y]),
  ];
  const p = page([
    ['UNIDADE', 64, 954],
    ...headers.map(([s, x]): [string, number, number] => [s, x, 954]),
    ...linha('RECREIO', 897, ['2', '59', '99', '121', '22', '145', '205.1%', '50.0%', '83.7%', '33.7']),
    ...linha('R9 - TAQUARA', 854, ['1', '98', '79', '98', '19', '277', '100.0%', '60.0%', '35.4%', '-24.6']),
    ...linha('Total', 811, ['', '157', '178', '219', '41', '422', '139.5%', '55.0%', '51.9%', '-3.1']),
  ]);
  const r = parseRanking(p, 'r.pdf');
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[1].unidade, 'R9 - TAQUARA');
  assert.equal(r.rows[1].pctMeta, 35.4);
  assert.equal(r.rows[0].movimento, 1); // era 2º pela % meta D-7, agora é 1º
  assert.equal(r.rows[1].movimento, -1);
  assert.equal(r.total.meta, 422);
});

test('blocos por BU: período mais novo primeiro, depois Presencial, Semi, Digital', () => {
  const vazio = { rows: {} } as never;
  const rep = (kind: 'funil' | 'ranking', bu: 'pres' | 'pres_semi' | 'dig', period: string) =>
    ({ fileName: `${kind}${bu}${period}`, report: { kind, bu, period, data: vazio } as ParsedReport });
  const g = buildGroups([rep('funil', 'dig', '2026.4'), rep('funil', 'pres_semi', '2026.4'), rep('ranking', 'pres', '2027.1'), rep('funil', 'pres', '2027.1')]);
  assert.deepEqual(g.map((x) => `${x.bu} ${x.period}`), ['pres 2027.1', 'pres_semi 2026.4', 'dig 2026.4']);
  assert.ok(g[0].funil && g[0].ranking);
});

test('formatos e cores do PowerPoint', () => {
  assert.equal(fmtInt(1400), '1.400');
  assert.equal(fmtInt(null), '–');
  assert.equal(fmtPct(37.6), '38%');
  assert.equal(fmtPct1(139.7), '139,7%');
  assert.equal(fmtDec1(-15.8), '-15,8');
  assert.equal(corDaMeta(100), '1A8F52');
  assert.equal(corDaMeta(85), 'C27C0E');
  assert.equal(corDaMeta(79.9), 'CF3F3F');
  assert.equal(dataPorExtenso('2026-11-30', true), '30 de Novembro de 2026');
  assert.equal(dataPorExtenso('2026-11-30'), '30 de novembro de 2026');
});

test('semana da curva vai de segunda a domingo', () => {
  assert.deepEqual(semanaDe('2026-11-30'), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.equal(semanaDe('2026-12-06')[0], '2026-11-30');
  assert.equal(semanaDe('2026-11-11')[0], '2026-11-09');
});

test('eixo da curva acumulada em "Mil"', () => {
  assert.deepEqual(niceAxis(215), { step: 100, top: 300 });
  assert.equal(milLabel(100, 100), '0,1 Mil');
  assert.equal(milLabel(50, 50), '0,05 Mil');
  assert.equal(niceAxis(0).top > 0, true);
});
