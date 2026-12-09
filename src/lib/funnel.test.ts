import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FUNNEL_UNITS, FunnelSnapshot, buildUnitView, remainingDaysUntil } from './funnel';
import { numbersDate } from './dates';

const snap = (group: string, stage: FunnelSnapshot['stage'], date: string, atual: number, extra: Partial<FunnelSnapshot> = {}): FunnelSnapshot => ({
  academic_period: '2027.1', goal_group: group, stage, reference_date: date,
  aa: 10, meta: 20, atual, aa_final: 100, meta_final: 200, ...extra,
});

const bu = FUNNEL_UNITS.find(u => u.key === 'bu_presencial')!;
const pres = FUNNEL_UNITS.find(u => u.key === 'graduacao_presencial')!;

test('dias restantes iguais aos da home (data limite − data do relatório)', () => {
  assert.equal(remainingDaysUntil('2026-12-09', '2026-12-09'), 0);
  assert.equal(remainingDaysUntil('2026-12-09', '2026-12-19'), 10);
  assert.equal(remainingDaysUntil('2026-12-20', '2026-12-18'), 0);
  assert.equal(remainingDaysUntil('2026-12-09', undefined), null);
});

test('D-7, meta dia e pacing de uma modalidade', () => {
  const snaps = [
    snap('graduacao_presencial', 'mfin', '2026-12-02', 54),
    snap('graduacao_presencial', 'mfin', '2026-12-09', 68),
  ];
  const v = buildUnitView(snaps, pres, '2026-12-09', { '2027.1': '2026-12-19' });
  const r = v.rows[0];
  assert.equal(v.remainingDays, 10);
  assert.equal(r.last7, 14);
  assert.equal(r.pacing, (200 - 68) / 10); // ritmo necessário
  assert.equal(r.realPerDay, 2); // 14 em 7 dias = 2/dia
  assert.equal(r.metaDia, 0); // sem Excel: meta do Power BI não subiu (20 → 20)
  assert.equal(r.metaDiaSource, 'powerbi');
});

test('D-7 usa o último snapshot até 7 dias antes (pula dias sem relatório)', () => {
  const snaps = [
    snap('graduacao_presencial', 'insc', '2026-12-01', 40),
    snap('graduacao_presencial', 'insc', '2026-12-03', 45),
    snap('graduacao_presencial', 'insc', '2026-12-09', 60),
  ];
  const r = buildUnitView(snaps, pres, '2026-12-09', {}).rows[0];
  assert.equal(r.last7, 20);
  assert.equal(r.baseDate, '2026-12-01');
  assert.equal(r.pacing, null); // sem data limite
});

test('BU soma as modalidades; sem histórico, D-7 fica vazio', () => {
  const snaps = [
    snap('graduacao_presencial', 'mfin', '2026-12-09', 66),
    snap('graduacao_semipresencial', 'mfin', '2026-12-09', 83),
    snap('graduacao_aovivo', 'mfin', '2026-12-09', 2, { meta_final: null }),
  ];
  const r = buildUnitView(snaps, bu, '2026-12-09', { '2027.1': '2026-12-18' }).rows[0];
  assert.equal(r.atual, 151);
  assert.equal(r.aa, 30);
  assert.equal(r.metaFinal, null);
  assert.equal(r.last7, null);
});

test('data escolhida no passado ignora snapshots posteriores', () => {
  const snaps = [
    snap('graduacao_presencial', 'mfin', '2026-12-02', 54),
    snap('graduacao_presencial', 'mfin', '2026-12-09', 68),
  ];
  const v = buildUnitView(snaps, pres, '2026-12-05', {});
  assert.equal(v.date, '2026-12-02');
  assert.equal(v.rows[0].atual, 54);
});

test('Meta Dia de Mat Fin vem do Excel (como a home); Inscritos da subida da meta do Power BI', () => {
  const snaps = [
    snap('graduacao_presencial', 'mfin', '2026-12-08', 65, { meta: 88 }),
    snap('graduacao_presencial', 'mfin', '2026-12-09', 66, { meta: 90 }),
    snap('graduacao_semipresencial', 'mfin', '2026-12-08', 80, { meta: 275 }),
    snap('graduacao_semipresencial', 'mfin', '2026-12-09', 83, { meta: 281 }),
    snap('graduacao_presencial', 'insc', '2026-12-07', 3273, { meta: 2800 }),
    snap('graduacao_presencial', 'insc', '2026-12-09', 3281, { meta: 2819 }),
  ];
  const excel = [
    { period: '2027.1', group: 'graduacao_presencial', date: '2026-12-09', target: 2.5 },
    { period: '2027.1', group: 'graduacao_semipresencial', date: '2026-12-09', target: 5 },
    { period: '2027.1', group: 'graduacao_presencial', date: '2026-12-08', target: 99 },
  ];
  const v = buildUnitView(snaps, bu, '2026-12-09', {}, excel);
  const mfin = v.rows.find(r => r.stage === 'mfin')!;
  assert.equal(mfin.metaDia, 7.5);
  assert.equal(mfin.metaDiaSource, 'excel');
  const insc = v.rows.find(r => r.stage === 'insc')!;
  assert.equal(insc.metaDia, 9.5); // (2819 − 2800) em 2 dias
  assert.equal(insc.metaDiaSource, 'powerbi');
});

test('Meta Dia da BU Digital soma EAD e Flex do Excel (o PDF já traz a BU inteira)', () => {
  const dig = FUNNEL_UNITS.find(u => u.key === 'bu_digital')!;
  const snaps = [snap('graduacao_ead', 'mfin', '2026-12-09', 120, { meta: 130 })];
  const excel = [
    { period: '2027.1', group: 'graduacao_ead', date: '2026-12-09', target: 3 },
    { period: '2027.1', group: 'graduacao_dlex', date: '2026-12-09', target: 1.5 },
  ];
  const mfin = buildUnitView(snaps, dig, '2026-12-09', {}, excel).rows.find(r => r.stage === 'mfin')!;
  assert.equal(mfin.metaDia, 4.5);
});

test('numbersDate: a importação de D traz os números até D-1', () => {
  assert.equal(numbersDate('2026-12-09'), '2026-12-08');
  assert.equal(numbersDate('2027-01-01'), '2026-12-31');
});
