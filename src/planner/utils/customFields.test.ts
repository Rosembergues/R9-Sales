import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldDefinitionProblem, formatFieldValue, parseOptions, withType } from './customFields.ts';

test('opções da lista: separa por ; ou linha, sem vazios e sem repetidos', () => {
  assert.deepEqual(parseOptions('Atendeu; Não atendeu ;; caixa postal\nAtendeu'), ['Atendeu', 'Não atendeu', 'caixa postal']);
  assert.deepEqual(parseOptions('  '), []);
});

test('campo sem nome ou lista com menos de duas opções não pode ser gravado', () => {
  assert.match(fieldDefinitionProblem({ label: ' ', type: 'text' })!, /precisa de um nome/);
  assert.match(fieldDefinitionProblem({ label: 'Resultado', type: 'select', options: ['Só uma'] })!, /duas opções/);
  assert.equal(fieldDefinitionProblem({ label: 'Resultado', type: 'select', options: ['A', 'B'] }), null);
  assert.equal(fieldDefinitionProblem({ label: 'Ligou?', type: 'boolean' }), null);
});

test('trocar o tipo guarda as opções só na lista', () => {
  const base = { id: 'f1', label: 'X', required: true, type: 'select' as const, options: ['A', 'B'] };
  assert.equal('options' in withType(base, 'text'), false);
  assert.deepEqual(withType({ id: 'f1', label: 'X', required: true, type: 'text' }, 'select').options, []);
});

test('resposta exibida: data em dd/mm/aaaa, número com separador, vazio vira ""', () => {
  assert.equal(formatFieldValue({ type: 'date' }, '2026-12-10'), '10/12/2026');
  assert.equal(formatFieldValue({ type: 'number' }, 1234), '1.234');
  assert.equal(formatFieldValue({ type: 'boolean' }, 'Sim'), 'Sim');
  assert.equal(formatFieldValue({ type: 'text' }, ''), '');
  assert.equal(formatFieldValue(undefined, 0), '0');
});
