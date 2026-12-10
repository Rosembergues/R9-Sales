import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITES_PADRAO, faixaDoPercentual, juntarLimites, problemaLimites } from './limites.ts';
import { corDoPercentual } from './coordenacao.ts';
import { corDaMeta } from './relatorioSemanal/pptxFill.ts';

test('limites: padrões, gravado parcial e valor inválido', () => {
  assert.deepEqual(juntarLimites(null), LIMITES_PADRAO);
  const l = juntarLimites({ home: { verde: 95, amarelo: 85 }, logoutHoras: 8, atrasoRelatorioDias: 0, coordenacao: { verde: 50, amarelo: 70 } });
  assert.deepEqual(l.home, { verde: 95, amarelo: 85 });
  assert.equal(l.logoutHoras, 8);
  assert.equal(l.atrasoRelatorioDias, 7);
  assert.deepEqual(l.coordenacao, LIMITES_PADRAO.coordenacao);
});

test('limites: validação da tela', () => {
  assert.equal(problemaLimites(LIMITES_PADRAO), null);
  assert.match(problemaLimites({ ...LIMITES_PADRAO, relatorio: { verde: 80, amarelo: 80 } })!, /Relatório Semanal: O verde precisa ser maior/);
  assert.match(problemaLimites({ ...LIMITES_PADRAO, logoutHoras: 1.5 })!, /1 a 24 horas/);
  assert.match(problemaLimites({ ...LIMITES_PADRAO, atrasoRelatorioDias: NaN })!, /1 a 30 dias/);
});

test('cores seguem a faixa informada', () => {
  assert.equal(faixaDoPercentual(92, { verde: 100, amarelo: 90 }), 'amarelo');
  assert.equal(faixaDoPercentual(92, { verde: 90, amarelo: 70 }), 'verde');
  assert.equal(corDoPercentual(0.85, { verde: 90, amarelo: 85 }), 'amarelo');
  assert.equal(corDoPercentual(0.849, { verde: 90, amarelo: 85 }), 'vermelho');
  assert.equal(corDaMeta(95, { verde: 95, amarelo: 50 }), corDaMeta(100));
});
