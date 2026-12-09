import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FUNNEL_UNITS, FunnelSnapshot, buildUnitView, remainingDaysUntil } from './funnel';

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
  assert.equal(r.metaDia, (200 - 68) / 10);
  assert.equal(r.pacing, 2); // 14 em 7 dias = 2/dia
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
  assert.equal(r.metaDia, null); // sem data limite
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
