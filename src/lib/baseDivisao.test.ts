import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dividirBase } from './baseDivisao.ts';

const ops = (n: number) => Array.from({ length: n }, (_, i) => `op${i + 1}`);
const contagem = (m: Map<string, number>) => [...m.values()];

test('divisão: o mais igual possível', () => {
  const r = dividirBase(ops(10), ['a', 'b', 'c'], new Map());
  assert.deepEqual(contagem(r.porConsultor).sort(), [3, 3, 4]);
  assert.equal(r.atribuicao.size, 10);
  assert.deepEqual(r.repetidos, []);
  const poucos = dividirBase(ops(2), ['a', 'b', 'c'], new Map());
  assert.deepEqual(contagem(poucos.porConsultor).sort(), [0, 1, 1]);
  assert.equal(dividirBase(ops(3), [], new Map()).atribuicao.size, 0);
});

test('divisão: evita quem falou com o candidato no último dia', () => {
  const falaram = new Map([
    ['op1', new Set(['a'])],
    ['op2', new Set(['a'])],
    ['op3', new Set(['b'])],
    ['op4', new Set(['a', 'b'])],
  ]);
  const r = dividirBase(ops(6), ['a', 'b', 'c'], falaram);
  assert.notEqual(r.atribuicao.get('op1'), 'a');
  assert.notEqual(r.atribuicao.get('op2'), 'a');
  assert.notEqual(r.atribuicao.get('op3'), 'b');
  assert.equal(r.atribuicao.get('op4'), 'c');
  assert.deepEqual(contagem(r.porConsultor), [2, 2, 2]);
  assert.deepEqual(r.repetidos, []);
});

test('divisão: quando não dá para evitar, conta como repetido', () => {
  const falaram = new Map([['op1', new Set(['a'])], ['op2', new Set(['a'])]]);
  const sozinho = dividirBase(ops(2), ['a'], falaram);
  assert.equal(sozinho.atribuicao.get('op1'), 'a');
  assert.deepEqual(sozinho.repetidos, ['op1', 'op2']);
  // Todos falaram com "a" e "b" está cheio: o equilíbrio vem primeiro.
  const todos = new Map(ops(4).map(o => [o, new Set(['a'])]));
  const r = dividirBase(ops(4), ['a', 'b'], todos);
  assert.deepEqual(contagem(r.porConsultor), [2, 2]);
  assert.equal(r.repetidos.length, 2);
});
