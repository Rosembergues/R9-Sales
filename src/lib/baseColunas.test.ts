import test from 'node:test';
import assert from 'node:assert/strict';
import { planilhaDaBase, telefones, type CandidatoExportavel } from './baseColunas';
import { LISTAS_PADRAO, basesPadrao, baseNova } from './baseDefinicoes';

const planilha = (lista: CandidatoExportavel[], id: string) => planilhaDaBase(lista, basesPadrao().find(b => b.id === id)!, LISTAS_PADRAO);

const cand = (op: string, celular: string, extra: Partial<CandidatoExportavel> = {}): CandidatoExportavel => ({
  oportunidade: op,
  linhas: [{
    id: op, data_base: '2026-12-22', base: 'bu_pres', oportunidade: op, consultor_id: 'u1', consultor_nome: 'Ana', dados: { vencimento_p1: '2026-12-24' },
    candidato: { oportunidade: op, nome: `Nome ${op}`, celular, modelo_ensino: 'Presencial', curso: 'Direito', turno: 'Noite', atualizado_em: '' },
  }],
  contatosHoje: [], documentos: null, ...extra,
});
const contato = (consultor_id: string, consultor_nome: string, ligacao: string) =>
  ({ id: consultor_id, consultor_id, consultor_nome, mensagem: true, ligacao, parecer: '', observacao: '' }) as never;

test('telefones: mantém a ordem e tira vazios e repetidos', () => {
  assert.deepEqual(telefones([cand('1', '21911'), cand('2', ''), cand('3', '21922'), cand('4', ' 21911 ')]), ['21911', '21922']);
});

test('planilha: oportunidade e telefone saem como texto, para não perder os zeros', () => {
  const p = planilha([cand('0000000000001', '021911')], 'bu_pres');
  assert.deepEqual(p.textColumns.map(i => p.headers[i]), ['Oportunidade', 'Telefone']);
  assert.equal(p.rows[0][p.headers.indexOf('Oportunidade')], '0000000000001');
  assert.equal(p.rows[0].length, p.headers.length);
  assert.equal(p.widths.length, p.headers.length);
});

test('planilha: vencimento só em Boletos e documentos só no Gap de doc', () => {
  assert.ok(!planilha([], 'bu_pres').headers.includes('Vencimento P1'));
  const b = planilha([cand('1', '2')], 'boletos');
  assert.equal(b.rows[0][b.headers.indexOf('Vencimento P1')], '24/12/2026');
  assert.ok(planilha([], 'gap_doc').headers.includes('Documentos'));
});

test('planilha: usa o contato do consultor do candidato antes do de outra pessoa', () => {
  const p = planilha([cand('1', '2', { contatosHoje: [contato('u2', 'Bia', 'desligou'), contato('u1', 'Ana', 'atendeu')] })], 'bu_pres');
  assert.equal(p.rows[0][p.headers.indexOf('Ligação')], 'Atendeu');
  assert.equal(p.rows[0][p.headers.indexOf('Contato feito por')], 'Ana');
});

test('planilha: segue as colunas da configuração, na ordem', () => {
  const p = planilhaDaBase([cand('1', '2')], baseNova({ id: 'bu_pres', nome: 'x', colunas: ['telefone', 'curso'], acoes: [] }), LISTAS_PADRAO);
  assert.deepEqual(p.headers, ['Nome', 'Telefone', 'Curso']);
  assert.deepEqual(p.rows, [['Nome 1', '2', 'Direito']]);
});
