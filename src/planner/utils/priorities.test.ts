import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PRIORITIES,
  PRIORITY_TONES,
  defaultPriority,
  impactoDaGravacao,
  priorityOptions,
  priorityStyle,
  trocaDeNomes,
  validarPrioridades,
} from './priorities.ts';

test('prioridades: cor pelo nome, desconhecida fica cinza; padrão marcada', () => {
  assert.equal(priorityStyle(DEFAULT_PRIORITIES, 'Urgente').dot, PRIORITY_TONES.rose.dot);
  assert.equal(priorityStyle(DEFAULT_PRIORITIES, 'Inventada').dot, PRIORITY_TONES.slate.dot);
  assert.equal(defaultPriority(DEFAULT_PRIORITIES), 'Alta');
  assert.equal(defaultPriority([{ nome: 'Só esta', cor: 'blue', padrao: false }]), 'Só esta');
});

test('seletor mostra a prioridade antiga da tarefa mesmo fora da lista', () => {
  assert.deepEqual(priorityOptions(DEFAULT_PRIORITIES, 'Alta'), ['Urgente', 'Alta', 'Média', 'Baixa']);
  assert.deepEqual(priorityOptions(DEFAULT_PRIORITIES, 'Crítica'), ['Urgente', 'Alta', 'Média', 'Baixa', 'Crítica']);
});

test('validação: nome, repetidos (sem diferenciar maiúsculas) e uma padrão', () => {
  assert.equal(validarPrioridades(DEFAULT_PRIORITIES), null);
  assert.match(validarPrioridades([])!, /pelo menos uma/);
  assert.match(validarPrioridades([{ nome: ' ', padrao: true }])!, /nome/);
  assert.match(validarPrioridades([{ nome: 'Alta', padrao: true }, { nome: 'alta ', padrao: false }])!, /duas vezes/);
  assert.match(validarPrioridades([{ nome: 'Alta', padrao: false }])!, /padrão/);
  assert.match(validarPrioridades([{ nome: 'A', padrao: true }, { nome: 'B', padrao: true }])!, /padrão/);
});

test('impacto da gravação: renomeadas e removidas (como o banco faz)', () => {
  const gravadas = ['Urgente', 'Alta', 'Média', 'Baixa'];
  const lista = [
    { nome: 'Crítica', anterior: 'Urgente' },
    { nome: 'Alta', anterior: 'Alta' },
    { nome: 'Normal', anterior: null },
  ];
  assert.deepEqual(impactoDaGravacao(gravadas, lista), {
    renomeadas: [{ de: 'Urgente', para: 'Crítica' }],
    removidas: ['Média', 'Baixa'],
  });
});

test('troca de nomes entre duas prioridades é recusada', () => {
  assert.equal(trocaDeNomes([{ nome: 'Alta', anterior: 'Baixa' }, { nome: 'Baixa', anterior: 'Alta' }]), true);
  assert.equal(trocaDeNomes([{ nome: 'Crítica', anterior: 'Urgente' }, { nome: 'Alta', anterior: 'Alta' }]), false);
});
