import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import { deBase64, montarBackup, paraBase64 } from './baseBackup';
import { configPadrao } from './baseDefinicoes';
import type { BaseDiaRow, ContatoRow } from './baseContatosService';

const linha = (op: string, base: string): BaseDiaRow => ({
  id: op + base, data_base: '2026-12-21', base, oportunidade: op, consultor_id: 'u1', consultor_nome: 'Ana', dados: { fase: 'Classificado', canal: 'Canal Teste' },
  candidato: { oportunidade: op, nome: `Nome ${op}`, celular: '021911', modelo_ensino: 'EAD', curso: 'Direito', turno: 'Noite', atualizado_em: '' },
});
const contato = { id: 'k', data_base: '2026-12-21', oportunidade: '01', base: 'bu_dig', consultor_id: 'u1', consultor_nome: 'Ana', mensagem: true, ligacao: 'atendeu', parecer: '', observacao: 'Ligar à noite', acao: 'venda', acao_ref: '', criado_em: '', atualizado_em: '' } as ContatoRow;
const texto = (b: Uint8Array) => Object.values(unzipSync(b)).map(x => strFromU8(x)).join('');

test('backup: uma planilha por base (inclusive a que já saiu da configuração) e os contatos', () => {
  const zip = unzipSync(montarBackup({ linhas: [linha('01', 'bu_dig'), linha('01', 'boletos'), linha('02', 'base_antiga')], contatos: [contato], documentos: [] }, configPadrao()));
  assert.deepEqual(Object.keys(zip), ['BU Dig.xlsx', 'Boletos a vencer.xlsx', 'Base antiga.xlsx', 'Contatos do dia.xlsx']);
  const bu = texto(zip['BU Dig.xlsx']);
  for (const t of ['Nome 01', '021911', 'Canal Teste', 'Atendeu', 'Ligar à noite']) assert.ok(bu.includes(t), t);
  assert.ok(!bu.includes('Nome 02'));
  assert.ok(texto(zip['Contatos do dia.xlsx']).includes('Venda'));
});

test('backup: base64 vai e volta igual, mesmo em arquivo grande', () => {
  const b = Uint8Array.from({ length: 200_001 }, (_, i) => (i * 7) % 256);
  assert.deepEqual(deBase64(paraBase64(b)), b);
});
