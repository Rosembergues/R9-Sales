import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shortPeriod, titleCase } from './labels';
import { corDaMeta, dataPorExtenso, fmtDec1, fmtInt, fmtPct, fmtPct1, semanaDe } from './pptxFill';
import { milLabel, niceAxis } from './curveChart';
import {
  curvaDoSistema, funilDoSistema, importacoesFaltando, rankingDoDetalhe, relatorioDoSistema,
  type ReportDetail, type Snapshot, type SnapshotStage,
} from './fromSystem';
import { curvaDoExcel, lerCurvaExcel } from './curvaExcel';
import { bomDiaDoSistema } from '../bomDia';

const snap = (
  goal_group: string, stage: SnapshotStage, reference_date: string,
  [aa, meta, atual, aa_final, meta_final]: (number | null)[], academic_period = '2027.1',
): Snapshot => ({ academic_period, goal_group, stage, reference_date, aa, meta, atual, aa_final, meta_final });

// Importação real de 07/12/2026 (Funil Sava - Met. Pres / Met. Semi / Met. Ao Vivo).
// O "Funil Sava - BU PRES" do mesmo dia é exatamente a soma dos três.
const DIA = '2026-12-07';
const BU_PRES_0712: Snapshot[] = [
  snap('graduacao_presencial', 'insc', DIA, [2165, 2800, 3273, 3224, 2956]),
  snap('graduacao_presencial', 'mfin', DIA, [44, 85, 63, 537, 138]),
  snap('graduacao_presencial', 'macad', DIA, [0, 0, 0, 507, 0]),
  snap('graduacao_semipresencial', 'insc', DIA, [301, 850, 506, 1481, 1030]),
  snap('graduacao_semipresencial', 'mfin', DIA, [75, 265, 74, 815, 362]),
  snap('graduacao_semipresencial', 'macad', DIA, [0, 0, 0, 749, 0]),
  snap('graduacao_aovivo', 'insc', DIA, [33, 94, 88, 110, 101]),
  snap('graduacao_aovivo', 'mfin', DIA, [6, 9, 1, 48, 13]),
  snap('graduacao_aovivo', 'macad', DIA, [0, 0, 0, 44, 0]),
];
const GRUPOS_PRES = ['graduacao_presencial', 'graduacao_semipresencial', 'graduacao_aovivo'];

test('funil da B.U. PRES. = soma de Presencial + Semi + Ao Vivo (bate com o PDF da BU)', () => {
  const f = funilDoSistema(BU_PRES_0712, GRUPOS_PRES, '2027.1', '2026-12-09')!;
  const insc = f.rows.INSC;
  assert.deepEqual([insc.anterior, insc.meta, insc.atual, insc.finalAa, insc.finalMeta], [2499, 3744, 3867, 4815, 4087]);
  assert.equal(Math.round(insc.pctMeta!), 103);
  assert.equal(Math.round(insc.finalPctMeta!), 95);
  assert.equal(insc.convAtual, null);
  const fin = f.rows['M.FIN'];
  // O PDF da BU mostra meta 358: o Power BI arredonda a soma; aqui é 85 + 265 + 9.
  assert.deepEqual([fin.anterior, fin.meta, fin.atual, fin.finalAa, fin.finalMeta], [125, 359, 138, 1400, 513]);
  assert.equal(Math.round(fin.pctMeta!), 38); // 38% no PDF
  assert.equal(Math.round(fin.finalPctMeta!), 27);
  // Conversão do M.FIN agora sobre os inscritos (sem CLAS): 138 / 3.867.
  assert.equal(fin.convAtual!.toFixed(2), '3.57');
  // 0 de 0 = 0%.
  assert.equal(f.rows['M.ACAD'].pctMeta, 0);
});

test('curva: valor do dia X = importação de X+1 − importação de X; buraco fica em branco', () => {
  const g = 'graduacao_ead';
  const s = (d: string, atual: number, meta: number) => snap(g, 'mfin', d, [atual, meta, atual, 300, 400]);
  const snaps = [
    s('2026-12-01', 109, 313), s('2026-12-02', 117, 329), s('2026-12-03', 122, 337),
    s('2026-12-07', 138, 359), s('2026-12-08', 147, 364),
    snap(g, 'macad', '2026-12-08', [0, 0, 70, 0, 97]),
  ];
  const c = curvaDoSistema(snaps, [g], '2027.1', '2026-12-09', '2027-03-31')!;
  assert.deepEqual(c.diaria.realizado, [
    { date: '2026-12-01', value: 8 },
    { date: '2026-12-02', value: 5 },
    { date: '2026-12-07', value: 9 },
  ]);
  assert.deepEqual(c.diaria.meta.map((p) => p.value), [16, 8, 5]);
  // Acumulada: do 1º dia com dado (30/11) até a data limite.
  assert.equal(c.acumulada.realizado[0].t, 0);
  assert.equal(c.acumulada.realizado[0].value, 109);
  assert.ok(c.acumulada.realizado.at(-1)!.t < 0.1);
  assert.deepEqual(c.acad, { realizado: 70, meta: 97, pctMeta: (70 / 97) * 100 });
  // Semana de 07 a 13/12 com reunião em 09/12: falta a importação de 09/12 (dia 08).
  assert.deepEqual(importacoesFaltando(snaps, [g], '2027.1', semanaDe('2026-12-07'), '2026-12-09'), ['2026-12-09']);
  assert.deepEqual(importacoesFaltando(snaps, [g], '2027.1', semanaDe('2026-11-30'), '2026-12-09'), ['2026-11-30', '2026-12-04', '2026-12-05', '2026-12-06']);
});

test('ranking inteiro do banco: movimento pela % meta D-7', () => {
  const r = rankingDoDetalhe({
    rows: [
      { unidade: 'A', rkn: 1, aa: 10, d7: 5, real: 9, var_d7: 4, meta: 8, pct_aa: 90, pct_meta_d7: 50, pct_meta: 112.5, pp: 62.5 },
      { unidade: 'R9 - TAQUARA', rkn: 2, aa: null, d7: 4, real: 4, var_d7: 0, meta: null, pct_aa: 0, pct_meta_d7: 90, pct_meta: 100, pp: 10 },
    ],
    total: { aa: 10, d7: 9, real: 13, var_d7: 4, meta: 8, pct_aa: 130, pct_meta_d7: 112, pct_meta: 162, pp: 50 },
  })!;
  assert.deepEqual(r.rows.map((x) => [x.unidade, x.movimento]), [['A', 1], ['R9 - TAQUARA', -1]]);
  assert.equal(r.rows[1].aa, null);
  assert.equal(r.total.real, 13);
  assert.equal(rankingDoDetalhe({ rows: [] }), null);
});

test('relatório do sistema: B.U. PRES. e B.U. DIG. com o período mais novo; técnico com FIN. DOC e cursos', () => {
  const tec = 'tecnico_presencial';
  const snaps: Snapshot[] = [
    ...BU_PRES_0712,
    snap('graduacao_ead', 'mfin', '2026-12-07', [163, 131, 122, 165, 134], '2026.4'),
    // Período velho do digital (sem importação recente) não entra.
    snap('graduacao_ead', 'mfin', '2026-09-01', [1, 1, 1, 1, 1], '2026.3'),
    snap(tec, 'insc', DIA, [96, 76, 59, 260, 248]),
    snap(tec, 'mfin', DIA, [29, 27, 19, 88, 91]),
    snap(tec, 'findoc', DIA, [6, 2, 12, 82, 88]),
    snap(tec, 'macad', DIA, [0, 0, 0, 70, 75]),
  ];
  const details: ReportDetail[] = [
    {
      report: 'ranking_unidades', scope: 'bu_digital', academic_period: '2026.4', reference_date: DIA,
      data: { rows: [{ unidade: 'R9 - TAQUARA', rkn: 2, real: 131, pct_meta_d7: 91.3 }], total: { real: 1012 } },
    },
    // Ranking de outro período não vale para o 2026.4.
    { report: 'ranking_unidades', scope: 'bu_presencial', academic_period: '2026.4', reference_date: DIA, data: { rows: [{ unidade: 'X' }], total: {} } },
    {
      report: 'tecnico_cursos', scope: tec, academic_period: '2027.1', reference_date: DIA,
      data: { cursos: [{ curso: 'ADMINISTRAÇÃO', insc: 11, fin: 5, fin_doc: 3, acad: 0 }, { curso: 'RADIOLOGIA', insc: 21, fin: 6, fin_doc: 4, acad: 0 }] },
    },
  ];
  const r = relatorioDoSistema({ snaps, details, deadlines: {}, dataIso: '2026-12-09', semana: semanaDe('2026-12-09') });
  assert.deepEqual(r.grupos.map((g) => g.curvaExcel), [null, null]);
  const comExcel = relatorioDoSistema({
    snaps, details, deadlines: {}, dataIso: '2026-12-09', semana: semanaDe('2026-12-09'),
    curvasExcel: [lerCurvaExcel('e.xlsx', excelCurva('DIGITAL (BU) + EAD (MODALIDADE)', null, '2026.4', [[serial('2026-12-08'), 1, 2, 5]]))],
  });
  assert.equal(comExcel.relatorio.grupos[0].curva?.fonte, undefined);
  assert.equal(comExcel.relatorio.grupos[1].curva?.fonte, 'excel');
  assert.deepEqual(comExcel.grupos[1].curvaExcel, ['ead']);
  assert.deepEqual(comExcel.relatorio.grupos[1].curva?.diaria.realizado, [{ date: '2026-12-08', value: 5 }]);
  assert.deepEqual(r.relatorio.grupos.map((g) => `${g.bu} ${g.period}`), ['pres 2027.1', 'dig 2026.4']);
  assert.equal(r.relatorio.grupos[0].ranking, undefined);
  assert.equal(r.relatorio.grupos[1].ranking?.rows[0].real, 131);
  assert.deepEqual(r.grupos.map((g) => [g.funil, g.ranking]), [[DIA, null], [DIA, DIA]]);
  const t = r.relatorio.tecnico!.data;
  assert.equal(t.rows['FIN. DOC'].atual, 12);
  assert.equal(Math.round(t.rows['FIN. DOC'].convAtual!), 63); // 12 / 19, como no PDF
  assert.equal(Math.round(t.rows.FIN.convAtual!), 32); // 19 / 59
  assert.deepEqual(t.cursos.map((c) => c.curso), ['Radiologia', 'Administração']);
  // Reunião muito depois da última importação: nada entra.
  const tarde = relatorioDoSistema({ snaps, details, deadlines: {}, dataIso: '2027-01-30', semana: semanaDe('2027-01-30') });
  assert.deepEqual(tarde.semDadoRecente, ['pres', 'dig']);
  assert.equal(tarde.relatorio.tecnico, undefined);
});

// Excel do "Exportar dados" do visual Curva Funil (uma modalidade por arquivo).
const excelCurva = (incluidos: string, excluidos: string | null, period: string, linhas: unknown[][]) => [
  [`Filtros aplicados:\nIncluídos (1) ${incluidos}\n${excluidos ? `Excluídos (2) ${excluidos}\n` : ''}ETAPA é MAT. FIN\nEscolha o sub eixo: é MODALIDADE\nP_ACAD é ${period}\nNOM_CAMPUS_PAI é R9 - TAQUARA\nEscolha o Eixo é MARCA`],
  ['Data', 'ANTERIOR', 'META', 'REALIZADO'],
  ...linhas,
];
const serial = (iso: string) => Date.parse(iso) / 86400000 + 25569;

test('Excel da Curva Funil: BU, período e modalidade pelos filtros; soma das modalidades', () => {
  const pres = lerCurvaExcel('data (11).xlsx', excelCurva(
    'PRESENCIAL (BU)', 'PRESENCIAL (BU) + AO VIVO (MODALIDADE), PRESENCIAL (BU) + SEMIPRESENCIAL (MODALIDADE)', '2027.1',
    [[serial('2026-12-07'), 2, 4.4, 6], [serial('2026-12-08'), 7, 12.2, null], [serial('2026-12-09'), 3, 6.1, null], [serial('2026-12-31'), 0, 1, null]],
  ));
  assert.deepEqual([pres.bu, pres.period, pres.modalidade], ['pres', '2027.1', 'presencial']);
  assert.deepEqual(pres.dias[0], { date: '2026-12-07', aa: 2, meta: 4.4, real: 6 });
  const semi = lerCurvaExcel('data (12).xlsx', excelCurva(
    'PRESENCIAL (BU)', 'PRESENCIAL (BU) + AO VIVO (MODALIDADE), PRESENCIAL (BU) + PRESENCIAL (MODALIDADE)', '2027.1',
    [[serial('2026-12-07'), 1, 1.6, 3], [serial('2026-12-08'), 3, 5.8, 4]],
  ));
  assert.equal(semi.modalidade, 'semipresencial');
  const ead = lerCurvaExcel('data (14).xlsx', excelCurva('DIGITAL (BU) + EAD (MODALIDADE)', null, '2026.4', [[serial('2026-12-08'), 1, 1, 0]]));
  assert.deepEqual([ead.bu, ead.period, ead.modalidade], ['dig', '2026.4', 'ead']);
  assert.throws(() => lerCurvaExcel('x.xlsx', [['Data', 'Valor']]), /Curva Funil/);
  assert.throws(() => lerCurvaExcel('i.xlsx', excelCurva('PRESENCIAL (BU)', null, '2027.1', []).map((l, i) => (i === 0 ? [String(l[0]).replace('MAT. FIN', 'INSC')] : l))), /etapa INSC/);

  const c = curvaDoExcel([pres, semi], '2026-12-09', '2026-12-31')!;
  // Meta e anterior em todos os dias; realizado até o último dia com venda antes da reunião (08/12), sem venda = 0.
  assert.deepEqual(c.diaria.meta.slice(0, 3), [{ date: '2026-12-07', value: 6 }, { date: '2026-12-08', value: 18 }, { date: '2026-12-09', value: 6 }]);
  assert.deepEqual(c.diaria.realizado, [{ date: '2026-12-07', value: 9 }, { date: '2026-12-08', value: 4 }]);
  assert.equal(c.acumulada.meta.at(-1)!.t, 1);
  assert.equal(Math.round(c.acumulada.meta.at(-1)!.value), 31);
  assert.equal(c.acumulada.realizado.at(-1)!.value, 13);
  // Corte comum a todos os Excel: o EAD sem venda em 08/12 mostra 0, não branco.
  assert.deepEqual(curvaDoExcel([ead], '2026-12-09', undefined, '2026-12-08')!.diaria.realizado, [{ date: '2026-12-08', value: 0 }]);
});

test('Bom Dia pelo sistema: linha M.FIN da BU (meta até a data, atual e meta final)', () => {
  const snaps = [...BU_PRES_0712, snap('graduacao_ead', 'mfin', '2026-12-05', [150, 120, 110, 165, 134], '2026.4')];
  assert.deepEqual(bomDiaDoSistema(snaps, 'presencial', '2026-12-09'), {
    bu: 'presencial', academicPeriod: '2027.1', metaFinal: 513, metaDoDia: 359, realizado: 138, importacao: DIA,
  });
  // Sem importação do dia: usa a última até a data.
  assert.equal(bomDiaDoSistema(snaps, 'digital', '2026-12-09')?.importacao, '2026-12-05');
  assert.equal(bomDiaDoSistema(snaps, 'digital', '2026-12-04'), null);
});

test('período curto e nomes de curso', () => {
  assert.equal(shortPeriod('2027.1'), '27.1');
  assert.equal(titleCase('ANÁLISES CLÍNICAS'), 'Análises Clínicas');
  assert.equal(titleCase('GESTÃO DE RECURSOS HUMANOS'), 'Gestão de Recursos Humanos');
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
