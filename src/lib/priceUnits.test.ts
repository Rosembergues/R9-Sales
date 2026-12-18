import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { titleCase } from './coursePrices';
import { AREA_CAMPUSES, areaCampus, createAreaRowFilter, filterAreaRows, isTaquaraCampus, parseAreaSheet } from './priceUnits';
import { streamFirstSheet } from './xlsxStream';

const HEADER = ['UF', 'MUNICIPIO', 'COD IES', 'NOME DA IES', 'COD CAMPUS', 'NOME DO CAMPUS', 'COD CURSO', 'NOME DO CURSO', 'TURNO',
  'MODALIDADE', 'MENSALIDADE INTEGRAL', 'OFERTA VEST', 'OFERTA MSV', 'OFERTA TE', 'OFERTA REAB'];
const line = (campus: string, course = 'DIREITO', modality = 'PRESENCIAL') =>
  ['RJ', 'RIO DE JANEIRO', 1, 'ESTACIO', 1, campus, 10, course, 'NOITE', modality, '2000', '60% CT', '-', '-', '-'];

test('campus da coluna F: nome da lista, sem acento, parênteses e letra corrompida', () => {
  assert.equal(areaCampus('R9 - TAQUARA')?.name, 'R9 - TAQUARA');
  assert.equal(areaCampus('Campo Grande RJ')?.name, 'CAMPO GRANDE (RJ)');
  assert.equal(areaCampus('MARACANÃ')?.name, 'MARACANA');
  assert.equal(areaCampus('POLO MARACAN� - RIO DE JANEIRO - RJ')?.name, 'POLO MARACANA - RIO DE JANEIRO - RJ');
  // Parecidos de outros estados ou bairros ficam de fora.
  assert.equal(areaCampus('POLO MORRO DO LEONCIO - TAQUARA - RS'), null);
  assert.equal(areaCampus('POLO CENTRO I - CAMPO GRANDE - MS'), null);
  assert.equal(areaCampus('POLO SANTA CRUZ II - RIO DE JANEIRO - RJ'), null);
  assert.equal(areaCampus('POLO MARACANA - ANAPOLIS - GO'), null);
  assert.equal(areaCampus(null), null);
  // Lista: 11 unidades, 23 campus/polos, nomes curtos que cabem na lista do WhatsApp.
  assert.equal(new Set(AREA_CAMPUSES.map(c => c.unit)).size, 11);
  assert.equal(AREA_CAMPUSES.length, 23);
  AREA_CAMPUSES.forEach(c => assert.ok(c.label.length <= 24, c.label));
  assert.deepEqual(AREA_CAMPUSES.filter(c => c.taquara).map(c => c.name), ['R9 - TAQUARA', 'POLO R9 - TAQUARA - RJ']);
  assert.equal(titleCase('CAMPO GRANDE (RJ)'), 'Campo Grande (RJ)');
  assert.equal(titleCase('BARRA III - VARGEM PEQUENA'), 'Barra III - Vargem Pequena');
  assert.equal(titleCase('POLO MARACANA - RIO DE JANEIRO - RJ'), 'Polo Maracanã - Rio de Janeiro - RJ');
});

test('TD do Brasil: fica só a área; Taquara na tela, todas no bot das unidades', () => {
  const rows = [
    ['TD.05 - título acima do cabeçalho'],
    HEADER,
    line('R9 - TAQUARA'),
    line('POLO R9 - TAQUARA - RJ', 'ADMINISTRACAO', 'EAD'),
    line('SULACAP'),
    line('MARACAN�'),
    line('POLO JATIUCA - MACEIO - AL'),
    line('POLO MORRO DO LEONCIO - TAQUARA - RS'),
  ];
  const f = filterAreaRows(rows);
  assert.equal(f.skipped, 2);
  const p = parseAreaSheet(f, 'td.xlsx', 'TD');
  assert.deepEqual(p.errors, []);
  assert.deepEqual(p.offers.map(o => o.campus), ['R9 - TAQUARA', 'POLO R9 - TAQUARA - RJ']);
  assert.ok(p.offers.every(o => isTaquaraCampus(o.campus)));
  assert.deepEqual(p.areaOffers!.map(o => o.campus).sort(), ['MARACANA', 'POLO R9 - TAQUARA - RJ', 'R9 - TAQUARA', 'SULACAP']);
  assert.ok(p.warnings.some(w => /sem nenhuma linha/.test(w) && /COPACABANA/.test(w)));
});

test('planilha sem a área ou sem Taquara não publica', () => {
  const none = parseAreaSheet(filterAreaRows([HEADER, line('POLO JATIUCA - MACEIO - AL')]), 'td.xlsx', 'TD');
  assert.ok(none.errors.some(e => /Nenhuma linha das unidades/.test(e)));
  const noTaquara = parseAreaSheet(filterAreaRows([HEADER, line('SULACAP')]), 'td.xlsx', 'TD');
  assert.ok(noTaquara.errors.some(e => /R9 - Taquara/.test(e)));
});

/** .xlsx mínimo, com textos compartilhados, texto embutido e linhas vazias. */
const buildXlsx = (rows: unknown[][]): Blob => {
  const shared: string[] = [];
  const idx = (s: string) => { let i = shared.indexOf(s); if (i < 0) { i = shared.length; shared.push(s); } return i; };
  const col = (i: number) => String.fromCharCode(65 + i);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const xmlRows = rows.map((r, ri) => {
    const n = ri + 1;
    if (!r.length) return `<row r="${n}"/>`;
    const cells = r.map((v, ci) => {
      const ref = `${col(ci)}${n}`;
      if (v === null || v === undefined) return '';
      if (typeof v === 'number') return `<c r="${ref}" s="1"><v>${v}</v></c>`;
      if (ci === 0) return `<c r="${ref}" t="inlineStr"><is><t>${esc(String(v))}</t></is></c>`;
      return `<c r="${ref}" t="s"><v>${idx(String(v))}</v></c>`;
    }).join('');
    return `<row r="${n}" spans="1:${r.length}">${cells}</row>`;
  }).join('');
  const files = {
    '[Content_Types].xml': strToU8('<Types/>'),
    'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="TD &amp; preços" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${xmlRows}</sheetData></worksheet>`),
    'xl/sharedStrings.xml': strToU8(`<sst>${shared.map(s => `<si><r><t>${esc(s)}</t></r><rPh><t>x</t></rPh></si>`).join('')}</sst>`),
  };
  return new Blob([zipSync(files)]);
};

test('leitor em partes do .xlsx: mesmo resultado do filtro na planilha inteira', async () => {
  const rows = [HEADER, [], line('R9 - TAQUARA'), line('POLO JATIUCA - MACEIO - AL'), line('Polo R9 - Taquara - RJ', 'ADM & GESTÃO', 'EAD'), line('SULACAP')];
  const f = createAreaRowFilter();
  const seen: number[] = [];
  const { sheetName } = await streamFirstSheet(buildXlsx(rows), r => { seen.push(r.number); f.push(r.cell, r.values); });
  assert.equal(sheetName, 'TD & preços');
  assert.deepEqual(seen, [1, 3, 4, 5, 6]);
  assert.equal(f.skipped, 1);
  const p = parseAreaSheet(f, 'td.xlsx', sheetName);
  assert.deepEqual(p.errors, []);
  assert.deepEqual(p.offers.map(o => [o.campus, o.courseName, o.fullPrice]), [
    ['R9 - TAQUARA', 'DIREITO', 2000],
    ['POLO R9 - TAQUARA - RJ', 'ADM & GESTÃO', 2000],
  ]);
  assert.equal(p.areaOffers!.length, 3);
});

test('TD sem DURACAO: duração vem da lista (código + modalidade, depois nome); sem nada, sem Parcela Leve', async () => {
  const { readDurationCatalog } = await import('./courseDurations');
  const { parcelaLeveAvailable } = await import('./coursePrices');
  const catalog = readDurationCatalog({
    byCampus: {}, byCode: { '10|PRESENCIAL': 10, '10|EAD': 8 }, byName: { 'ADMINISTRACAO|BACHARELADO|EAD': 8 }, updated_at: '2026-12-10T15:00:00Z',
  });
  const HEADER2 = [...HEADER, 'GRAU ACADEMICO'];
  const rows = [
    HEADER2,
    [...line('R9 - TAQUARA'), 'BACHARELADO'], // código 10 presencial → 10
    [...line('POLO R9 - TAQUARA - RJ', 'ADMINISTRACAO', 'EAD').map((v, i) => (i === 6 ? 99 : v)), 'BACHARELADO'], // código novo, nome conhecido → 8
    [...line('SULACAP', 'ODONTOLOGIA').map((v, i) => (i === 6 ? 34 : v)), 'BACHARELADO'], // sem nada
  ];
  const p = parseAreaSheet(filterAreaRows(rows), 'td.xlsx', 'TD', catalog);
  const dur = Object.fromEntries(p.areaOffers!.map(o => [o.courseName, o.durationSemesters]));
  assert.deepEqual(dur, { DIREITO: 10, ADMINISTRACAO: 8, ODONTOLOGIA: null });
  assert.ok(p.offers.every(o => parcelaLeveAvailable(o, 79)));
  assert.ok(p.warnings.some(w => /2 ofertas vieram sem duração/.test(w)));
  assert.ok(p.warnings.some(w => /1 ofertas \(1 cursos\) estão sem duração.*ODONTOLOGIA/.test(w)));
  assert.ok(!p.warnings.some(w => /DURACAO/.test(w)));
  assert.equal(p.durationCatalog, null); // nada a gravar: a planilha não trouxe duração
});

test('lista de durações: modalidade separa, exceção por campus, ambíguo não chuta', async () => {
  const { catalogFromEntries, lookupDuration } = await import('./courseDurations');
  const e = (code: string, modality: string, campus: string, semesters: number, name = 'CURSO') =>
    ({ code, name, degree: 'BACHARELADO', modality, campus, semesters });
  const c = catalogFromEntries([
    e('4367', 'EAD', 'POLO R9 - TAQUARA - RJ', 4), e('4367', 'PRESENCIAL', 'MARACANA', 5),
    e('34', 'PRESENCIAL', 'MARACANA', 8, 'ODONTOLOGIA'), e('34', 'PRESENCIAL', 'SANTA CRUZ', 10, 'ODONTOLOGIA'),
    e('34', 'PRESENCIAL', 'COPACABANA - DORIVAL CAYMMI', 8, 'ODONTOLOGIA'), e('34', 'PRESENCIAL', 'COPACABANA - DORIVAL CAYMMI', 10, 'ODONTOLOGIA'),
  ])!;
  const o = (courseCode: string, modality: string, campus: string, courseName = 'CURSO') => ({ courseCode, courseName, degree: 'BACHARELADO', modality, campus });
  assert.equal(lookupDuration(o('4367', 'EAD', 'POLO SULACAP - RIO DE JANEIRO - RJ'), c), 4);
  assert.equal(lookupDuration(o('4367', 'PRESENCIAL', 'SULACAP'), c), 5);
  assert.equal(lookupDuration(o('34', 'PRESENCIAL', 'MARACANA', 'ODONTOLOGIA'), c), 8);
  assert.equal(lookupDuration(o('34', 'PRESENCIAL', 'SANTA CRUZ', 'ODONTOLOGIA'), c), 10);
  assert.equal(lookupDuration(o('34', 'PRESENCIAL', 'COPACABANA - DORIVAL CAYMMI', 'ODONTOLOGIA'), c), null);
  assert.equal(lookupDuration(o('34', 'PRESENCIAL', 'RECREIO', 'ODONTOLOGIA'), c), null);
});

test('TD com DURACAO: vale a da planilha e substitui na lista; o que não veio fica', async () => {
  const { catalogFromOffers, mergeDurationCatalogs, fillDurations } = await import('./courseDurations');
  const HEADER3 = [...HEADER, 'GRAU ACADEMICO', 'DURACAO'];
  const rows = [
    HEADER3,
    [...line('R9 - TAQUARA'), 'BACHARELADO', 10],
    [...line('POLO R9 - TAQUARA - RJ', 'DESIGN DE MODA', 'EAD').map((v, i) => (i === 6 ? 1 : v)), 'TECNÓLOGO', 4],
    [...line('SULACAP', 'DESIGN DE MODA', 'EAD').map((v, i) => (i === 6 ? 2 : v)), 'TECNÓLOGO', 5],
  ];
  const p = parseAreaSheet(filterAreaRows(rows), 'td.xlsx', 'TD', null);
  assert.deepEqual(p.durationCatalog!.byCode, { '10|PRESENCIAL': 10, '1|EAD': 4, '2|EAD': 5 });
  assert.deepEqual(p.durationCatalog!.ambiguous, ['DESIGN DE MODA|TECNOLOGO|EAD']);
  const merged = mergeDurationCatalogs({
    byCampus: { '10|PRESENCIAL|MARACANA': 6 },
    byCode: { '10|PRESENCIAL': 8, '77|EAD': 6 },
    byName: { 'DESIGN DE MODA|TECNOLOGO|EAD': 4, 'X|Y|Z': 2 },
  }, catalogFromOffers(p.areaOffers!)!);
  assert.equal(merged.byCode['10|PRESENCIAL'], 10); // a nova substitui
  assert.equal(merged.byCode['77|EAD'], 6); // o que não veio fica
  assert.equal(merged.byCampus['10|PRESENCIAL|MARACANA'], undefined); // exceção antiga do código que agora é único sai
  assert.equal(merged.byName['DESIGN DE MODA|TECNOLOGO|EAD'], undefined); // ficou ambíguo: sai
  assert.equal(merged.byName['X|Y|Z'], 2);
  const unknown = { ...p.areaOffers![1], courseCode: '999', durationSemesters: null };
  assert.equal(fillDurations([unknown], merged).missing, 1);
});
