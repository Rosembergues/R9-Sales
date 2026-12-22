import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LISTAS_PADRAO, baseNova, basesPadrao, configPadrao, definicaoDaBase, descreverRegra, incluirColuna, lerConfigGravada, nomeDaBase, novoId, opcoesEmUso, validarConfig,
} from './baseDefinicoes';

test('config: sem nada gravado valem as seis bases, com os agentes da FDV de antes', () => {
  const c = lerConfigGravada(undefined, ['Ana']);
  assert.deepEqual(c.bases.map(b => b.id), ['bu_pres', 'bu_dig', 'boletos', 'gap_doc', 'enturmacao', 'fdv']);
  assert.deepEqual(c.bases.at(-1)!.agentes, ['Ana']);
  assert.deepEqual(c.listas, LISTAS_PADRAO);
  assert.equal(validarConfig(c), null);
});

test('config: o que é gravado volta igual', () => {
  const c = configPadrao(['Ana']);
  c.bases.push(baseNova({ id: 'x', nome: 'X', ativa: false, vencimento: { de: -5, ate: 0 }, inscrito_ha_ate: 3, turnos: ['NOITE'], exclusiva: true, evitar_repetir: false, colunas: ['telefone'], acoes: [] }));
  assert.deepEqual(lerConfigGravada(JSON.parse(JSON.stringify(c))), c);
});

test('config: gravação estragada não derruba a tela', () => {
  const c = lerConfigGravada({ bases: [null, { id: 'RUIM!', nome: 'x' }, { id: 'ok', nome: 'Ok', colunas: ['nada', 'curso'], pagamento: 'talvez' }, { id: 'ok', nome: 'De novo' }], listas: { ligacao: 'x' } });
  assert.deepEqual(c.bases.map(b => b.id), ['ok']);
  assert.deepEqual(c.bases[0].colunas, ['curso']);
  assert.equal(c.bases[0].pagamento, 'qualquer');
  assert.deepEqual(c.listas.ligacao, LISTAS_PADRAO.ligacao);
});

test('config: id novo a partir do nome, sem repetir', () => {
  assert.equal(novoId('Lista de Espera (Manhã)', []), 'lista_de_espera_manha');
  assert.equal(novoId('Lista', ['lista', 'lista_2']), 'lista_3');
  assert.equal(novoId('!!!', []), 'item');
  assert.match(novoId('a'.repeat(80), ['a'.repeat(34)]), /^[a-z0-9_]{1,40}$/);
});

test('config: o que não pode ser salvo', () => {
  const com = (extra: object) => ({ ...configPadrao(), bases: [...basesPadrao(), baseNova({ id: 'n', nome: 'Nova', ...extra })] });
  assert.equal(validarConfig(com({})), null);
  assert.match(validarConfig(com({ nome: ' ' }))!, /nome/);
  assert.match(validarConfig(com({ nome: 'bu pres' }))!, /duas bases/);
  assert.match(validarConfig(com({ fases: [] }))!, /fase/);
  assert.match(validarConfig(com({ vencimento: { de: 3, ate: 1 } }))!, /vencimento/);
  assert.match(validarConfig({ ...configPadrao(), bases: basesPadrao().map(b => ({ ...b, ativa: false })) })!, /ligada/);
  assert.match(validarConfig({ ...configPadrao(), listas: { ...LISTAS_PADRAO, parecer: [{ id: 'a', label: 'A', oculta: true }] } })!, /Parecer/);
});

test('config: coluna nova entra antes das de contato', () => {
  assert.deepEqual(incluirColuna(['curso', 'consultor', 'mensagem'], 'canal'), ['curso', 'canal', 'consultor', 'mensagem']);
  assert.deepEqual(incluirColuna(['curso', 'mensagem'], 'parecer'), ['curso', 'mensagem', 'parecer']);
  assert.deepEqual(incluirColuna(['curso'], 'canal'), ['curso', 'canal']);
});

test('config: nomes e textos', () => {
  const c = configPadrao();
  assert.equal(nomeDaBase(c, 'bu_pres'), 'BU Pres');
  assert.equal(nomeDaBase(c, 'lista_espera'), 'Lista espera');
  assert.equal(definicaoDaBase(c, 'lista_espera').id, 'lista_espera');
  const regra = (id: string) => descreverRegra(c.bases.find(b => b.id === id)!);
  assert.equal(regra('bu_dig'), 'Classificado ou Inscrito sem pagamento · EAD e Flex');
  assert.equal(regra('boletos'), 'Classificado ou Inscrito sem pagamento · P1 vence de hoje até daqui a 7 dias');
  assert.equal(regra('gap_doc'), 'Matrícula financeira · documentação não entregue');
  const lista = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', oculta: true }];
  assert.deepEqual(opcoesEmUso(lista).map(o => o.id), ['a']);
  assert.deepEqual(opcoesEmUso(lista, ['b']).map(o => o.id), ['a', 'b']);
});
