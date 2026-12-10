import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOM_DIA_PADRAO, FECHAMENTO_PADRAO, juntarBomDia, juntarFechamento, tituloFechamento } from './textosEditaveis';

test('textos: sem nada gravado valem os padrões', () => {
  assert.deepEqual(juntarFechamento(undefined), FECHAMENTO_PADRAO);
  assert.deepEqual(juntarBomDia(null), BOM_DIA_PADRAO);
  assert.deepEqual(juntarBomDia('texto solto'), BOM_DIA_PADRAO);
});

test('textos: gravado substitui; vazio só onde pode (rodapé do fechamento)', () => {
  const f = juntarFechamento({ titulo: 'Fechamento {data}', rodape: '', extra: 'ignorado' });
  assert.deepEqual(f, { titulo: 'Fechamento {data}', rodape: '' });
  // Título vazio volta ao padrão; descrição vazia do Bom Dia também.
  assert.equal(juntarFechamento({ titulo: '  ' }).titulo, FECHAMENTO_PADRAO.titulo);
  const b = juntarBomDia({ presencial: '', digital: 'Só EAD', rodape: 123 });
  assert.equal(b.presencial, BOM_DIA_PADRAO.presencial);
  assert.equal(b.digital, 'Só EAD');
  assert.equal(b.rodape, BOM_DIA_PADRAO.rodape);
});

test('título do fechamento troca {data} (quantas vezes aparecer)', () => {
  assert.equal(tituloFechamento(FECHAMENTO_PADRAO.titulo, '10/12/2026'), '📊 *FECHAMENTO DIÁRIO - 10/12/2026*');
  assert.equal(tituloFechamento('{data} · {data}', '01/01/2027'), '01/01/2027 · 01/01/2027');
  assert.equal(tituloFechamento('Sem data', '01/01/2027'), 'Sem data');
});
