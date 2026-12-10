import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AcademicPeriodRow,
  activePeriodCodes,
  comparePeriodCodes,
  deadlinesOf,
  defaultPeriodCode,
  isMissingPeriodsTable,
  normalizePeriodCode,
  sortPeriodCodes,
} from './academicPeriods';

const p = (code: string, is_active: boolean, closing_date: string | null = null): AcademicPeriodRow => ({ code, is_active, closing_date });

test('código digitado vira ano.número ou vazio', () => {
  assert.equal(normalizePeriodCode(' 2027.2 '), '2027.2');
  assert.equal(normalizePeriodCode('2027,2'), '2027.2');
  assert.equal(normalizePeriodCode('27.2'), '');
  assert.equal(normalizePeriodCode('2027'), '');
  assert.equal(normalizePeriodCode('abc'), '');
});

test('ordem por ano e depois por número, sem repetir', () => {
  assert.deepEqual(sortPeriodCodes(['2027.1', '2026.10', '2026.4', '2026.9', '2026.4']), ['2026.4', '2026.9', '2026.10', '2027.1']);
  assert.ok(comparePeriodCodes('2026.4', '2027.1') < 0);
});

test('período padrão = o mais antigo em captação', () => {
  const periods = [p('2027.1', true), p('2026.3', false), p('2026.4', true)];
  assert.deepEqual(activePeriodCodes(periods), ['2026.4', '2027.1']);
  assert.equal(defaultPeriodCode(periods), '2026.4');
});

test('sem nenhum em captação, o padrão é o mais novo; sem cadastro, vazio', () => {
  assert.equal(defaultPeriodCode([p('2026.3', false), p('2026.4', false)]), '2026.4');
  assert.equal(defaultPeriodCode([]), '');
});

test('datas limite só dos períodos que têm data', () => {
  assert.deepEqual(deadlinesOf([p('2026.4', true, '2027-03-31'), p('2027.1', true)]), { '2026.4': '2027-03-31' });
});

test('reconhece a tabela que ainda não foi criada', () => {
  assert.ok(isMissingPeriodsTable({ message: "Could not find the table 'public.academic_periods' in the schema cache" }));
  assert.ok(isMissingPeriodsTable({ message: 'relation "public.academic_periods" does not exist' }));
  assert.ok(!isMissingPeriodsTable({ message: 'permission denied for table academic_periods' }));
});
