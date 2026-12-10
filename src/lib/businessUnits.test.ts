import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buDoGrupo, descricaoBu, gruposDaBu, gruposDoFunil } from './businessUnits.ts';
import { FUNNEL_UNITS } from './funnel.ts';
import { BU_CONFIG } from './relatorioSemanal/fromSystem.ts';
import { getModelMetadata } from './goalImport.ts';
import { getSaleBusinessUnit } from './saleCycle.ts';

test('composição das BUs: grupos, funil e textos', () => {
  assert.deepEqual(gruposDaBu('bu_presencial'), ['graduacao_presencial', 'graduacao_semipresencial', 'graduacao_aovivo']);
  assert.deepEqual(gruposDaBu('bu_digital'), ['graduacao_ead', 'graduacao_dlex']);
  assert.deepEqual(gruposDoFunil('bu_digital'), ['graduacao_ead']);
  assert.equal(descricaoBu('bu_presencial'), 'Presencial, Semipresencial e Ao Vivo');
  assert.equal(descricaoBu('bu_presencial', ' + ', true), 'Presencial + Semi + Ao Vivo');
  assert.equal(buDoGrupo('graduacao_bu_digital'), 'bu_digital');
  assert.equal(buDoGrupo('pos_digital'), null);
});

test('as telas leem a mesma composição (igual à de antes)', () => {
  assert.deepEqual(FUNNEL_UNITS.map(u => [u.key, u.groups.join('+'), u.excelGroups?.join('+') ?? '']), [
    ['bu_presencial', 'graduacao_presencial+graduacao_semipresencial+graduacao_aovivo', ''],
    ['graduacao_presencial', 'graduacao_presencial', ''],
    ['graduacao_semipresencial', 'graduacao_semipresencial', ''],
    ['graduacao_aovivo', 'graduacao_aovivo', ''],
    ['bu_digital', 'graduacao_ead', 'graduacao_ead+graduacao_dlex'],
    ['tecnico_presencial', 'tecnico_presencial', ''],
  ]);
  assert.deepEqual(BU_CONFIG.pres.groups, gruposDoFunil('bu_presencial'));
  assert.equal(getModelMetadata('graduacao_aovivo').bu, 'BU Presencial');
  assert.equal(getModelMetadata('graduacao_dlex').buKey, 'bu_digital');
  assert.equal(getSaleBusinessUnit('Graduação', 'Flex'), 'BU Digital');
  assert.equal(getSaleBusinessUnit('Graduação', 'Semipresencial'), 'BU Presencial');
  assert.equal(getSaleBusinessUnit('Pós-Graduação', 'Pós Digital'), 'Pós-Graduação');
});
