import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCoursePriceSheet } from './coursePrices';
import { type BotTable, type Incoming, type Outgoing, parseExtraInput, replyTo, tableDateNotice } from './whatsappBot';

/** Resposta sem nada guardado da conversa. */
const handleIncoming = (input: Incoming, table: BotTable | null): Outgoing[] => replyTo(input, table, null).messages;

const HEADER = ['NOME DO CAMPUS', 'COD CURSO', 'NOME DO CURSO', 'TURNO', 'GRAU ACADEMICO', 'MODALIDADE', 'MENSALIDADE INTEGRAL',
  'OFERTA VEST', 'OFERTA MSV', 'OFERTA TE', 'OFERTA REAB', 'DURACAO', 'NOME DA BOLSA NEGOCIACAO', 'BOLSA NEGOCIACAO'];
const POLO = 'POLO R9 - TAQUARA - RJ';
const CAMPUS = 'R9 - TAQUARA';
const rows = [
  HEADER,
  [CAMPUS, 1, 'DIREITO', 'MANHÃ', 'BACHARELADO', 'PRESENCIAL', '2164.52', '60% CT', '60% CT', '70% CT', '60% CT', 10],
  [CAMPUS, 1, 'DIREITO', 'NOITE', 'BACHARELADO', 'PRESENCIAL', '1990.00', '55% CT', '-', '-', '-', 10, 'BOLSA NEGOCIACAO PRES 27.1 10% 1ºS', '10% 1°S'],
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

test('conversa completa: Direito → Manhã → Simplificado → Parcela Leve 3 (R$ 109,76)', () => {
  // Um só curso com "direito": vai direto para o turno.
  let out = say('direito');
  assert.equal(out[0].kind, 'buttons');
  out = tap(pickByTitle(out, 'Manhã'));
  // Modalidade e unidade têm uma opção só: o bot pula e pergunta o ingresso.
  assert.match((out[0] as { body: string }).body, /forma de ingresso/);
  // A coluna VEST da planilha aparece como "Simplificado".
  assert.ok(!options(out[0]).some(o => o.title === 'Vestibular'));
  out = tap(pickByTitle(out, 'Simplificado'));
  assert.match((out[0] as { body: string }).body, /bolsa extra/);
  assert.match((out[0] as { body: string }).body, /Simplificado/);
  out = tap(pickByTitle(out, 'Sem bolsa extra'));
  assert.match((out[0] as { body: string }).body, /Parcela Leve/);
  const pl3 = options(out[0]).find(o => o.title === 'Parcela Leve 3')!;
  assert.match(pl3.description!, /3× R\$\s79,00, depois R\$\s975,57/);
  out = tap(pl3.id);
  assert.equal(out.length, 2);
  assert.match((out[0] as { body: string }).body, /3 primeiras mensalidades: \*R\$\s79,00\*/);
  assert.match((out[0] as { body: string }).body, /57 parcelas de R\$\s109,76/);
  assert.equal(options(out[1])[0].id, 'novo');
});

test('combinação com uma única opção em tudo vai direto aos valores', () => {
  // Direito Noite só tem Simplificado → pula o ingresso e pergunta a bolsa extra.
  const out = tap(pickByTitle(say('direito'), 'Noite'));
  assert.match((out[0] as { body: string }).body, /Tem \*bolsa extra\*/);
});

test('Medicina não oferece Parcela Leve', () => {
  const out = tap(pickByTitle(say('medicina'), 'Sem bolsa extra'));
  assert.equal(out.length, 2);
  assert.doesNotMatch((out[0] as { body: string }).body, /Parcela Leve/);
  // "Nova consulta" e "Mudar bolsa extra", sem "Mudar Parcela Leve".
  assert.deepEqual(options(out[1]).map(o => o.title), ['🔄 Nova consulta', 'Mudar bolsa extra']);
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
  out = tap(pickByTitle(out, 'Simplificado'));
  out = tap(pickByTitle(out, 'Sem bolsa extra'));
  out = tap(pickByTitle(out, 'Com e sem'));
  const body = (out[0] as { body: string }).body;
  // Direito: 2164,52 × 40% = 865,81; + 109,76 = 975,57
  assert.match(body, /\*Com Parcela Leve\*/);
  assert.match(body, /Os 3 primeiros meses \*R\$\s79,00\* cada/);
  assert.match(body, /ao fim do curso vai pagar \*R\$\s975,57\*/);
  assert.match(body, /\*Sem Parcela Leve\*/);
  assert.match(body, /\*R\$\s865,81\* nos 6 primeiros meses/);
});

test('bolsa extra: só dois botões, "Sem bolsa extra" e "Digitar % e nome"', () => {
  let out = tap(pickByTitle(say('direito'), 'Noite')); // Noite tem bolsa na planilha: não aparece mais
  assert.equal(out[0].kind, 'buttons');
  assert.match((out[0] as { body: string }).body, /Tem \*bolsa extra\*/);
  assert.deepEqual(options(out[0]).map(o => o.title), ['Sem bolsa extra', '✏️ Digitar % e nome']);
  out = tap(pickByTitle(out, 'Sem bolsa extra'));
  assert.match((out[0] as { body: string }).body, /Parcela Leve/);
});

/** Troca a bolsa de um ID de "Sem bolsa extra" (partes 8 e 9), como nos botões de antes. */
const withOldExtra = (noneId: string, bx: string) => {
  const p = noneId.split(':');
  p[8] = bx;
  return p.join(':');
};

test('botões antigos de % da lista continuam valendo: % e depois onde vale', () => {
  let out = tap(pickByTitle(say('direito'), 'Manhã'));
  out = tap(pickByTitle(out, 'Simplificado'));
  out = tap(withOldExtra(pickByTitle(out, 'Sem bolsa extra'), '10'));
  assert.equal(out[0].kind, 'buttons');
  assert.match((out[0] as { body: string }).body, /bolsa extra de \*10%\* vale para/);
  out = tap(pickByTitle(out, 'Curso todo'));
  // Lista da Parcela Leve já com a bolsa: 865,81 − 10% = 779,23; + 109,76 = 888,99
  assert.match((out[0] as { body: string }).body, /🎁 Bolsa extra de 10% no curso todo/);
  const pl3 = options(out[0]).find(o => o.title === 'Parcela Leve 3')!;
  assert.match(pl3.description!, /depois R\$\s888,99/);
  out = tap(pl3.id);
  const body = (out[0] as { body: string }).body;
  assert.match(body, /Demais mensalidades: \*R\$\s888,99\*/);
  assert.match(body, /Já inclui bolsa extra de 10%/);
  // "Mudar Parcela Leve" mantém a bolsa; "Mudar bolsa extra" volta para a pergunta da bolsa.
  const again = tap(pickByTitle(out, 'Mudar Parcela Leve'));
  assert.match((again[0] as { body: string }).body, /🎁 Bolsa extra de 10%/);
  const bolsa = tap(pickByTitle(out, 'Mudar bolsa extra'));
  assert.match((bolsa[0] as { body: string }).body, /Tem \*bolsa extra\*/);
});

test('botão antigo "Da planilha" (bolsa negociação) continua valendo, com o 1º semestre', () => {
  const out0 = tap(pickByTitle(say('direito'), 'Noite'));
  let out = tap(withOldExtra(pickByTitle(out0, 'Sem bolsa extra'), 'n'));
  out = tap(pickByTitle(out, 'Sem Parcela Leve'));
  // 1990 × 45% = 895,50; 1º semestre com 10% = 805,95
  const body = (out[0] as { body: string }).body;
  assert.match(body, /1º semestre: \*R\$\s805,95\*/);
  assert.match(body, /Demais semestres: \*R\$\s895,50\*/);
  assert.match(body, /Já inclui bolsa extra de 10% no 1º semestre/);
});

test('botão de antes da bolsa extra (ID com 8 partes) continua funcionando', () => {
  const id = pickByTitle(say('direito'), 'Manhã'); // ID novo com 10 partes
  const old = id.split(':').slice(0, 8).join(':');
  assert.match((tap(old)[0] as { body: string }).body, /forma de ingresso/);
});

test('texto digitado da bolsa: percentual e nome', () => {
  assert.deepEqual(parseExtraInput('15 Bolsa Indicação'), { pct: 15, name: 'Bolsa Indicação' });
  assert.deepEqual(parseExtraInput('12,5% Convênio Empresa'), { pct: 12.5, name: 'Convênio Empresa' });
  assert.deepEqual(parseExtraInput('Convênio Empresa - 20%'), { pct: 20, name: 'Convênio Empresa' });
  assert.deepEqual(parseExtraInput('Bolsa 2026 15%'), { pct: 15, name: 'Bolsa 2026' });
  assert.deepEqual(parseExtraInput('10'), { pct: 10, name: '' });
  assert.equal(parseExtraInput('100% de bolsa'), null);
  assert.equal(parseExtraInput('Bolsa Indicação'), null);
  // ":" separa as partes do ID dos botões: não pode ficar no nome.
  assert.equal(parseExtraInput('10% Bolsa: Amigo')!.name, 'Bolsa Amigo');
});

test('"Digitar % e nome": o bot espera o texto e segue com a bolsa digitada', () => {
  let out = tap(pickByTitle(say('direito'), 'Manhã'));
  out = tap(pickByTitle(out, 'Simplificado'));
  const typeId = pickByTitle(out, '✏️ Digitar');
  const asked = replyTo({ type: 'reply', id: typeId }, table);
  checkLimits(asked.messages);
  assert.match((asked.messages[0] as { body: string }).body, /Digite o \*percentual\*/);
  assert.ok(asked.pending);

  const typed = replyTo({ type: 'text', text: '15 Bolsa Indicação' }, table, asked.pending!);
  checkLimits(typed.messages);
  assert.equal(typed.pending, null);
  assert.match((typed.messages[0] as { body: string }).body, /A \*Bolsa Indicação\* de \*15%\* vale para/);

  out = tap(pickByTitle(typed.messages, 'Curso todo'));
  // 865,81 − 15% = 735,94; + 109,76 = 845,70
  assert.match((out[0] as { body: string }).body, /🎁 Bolsa Indicação de 15% no curso todo/);
  out = tap(pickByTitle(out, 'Parcela Leve 3'));
  const body = (out[0] as { body: string }).body;
  assert.match(body, /Demais mensalidades: \*R\$\s845,70\*/);
  assert.match(body, /Já inclui Bolsa Indicação de 15%/);
  // "Mudar Parcela Leve" mantém o nome digitado.
  assert.match((tap(pickByTitle(out, 'Mudar Parcela Leve'))[0] as { body: string }).body, /Bolsa Indicação de 15%/);
});

test('esperando a bolsa: "cancelar" volta à lista; texto sem % vira busca de curso', () => {
  let out = tap(pickByTitle(say('direito'), 'Manhã'));
  out = tap(pickByTitle(out, 'Simplificado'));
  const pending = replyTo({ type: 'reply', id: pickByTitle(out, '✏️ Digitar') }, table).pending!;

  const cancel = replyTo({ type: 'text', text: 'Cancelar' }, table, pending);
  assert.equal(cancel.pending, null);
  assert.match((cancel.messages[0] as { body: string }).body, /Tem \*bolsa extra\*/);

  const search = replyTo({ type: 'text', text: 'medicina' }, table, pending);
  assert.equal(search.pending, null);
  assert.match((search.messages[0] as { body: string }).body, /Medicina/);

  // Sem espera guardada, a resposta não mexe nela.
  assert.equal(replyTo({ type: 'text', text: 'direito' }, table).pending, undefined);
});

test('aviso da data da tabela (1ª resposta do dia): horário de Brasília; sem data, sem aviso', () => {
  assert.deepEqual(tableDateNotice({ ...table, uploaded_at: '2026-12-07T16:20:00Z' }), {
    kind: 'text',
    body: '📅 Tabela de preços atualizada em *07/12/2026 às 13:20*.',
  });
  assert.equal(tableDateNotice(table), null);
  assert.equal(tableDateNotice(null), null);
});

test('valor da Parcela Leve configurado vale na lista e no texto do bot', () => {
  const t89: BotTable = { ...table, parcelaLeveEntry: 89 };
  const run = (input: Incoming) => checkLimits(handleIncoming(input, t89));
  let out = run({ type: 'text', text: 'direito' });
  out = run({ type: 'reply', id: pickByTitle(out, 'Manhã') });
  out = run({ type: 'reply', id: pickByTitle(out, 'Simplificado') });
  out = run({ type: 'reply', id: pickByTitle(out, 'Sem bolsa extra') });
  assert.match((out[0] as { body: string }).body, /R\$\s89,00 nas primeiras mensalidades/);
  const pl3 = options(out[0]).find(o => o.title === 'Parcela Leve 3')!;
  // (2164,52 − 89) × 3 ÷ 57 = 109,24; 865,81 + 109,24 = 975,05
  assert.match(pl3.description!, /3× R\$\s89,00, depois R\$\s975,05/);
  out = run({ type: 'reply', id: pl3.id });
  assert.match((out[0] as { body: string }).body, /3 primeiras mensalidades: \*R\$\s89,00\*/);
  assert.match((out[0] as { body: string }).body, /57 parcelas de R\$\s109,24/);
});

// ---------------------------------------------------------------------------
// Bot das unidades da área (segundo número)
// ---------------------------------------------------------------------------

/** Mesmo curso EAD em 12 polos da área: a lista de unidades passa de 10 e vira páginas. */
const AREA_POLOS = [
  'POLO COPACABANA - RIO DE JANEIRO - RJ', 'POLO BARRA WORLD - RECREIO - RJ', 'POLO TOM JOBIM - BARRA DA TIJUCA - RJ',
  'POLO GERAL AO VIVO', 'POLO R9 - TAQUARA - RJ', 'POLO WEST SHOPPING - CAMPO GRANDE - RJ', 'POLO MARACANA - RIO DE JANEIRO - RJ',
  'POLO SULACAP - RIO DE JANEIRO - RJ', 'POLO SANTA CRUZ - RIO DE JANEIRO - RJ', 'POLO VARGEM PEQUENA - RIO DE JANEIRO - RJ',
  'POLO JACUECANGA I - ANGRA DOS REIS - RJ', 'POLO CENTRO I - RIO DE JANEIRO - RJ',
];
const areaRows = [HEADER, ...AREA_POLOS.map(p => [p, 2, 'ADMINISTRACAO', 'VIRTUAL', 'BACHARELADO', 'EAD', '535.3', '159 1°S + 199 CT', '-', '-', '-', 8])];
const areaTable: BotTable = { id: 'abc123-xyz', scope: 'area', offers: parseCoursePriceSheet(areaRows, 't.xlsx', 't').offers };
const areaTap = (id: string) => checkLimits(replyTo({ type: 'reply', id }, areaTable, null).messages);

test('bot das unidades: boas-vindas do R9Hub; o do R9 continua igual', () => {
  const area = replyTo({ type: 'text', text: 'oi' }, areaTable, null).messages[0] as { body: string };
  assert.match(area.body, /Eu sou o \*R9Hub\*, o bot de preços da Estácio/);
  assert.match((say('oi')[0] as { body: string }).body, /bot de preços do \*R9\*/);
});

test('bot das unidades: unidade com nome curto, polo embaixo e "Ver mais" depois de 9', () => {
  let out = checkLimits(replyTo({ type: 'text', text: 'administracao' }, areaTable, null).messages);
  assert.match((out[0] as { body: string }).body, /Qual \*unidade\*/);
  const first = options(out[0]);
  assert.equal(first.length, 10);
  assert.deepEqual(first.slice(0, 3).map(o => o.title), ['Angra (Jacuecanga)', 'Barra (Tom Jobim)', 'Campo Grande (West)']);
  assert.equal(first[2].description, 'Polo West Shopping - Campo Grande - RJ');
  assert.equal(first[9].title, 'Ver mais unidades ➡️');
  out = areaTap(first[9].id);
  const second = options(out[0]);
  assert.deepEqual(second.map(o => o.title), ['Sulacap', 'Taquara (R9)', 'Vargem Pequena', '⬅️ Voltar ao começo']);
  // Escolher a unidade da segunda página segue a conversa normalmente.
  out = areaTap(second[1].id);
  assert.match((out[0] as { body: string }).body, /📍 Polo R9 - Taquara - RJ/);
  assert.match((out[0] as { body: string }).body, /forma de ingresso|bolsa extra/);
  // A primeira página de novo pelo "Voltar ao começo".
  assert.equal(options(areaTap(second[3].id)[0])[0].title, 'Angra (Jacuecanga)');
});

test('botão de um bot não vale no outro (tabela marcada por bot)', () => {
  const out = checkLimits(replyTo({ type: 'text', text: 'administracao' }, areaTable, null).messages);
  const areaId = options(out[0])[0].id;
  assert.match((tap(areaId)[0] as { body: string }).body, /tabela de preços foi atualizada/);
});
