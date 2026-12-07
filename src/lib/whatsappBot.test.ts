import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCoursePriceSheet } from './coursePrices';
import { type BotTable, type Outgoing, handleIncoming } from './whatsappBot';

const HEADER = ['NOME DO CAMPUS', 'COD CURSO', 'NOME DO CURSO', 'TURNO', 'GRAU ACADEMICO', 'MODALIDADE', 'MENSALIDADE INTEGRAL',
  'OFERTA VEST', 'OFERTA MSV', 'OFERTA TE', 'OFERTA REAB', 'DURACAO'];
const POLO = 'POLO R9 - TAQUARA - RJ';
const CAMPUS = 'R9 - TAQUARA';
const rows = [
  HEADER,
  [CAMPUS, 1, 'DIREITO', 'MANHÃ', 'BACHARELADO', 'PRESENCIAL', '2164.52', '60% CT', '60% CT', '70% CT', '60% CT', 10],
  [CAMPUS, 1, 'DIREITO', 'NOITE', 'BACHARELADO', 'PRESENCIAL', '1990.00', '55% CT', '-', '-', '-', 10],
  [POLO, 2, 'ADMINISTRACAO', 'VIRTUAL', 'BACHARELADO', 'EAD', '535.3', '159 1°S + 199 CT', '-', '-', '-', 8],
  [POLO, 3, 'MEDICINA', 'MANHÃ', 'BACHARELADO', 'SEMIPRESENCIAL', '9000', '10% CT', '-', '-', '-', 12],
  // 12 cursos "GESTAO ..." para testar a paginação da lista.
  ...Array.from({ length: 12 }, (_, i) => [POLO, 100 + i, `GESTAO TESTE ${String(i + 1).padStart(2, '0')}`, 'VIRTUAL', 'TECNÓLOGO', 'EAD', '500', '169 CT', '-', '-', '-', 4]),
];
const table: BotTable = { id: 'abc123-xyz', offers: parseCoursePriceSheet(rows, 't.xlsx', 't').offers };

/** Confere os limites do WhatsApp em todas as mensagens. */
const checkLimits = (out: Outgoing[]) => {
  for (const m of out) {
    if (m.kind === 'text') assert.ok(m.body.length <= 4096);
    if (m.kind === 'buttons') {
      assert.ok(m.body.length <= 1024);
      assert.ok(m.buttons.length >= 1 && m.buttons.length <= 3);
      m.buttons.forEach(b => { assert.ok(b.title.length <= 20, b.title); assert.ok(b.id.length <= 256); });
    }
    if (m.kind === 'list') {
      assert.ok(m.body.length <= 1024);
      assert.ok(m.button.length <= 20);
      assert.ok(m.rows.length >= 1 && m.rows.length <= 10);
      m.rows.forEach(r => {
        assert.ok(r.title.length <= 24, r.title);
        assert.ok(!r.description || r.description.length <= 72);
        assert.ok(r.id.length <= 200);
      });
    }
  }
  return out;
};

const say = (text: string) => checkLimits(handleIncoming({ type: 'text', text }, table));
const tap = (id: string) => checkLimits(handleIncoming({ type: 'reply', id }, table));
const options = (m: Outgoing): Array<{ id: string; title: string; description?: string }> =>
  (m.kind === 'buttons' ? m.buttons : m.kind === 'list' ? m.rows : []);
const pickByTitle = (out: Outgoing[], title: string) => {
  const o = options(out[out.length - 1]).find(x => x.title.startsWith(title));
  assert.ok(o, `opção "${title}" não encontrada em ${JSON.stringify(out)}`);
  return o!.id;
};

test('saudação e mensagens que não são texto mostram as instruções', () => {
  assert.match((say('Oi!')[0] as { body: string }).body, /nome do curso/);
  assert.match((handleIncoming({ type: 'other' }, table)[0] as { body: string }).body, /nome do curso/);
});

test('curso não encontrado explica como buscar', () => {
  assert.match((say('astronauta')[0] as { body: string }).body, /Não encontrei/);
});

test('conversa completa: Direito → Manhã → Vestibular → Parcela Leve 3 (R$ 109,76)', () => {
  // Um só curso com "direito": vai direto para o turno.
  let out = say('direito');
  assert.equal(out[0].kind, 'buttons');
  out = tap(pickByTitle(out, 'Manhã'));
  // Modalidade e unidade têm uma opção só: o bot pula e pergunta o ingresso.
  assert.match((out[0] as { body: string }).body, /forma de ingresso/);
  out = tap(pickByTitle(out, 'Vestibular'));
  assert.match((out[0] as { body: string }).body, /Parcela Leve/);
  const pl3 = options(out[0]).find(o => o.title === 'Parcela Leve 3')!;
  assert.match(pl3.description!, /3× R\$ 79, depois R\$\s975,57/);
  out = tap(pl3.id);
  assert.equal(out.length, 2);
  assert.match((out[0] as { body: string }).body, /3 primeiras mensalidades: \*R\$\s79,00\*/);
  assert.match((out[0] as { body: string }).body, /57 parcelas de R\$\s109,76/);
  assert.equal(options(out[1])[0].id, 'novo');
});

test('combinação com uma única opção em tudo vai direto aos valores', () => {
  // Direito Noite só tem Vestibular → pula o ingresso e pergunta a Parcela Leve.
  const out = tap(pickByTitle(say('direito'), 'Noite'));
  assert.match((out[0] as { body: string }).body, /Parcela Leve/);
});

test('Medicina não oferece Parcela Leve', () => {
  const out = say('medicina');
  assert.equal(out.length, 2);
  assert.doesNotMatch((out[0] as { body: string }).body, /Parcela Leve/);
  assert.equal(options(out[1]).length, 1); // só "Nova consulta"
});

test('busca com muitos cursos pagina a lista', () => {
  const page1 = say('gestao teste');
  assert.equal(options(page1[0]).length, 10);
  const more = options(page1[0])[9];
  assert.match(more.title, /Ver mais/);
  const page2 = tap(more.id);
  assert.equal(options(page2[0]).length, 3);
  assert.equal(options(page2[0])[0].title, 'Gestão Teste 10');
});

test('botão de tabela antiga pede para recomeçar', () => {
  const id = pickByTitle(say('direito'), 'Manhã');
  const other = { ...table, id: 'outra-tabela' };
  const out = handleIncoming({ type: 'reply', id }, other);
  assert.match((out[0] as { body: string }).body, /tabela de preços foi atualizada/);
});

test('sem tabela, avisa em vez de quebrar', () => {
  assert.match((handleIncoming({ type: 'text', text: 'direito' }, null)[0] as { body: string }).body, /ainda não foi carregada/);
});

test('opção "Com e sem (mês a mês)" manda o texto com os dois jeitos', () => {
  let out = tap(pickByTitle(say('direito'), 'Manhã'));
  out = tap(pickByTitle(out, 'Vestibular'));
  out = tap(pickByTitle(out, 'Com e sem'));
  const body = (out[0] as { body: string }).body;
  // Direito: 2164,52 × 40% = 865,81; + 109,76 = 975,57
  assert.match(body, /\*Com Parcela Leve\*/);
  assert.match(body, /Os 3 primeiros meses \*R\$\s79,00\* cada/);
  assert.match(body, /ao fim do curso vai pagar \*R\$\s975,57\*/);
  assert.match(body, /\*Sem Parcela Leve\*/);
  assert.match(body, /\*R\$\s865,81\* nos 6 primeiros meses/);
});
