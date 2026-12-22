import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  basesDoCandidato, dataDaCelula, fdiDaVenda, lerClassificados, modalidadeDaVenda,
  normalizarOportunidade, separarBases, turnoDaVenda, valorDaCelula, agentesDoRelatorio, periodosDoRelatorio, valoresDoRelatorio,
  type CandidatoSf,
} from './baseContatos.ts';
import { baseNova, basesPadrao, type BaseDef } from './baseDefinicoes.ts';

const HEADER = [null, 'Data/Hora Inscrição', null, 'Periodo Acadêmico', 'Modelo de Ensino', 'Nome da oportunidade', 'Nome da conta', 'Curso', 'Turno', 'Telefone Celular', 'Email', 'Forma de Ingresso', 'Código Agente PDV', 'Nome do Agente', 'Ação de vendas de Origem', 'Detalhe do Canal', 'Fase', 'Valor Pago', 'Data Baixa do Pagamento', 'Data vencimento P1', 'Documentação Obrigatória Entregue', 'Link pagamento P1', null];

const linha = (op: string, fase: string, extra: Partial<Record<string, unknown>> = {}) => {
  const v: Record<string, unknown> = {
    'Data/Hora Inscrição': '18/12/2026 17:16', 'Periodo Acadêmico': '2027.1', 'Modelo de Ensino': 'PRESENCIAL',
    'Nome da oportunidade': op, 'Nome da conta': 'Fulano', Curso: 'DIREITO', Turno: 'NOITE', 'Telefone Celular': '21999990000',
    'Forma de Ingresso': 'ENEM', 'Nome do Agente': '', 'Detalhe do Canal': '', Fase: fase, 'Valor Pago': '',
    'Data Baixa do Pagamento': '', 'Data vencimento P1': '01/12/2026', 'Documentação Obrigatória Entregue': 'false', ...extra,
  };
  return HEADER.map(h => (h ? (v[h] ?? null) : null));
};

test('base: lê o relatório pulando título, filtros e totais', () => {
  const rows = [
    [], [null, '1 - Graduação - Classificados Teste'], [null, 'Filtrado por'], [null, 'Fase: Qualquer'],
    HEADER,
    linha('0000954369293', 'Classificado'),
    linha('954369294', 'Inscrito'),
    linha('0000954369293', 'Classificado'),
    [null, 'Total', 'Soma', null, null, null, null, null, null, null, null, null, null, null, null, null, null, '64030.4'],
    [null, null, 'Contagem', '3640'],
  ];
  const r = lerClassificados(rows, 'teste.xlsx');
  assert.equal(r.candidatos.length, 2);
  assert.equal(r.candidatos[1].oportunidade, '0000954369294');
  assert.equal(r.repetidas, 1);
  assert.equal(r.candidatos[0].inscricao, '2026-12-18');
  assert.equal(r.candidatos[0].vencimentoP1, '2026-12-01');
});

test('base: arquivo errado ou sem coluna vira erro com o nome do arquivo', () => {
  assert.throws(() => lerClassificados([['a', 'b'], [1, 2]], 'x.xlsx'), /x\.xlsx.*Nome da oportunidade/);
  const semValor = HEADER.map(h => (h === 'Valor Pago' ? 'Outra' : h));
  assert.throws(() => lerClassificados([semValor], 'y.xlsx'), /y\.xlsx.*valor pago/);
  const ruim = [HEADER, linha('1', 'Classificado', { 'Valor Pago': 'abc' })];
  assert.throws(() => lerClassificados(ruim, 'z.xlsx'), /z\.xlsx.*linha 2.*abc/);
});

test('base: células', () => {
  assert.equal(normalizarOportunidade('954369293'), '0000954369293');
  assert.equal(normalizarOportunidade(954369293), '0000954369293');
  assert.equal(normalizarOportunidade(' 0000954369293 '), '0000954369293');
  assert.equal(normalizarOportunidade('Total'), '');
  assert.equal(normalizarOportunidade('000'), '');
  assert.equal(dataDaCelula('5/1/2026 10:09'), '2026-01-05');
  assert.equal(dataDaCelula(46374), '2026-12-18');
  assert.equal(dataDaCelula(''), '');
  assert.equal(valorDaCelula('269.1'), 269.1);
  assert.equal(valorDaCelula('1.234,50'), 1234.5);
  assert.equal(valorDaCelula(''), 0);
  assert.equal(valorDaCelula('x'), null);
});

const cand = (p: Partial<CandidatoSf>): CandidatoSf => ({
  oportunidade: '0000000000001', nome: '', celular: '', modeloEnsino: 'PRESENCIAL', curso: '', turno: 'NOITE', periodo: '2027.1',
  fase: 'Classificado', formaIngresso: '', agente: '', canal: '', valorPago: 0, dataBaixa: '', vencimentoP1: '2026-12-01',
  docEntregue: false, inscricao: '', ...p,
});
const regras = { hoje: '2026-12-18', bases: basesPadrao(['Ana Souza']) };

test('base: regras de cada base', () => {
  assert.deepEqual(basesDoCandidato(cand({}), regras), ['bu_pres']);
  assert.deepEqual(basesDoCandidato(cand({ modeloEnsino: 'SEMIPRESENCIAL' }), regras), ['bu_pres']);
  assert.deepEqual(basesDoCandidato(cand({ modeloEnsino: 'AO VIVO' }), regras), ['bu_pres']);
  assert.deepEqual(basesDoCandidato(cand({ modeloEnsino: 'TOTAL EAD' }), regras), ['bu_dig']);
  assert.deepEqual(basesDoCandidato(cand({ modeloEnsino: 'FLEX' }), regras), ['bu_dig']);
  assert.deepEqual(basesDoCandidato(cand({ fase: 'Inscrito' }), regras), ['bu_pres']);
  // Boletos: de hoje até 7 dias; vencido não entra (mas continua na BU).
  assert.deepEqual(basesDoCandidato(cand({ vencimentoP1: '2026-12-18' }), regras), ['bu_pres', 'boletos']);
  assert.deepEqual(basesDoCandidato(cand({ vencimentoP1: '2026-12-25' }), regras), ['bu_pres', 'boletos']);
  assert.deepEqual(basesDoCandidato(cand({ vencimentoP1: '2026-12-26' }), regras), ['bu_pres']);
  assert.deepEqual(basesDoCandidato(cand({ vencimentoP1: '2026-12-17' }), regras), ['bu_pres']);
  // FDV pelo nome do agente (sem diferenciar acento e maiúscula); continua na BU.
  assert.deepEqual(basesDoCandidato(cand({ agente: 'ANA  souza' }), regras), ['bu_pres', 'fdv']);
  // Pagou: sai das bases de captação.
  assert.deepEqual(basesDoCandidato(cand({ valorPago: 199 }), regras), []);
  // Matrícula financeira: Gap de doc ou Enturmação.
  assert.deepEqual(basesDoCandidato(cand({ fase: 'Matrícula financeira', valorPago: 199 }), regras), ['gap_doc']);
  assert.deepEqual(basesDoCandidato(cand({ fase: 'Matrícula financeira', valorPago: 199, docEntregue: true }), regras), ['enturmacao']);
  // Fora de todas.
  assert.deepEqual(basesDoCandidato(cand({ fase: 'Desistente' }), regras), []);
  assert.deepEqual(basesDoCandidato(cand({ fase: 'Matrícula acadêmica', docEntregue: true, valorPago: 199 }), regras), []);
});

test('base: regras configuráveis', () => {
  const entra = (c: Partial<CandidatoSf>, b: Partial<BaseDef>) =>
    basesDoCandidato(cand(c), { hoje: '2026-12-18', bases: [baseNova({ id: 'nova', nome: 'Nova', ...b })] }).length === 1;
  assert.ok(entra({}, {}));
  assert.ok(!entra({ valorPago: 10 }, {}));
  assert.ok(entra({ valorPago: 10 }, { pagamento: 'pago' }));
  assert.ok(!entra({ modeloEnsino: 'DESCONHECIDO' }, { modelos: ['graduacao_ead'] }));
  assert.ok(entra({ modeloEnsino: 'DESCONHECIDO' }, {}));
  // P1 vencida nos últimos 5 dias.
  assert.ok(entra({ vencimentoP1: '2026-12-13' }, { vencimento: { de: -5, ate: -1 } }));
  assert.ok(!entra({ vencimentoP1: '2026-12-18' }, { vencimento: { de: -5, ate: -1 } }));
  assert.ok(!entra({ vencimentoP1: '' }, { vencimento: { de: -5, ate: 30 } }));
  // Inscrito há poucos dias.
  assert.ok(entra({ inscricao: '2026-12-16' }, { inscrito_ha_ate: 2 }));
  assert.ok(!entra({ inscricao: '2026-12-15' }, { inscrito_ha_ate: 2 }));
  assert.ok(!entra({ inscricao: '' }, { inscrito_ha_ate: 2 }));
  assert.ok(entra({ turno: 'MANHÃ' }, { turnos: ['manha'] }));
  assert.ok(!entra({ turno: 'NOITE' }, { turnos: ['MANHÃ'] }));
  // Por agente sem ninguém na lista: ninguém entra.
  assert.ok(!entra({ agente: 'Ana' }, { por_agente: true }));
  assert.ok(!entra({ fase: 'Desistente' }, { fases: ['desistente'], pagamento: 'qualquer' }));
});

test('base: exclusiva tira o candidato das outras', () => {
  const bases = [...basesPadrao(), baseNova({ id: 'quentes', nome: 'Quentes', inscrito_ha_ate: 1, exclusiva: true })];
  assert.deepEqual(basesDoCandidato(cand({ inscricao: '2026-12-18', vencimentoP1: '2026-12-20' }), { hoje: '2026-12-18', bases }), ['quentes']);
  assert.deepEqual(basesDoCandidato(cand({ inscricao: '2026-12-01', vencimentoP1: '2026-12-20' }), { hoje: '2026-12-18', bases }), ['bu_pres', 'boletos']);
});

test('base: valores do relatório para sugerir na configuração', () => {
  const v = valoresDoRelatorio([cand({ turno: 'NOITE', canal: 'B' }), cand({ turno: 'noite', canal: 'A' }), cand({ turno: 'MANHÃ', periodo: '2026.4' })], '2027.1');
  assert.deepEqual(v.turnos, ['NOITE']);
  assert.deepEqual(v.canais, ['A', 'B']);
  assert.deepEqual(v.agentes, []);
});

test('base: separação por período e desistentes marcados no hub', () => {
  const lista = [
    cand({ oportunidade: '1' }),
    cand({ oportunidade: '2', periodo: '2026.4' }),
    cand({ oportunidade: '3', fase: 'Desistente' }),
    cand({ oportunidade: '4', modeloEnsino: 'TOTAL EAD', vencimentoP1: '2026-12-20' }),
    cand({ oportunidade: '5' }),
  ];
  const s = separarBases(lista, '2027.1', regras, new Set(['5']));
  assert.equal(s.doPeriodo, 4);
  assert.equal(s.semBase, 1);
  assert.equal(s.desistentesHub, 1);
  assert.deepEqual(s.porBase.bu_pres.map(c => c.oportunidade), ['1']);
  assert.deepEqual(s.porBase.bu_dig.map(c => c.oportunidade), ['4']);
  assert.deepEqual(s.porBase.boletos.map(c => c.oportunidade), ['4']);
  assert.deepEqual(periodosDoRelatorio(lista), [{ periodo: '2027.1', total: 4 }, { periodo: '2026.4', total: 1 }]);
  assert.deepEqual(agentesDoRelatorio([cand({ agente: 'Bia' }), cand({ agente: 'bia' }), cand({ agente: 'Caio', fase: 'Desistente' })], '2027.1'), [{ agente: 'Bia', total: 2 }]);
});

test('base: venda pré-preenchida', () => {
  assert.equal(modalidadeDaVenda('TOTAL EAD'), 'EAD');
  assert.equal(modalidadeDaVenda('SEMIPRESENCIAL'), 'Semipresencial');
  assert.equal(modalidadeDaVenda('AO VIVO'), 'Ao Vivo');
  assert.equal(turnoDaVenda('MANHÃ'), 'Manhã');
  assert.equal(turnoDaVenda('VIRTUAL'), 'Virtual');
  assert.equal(fdiDaVenda('ENEM'), 'ENEM');
  assert.equal(fdiDaVenda('Vestibular (Ingresso Simplificado)'), 'Simplificada');
  assert.equal(fdiDaVenda('Vestibular'), 'Vestibular');
  assert.equal(fdiDaVenda('TRANSF. EXTERNA'), 'Transferência Externa');
  assert.equal(fdiDaVenda('MSV - Externa'), 'MSV');
  assert.equal(fdiDaVenda('outra'), '');
});
