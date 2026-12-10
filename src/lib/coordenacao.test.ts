import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import {
  type ConfigCoordenacao,
  corDoPercentual,
  filtrarClassificados,
  formatarPct,
  montarDesempenho,
  normalizar,
  separarTrancados,
  validarCursos,
} from './coordenacao';
import { montarZipPorCurso } from './coordenacaoZip';

// Lista de exemplo (no sistema ela vem de Configurações → Cursos da Coordenação).
const CONFIG: ConfigCoordenacao = {
  fatorCrescimento: 1.2,
  cursos: [
    { curso: 'PEDAGOGIA', coordenador: 'ANGELA', metaFechamento: 110.4 },
    { curso: 'PSICOLOGIA', coordenador: 'NIHIL/JOHNNY', metaFechamento: 135.6 },
    { curso: 'DIREITO', coordenador: 'NILMA', metaFechamento: 163.2 },
    { curso: 'ENFERMAGEM', coordenador: 'RAPHAELA', metaFechamento: null },
  ],
};
const CURSOS = CONFIG.cursos.map((c) => c.curso);

const grupo = ['AA', 'META', 'ATUAL', 'META FECH', '% AA', '% META'];
const linhaInd = (curso: string, aa: number, atual: number) => [
  curso,
  ...[1, 100, 200, 300, 0, 0],
  ...[1, 90, 180, 270, 0, 0],
  ...[aa, 5.5, atual, 14.7, 0, 0],
  ...[0, 0, 0, 0, 0, 0],
];

test('normalizar ignora acentos, caixa e espaços extras', () => {
  assert.equal(normalizar('  Ciências   contábeis '), 'CIENCIAS CONTABEIS');
});

test('desempenho: meta dia = AA do 3º grupo × crescimento e meta fech cadastrada', () => {
  const rows = [
    ['CURSO', ...grupo, ...grupo, ...grupo, ...grupo],
    linhaInd('PSICOLOGIA', 6, 12),
    linhaInd('Direito', 9, 5),
    linhaInd('ENGENHARIA CIVIL', 3, 3),
    linhaInd('Total', 99, 99),
  ];
  const d = montarDesempenho(rows, CONFIG);
  const psi = d.linhas.find((l) => l.curso === 'PSICOLOGIA')!;
  assert.deepEqual([psi.metaDia, psi.atual, psi.metaFech, psi.cor], [7, 12, 136, 'verde']);
  assert.equal(formatarPct(psi.pct), '171,43%');
  const dir = d.linhas.find((l) => l.curso === 'DIREITO')!;
  assert.deepEqual([dir.metaDia, dir.metaFech, dir.cor], [11, 163, 'vermelho']);
  assert.deepEqual(d.linhas.map((l) => l.curso), CURSOS, 'na ordem cadastrada');
  assert.deepEqual(d.ausentes, ['PEDAGOGIA', 'ENFERMAGEM']);
  assert.equal(d.total.metaDia, 18);
  assert.equal(d.total.atual, 17);
  assert.equal(d.total.metaFech, 110 + 136 + 163);
  assert.equal(d.linhas.find((l) => l.curso === 'PEDAGOGIA')!.cor, 'sem_meta');
});

test('desempenho: sem meta cadastrada usa a META FECH da planilha; crescimento muda a meta dia', () => {
  const rows = [['CURSO', ...grupo, ...grupo, ...grupo, ...grupo], linhaInd('Enfermagem', 10, 12)];
  const d = montarDesempenho(rows, { ...CONFIG, fatorCrescimento: 1.5 });
  const enf = d.linhas.find((l) => l.curso === 'ENFERMAGEM')!;
  assert.deepEqual([enf.metaDia, enf.metaFech], [15, 15]); // 10 × 1,5; META FECH 14,7 arredondada
  assert.throws(() => montarDesempenho(rows, { ...CONFIG, cursos: [] }), /Cursos da Coordenação/);
});

test('validação da lista de cursos antes de gravar', () => {
  assert.deepEqual(validarCursos(CONFIG.cursos, 1.2), []);
  const erros = validarCursos(
    [
      { curso: 'Direito', coordenador: 'NILMA', metaFechamento: 10 },
      { curso: 'DIREITO ', coordenador: '', metaFechamento: -1 },
      { curso: '', coordenador: 'X', metaFechamento: null },
    ],
    0,
  );
  assert.equal(erros.length, 5);
  assert.ok(erros.some((e) => /duas vezes/.test(e)));
  assert.ok(erros.some((e) => /crescimento/.test(e)));
});

test('cores: ≥100% verde, ≥80% amarelo, abaixo vermelho', () => {
  assert.equal(corDoPercentual(1), 'verde');
  assert.equal(corDoPercentual(0.8), 'amarelo');
  assert.equal(corDoPercentual(0.79), 'vermelho');
  assert.equal(corDoPercentual(null), 'sem_meta');
});

const cabClass = [null, 'Data/Hora Inscrição', null, 'Periodo Acadêmico', 'Modelo de Ensino', 'Nome da oportunidade',
  'Nome da conta', 'Curso', 'Turno', 'Telefone Celular', 'Email', 'Forma de Ingresso', 'Código Agente PDV',
  'Nome do Agente', 'Ação de vendas de Origem', 'Detalhe do Canal', 'Fase', 'Valor Pago'];
const lc = (periodo: string, curso: string, turno: string, fase: string, pago: unknown) =>
  [null, 'x', null, periodo, 'PRESENCIAL', '0001', 'Fulano', curso, turno, '2199', 'a@b', 'Vest', 1, 'Ag', '', 'Canal', fase, pago];

test('classificados localiza colunas pelo nome e aplica os filtros', () => {
  const rows = [
    [null, 'título'],
    cabClass,
    lc('2027.1', 'Enfermagem', 'NOITE', 'Classificado', null),
    lc('2026.4', 'ENFERMAGEM', 'MANHÃ', 'Inscrito', ''),
    lc('2027.1', 'ENFERMAGEM', 'VIRTUAL', 'Classificado', null),
    lc('2027.1', 'ENFERMAGEM', 'NOITE', 'Classificado', 641.68),
    lc('2027.1', 'ENFERMAGEM', 'NOITE', 'Desistente', null),
    lc('2026.1', 'ENFERMAGEM', 'NOITE', 'Classificado', null),
    lc('2027.1', 'MARKETING', 'NOITE', 'Classificado', null),
  ];
  const r = filtrarClassificados(rows, ['2026.4', '2027.1'], CURSOS);
  assert.equal(r.total, 2);
  assert.equal(r.porCurso.get('ENFERMAGEM')!.length, 2);
  assert.deepEqual(r.porCurso.get('ENFERMAGEM')![0], ['2027.1', 'PRESENCIAL', '0001', 'Fulano', 'Enfermagem', 'NOITE', '2199', 'a@b', 'Vest']);
});

test('trancados: deduplica matrícula, limpa telefone e separa por adimplência', () => {
  const h = ['COD_MATRICULA', 'NOM_ALUNO', 'CPF_ALUNO', 'END_EMAIL', 'NUM_TELEF_CELULAR', 'COD_CAMPUS', 'NOM_CAMPUS',
    'COD_CURSO', 'NOM_CURSO', 'COD_TURNO', 'X', 'Y', 'Z', 'NOM_SITUACAO_ALUNO', 'DT_SITUACAO_ATUAL', 'a', 'b', 'c', 'd', 'e', 'VLR_TOTAL_EM_ABERTO'];
  const l = (mat: string, curso: string, tel: string, valor: unknown) =>
    [mat, 'Nome', '1', 'e', tel, 1, 'R9', 1, curso, '1', 0, 0, 0, 'TRANCADO', 45883.5, 0, 0, 0, 0, 0, valor];
  const r = separarTrancados([
    h,
    l('1', 'DIREITO', '(21) 9999-0000', ''),
    l('1', 'DIREITO', '21', '50'),
    l('2', 'DIREITO', '21', '27085.56'),
    l('3', 'PUBLICIDADE E PROPAGANDA', '21', ''),
  ], CURSOS);
  assert.deepEqual(r.stats, { lidos: 4, duplicados: 1, fora: 1, exportados: 2 });
  const adim = r.adimplentes.get('DIREITO')!;
  assert.equal(adim.length, 1);
  assert.equal(adim[0][4], '2199990000');
  assert.ok(adim[0][8] instanceof Date);
  assert.equal(r.inadimplentes.get('DIREITO')![0][9], 27085.56);
});

test('classificados sem período em captação avisa em vez de exportar vazio', () => {
  assert.throws(() => filtrarClassificados([cabClass, lc('2027.1', 'DIREITO', 'NOITE', 'Classificado', null)], [], CURSOS), /Períodos Acadêmicos/);
});

test('zip tem uma pasta por curso com os três arquivos', () => {
  const zip = unzipSync(
    montarZipPorCurso(
      filtrarClassificados([cabClass, lc('2027.1', 'DIREITO', 'NOITE', 'Classificado', null)], ['2027.1'], CURSOS),
      separarTrancados([['COD_MATRICULA', 'NOM_ALUNO', 'CPF_ALUNO', 'END_EMAIL', 'NUM_TELEF_CELULAR', 'NOM_CAMPUS',
        'NOM_CURSO', 'NOM_SITUACAO_ALUNO', 'DT_SITUACAO_ATUAL', 'VLR_TOTAL_EM_ABERTO']], CURSOS),
      CURSOS
    )
  );
  assert.equal(Object.keys(zip).length, CURSOS.length * 3);
  const xlsx = unzipSync(zip['DIREITO/DIREITO_Inscritos.xlsx']);
  const sheet = strFromU8(xlsx['xl/worksheets/sheet1.xml']);
  assert.match(sheet, /<row r="2">/);
  assert.match(sheet, /Periodo Acadêmico/);
});
