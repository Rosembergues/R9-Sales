import { stripAccents } from './text';

/**
 * Composição das BUs da Graduação: o ÚNICO lugar que diz qual modalidade é de qual BU.
 *
 * Para mudar uma modalidade de BU, troque o `bu` dela aqui. A regra vale para tudo:
 * BU gravada nas vendas novas, Ranking, Importar Metas e Gerenciar Metas, quadros da Home,
 * Desempenho (funil), Bom Dia e Relatório Semanal, inclusive os textos que listam
 * as modalidades.
 *
 * Os `group` são os goal_groups gravados no banco. Não mude o `group` de uma modalidade
 * que já existe, senão os dados já importados deixam de ser encontrados.
 */

export type BuGraduacao = 'bu_presencial' | 'bu_digital';

export interface ModalidadeGraduacao {
  group: string;
  /** Nome completo (quadros, textos). */
  nome: string;
  /** Nome curto (espaços apertados). */
  curto: string;
  bu: BuGraduacao;
}

export const MODALIDADES_GRADUACAO: readonly ModalidadeGraduacao[] = [
  { group: 'graduacao_presencial', nome: 'Presencial', curto: 'Presencial', bu: 'bu_presencial' },
  { group: 'graduacao_semipresencial', nome: 'Semipresencial', curto: 'Semi', bu: 'bu_presencial' },
  { group: 'graduacao_aovivo', nome: 'Ao Vivo', curto: 'Ao Vivo', bu: 'bu_presencial' },
  { group: 'graduacao_ead', nome: 'EAD', curto: 'EAD', bu: 'bu_digital' },
  { group: 'graduacao_dlex', nome: 'Flex', curto: 'Flex', bu: 'bu_digital' },
];

interface BuInfo {
  nome: 'BU Presencial' | 'BU Digital';
  /** goal_group da meta da BU inteira (Importar Metas, quando a planilha vem por BU). */
  grupoDaBuInteira: string;
  /**
   * Quando o PDF do funil (importação diária) vem com a BU inteira, o goal_group em que ele
   * é gravado. Sem isso, o funil da BU é a soma dos PDFs de cada modalidade.
   */
  funilInteiroEm?: string;
}

export const BUS_GRADUACAO: Record<BuGraduacao, BuInfo> = {
  bu_presencial: { nome: 'BU Presencial', grupoDaBuInteira: 'graduacao_bu_presencial' },
  // O PDF da BU Digital já vem inteiro (EAD + Flex) e é gravado como graduacao_ead.
  bu_digital: { nome: 'BU Digital', grupoDaBuInteira: 'graduacao_bu_digital', funilInteiroEm: 'graduacao_ead' },
};

export const BU_KEYS = Object.keys(BUS_GRADUACAO) as BuGraduacao[];

export const modalidadesDaBu = (bu: BuGraduacao) => MODALIDADES_GRADUACAO.filter(m => m.bu === bu);

/** goal_groups das modalidades da BU (metas do Excel, vendas). */
export const gruposDaBu = (bu: BuGraduacao) => modalidadesDaBu(bu).map(m => m.group);

/** goal_groups que somam a BU nos PDFs do funil (importação diária). */
export const gruposDoFunil = (bu: BuGraduacao) => {
  const inteiro = BUS_GRADUACAO[bu].funilInteiroEm;
  return inteiro ? [inteiro] : gruposDaBu(bu);
};

const semAcento = (v: unknown) => stripAccents(v).trim().toLowerCase();

/**
 * goal_group da modalidade da Graduação pelo nome, como vem na venda ou no relatório do
 * Power BI ("Semipresencial", "AO VIVO", "Flex"...). Aceita o nome, o nome curto e o final do
 * group ("dlex", "aovivo"), sem diferenciar acento, maiúscula, espaço ou hífen.
 * Modalidade desconhecida (ou vazia) → null.
 */
export function grupoDaModalidade(nome: unknown): string | null {
  const t = semAcento(nome);
  if (!t) return null;
  const compacto = t.replace(/[\s-]+/g, '');
  const m = MODALIDADES_GRADUACAO.find(x =>
    semAcento(x.nome) === t || semAcento(x.curto) === t || x.group === `graduacao_${compacto}` || semAcento(x.nome).replace(/[\s-]+/g, '') === compacto,
  );
  return m?.group ?? null;
}

/** BU de um goal_group da graduação (modalidade ou BU inteira); null fora da graduação. */
export function buDoGrupo(group: string): BuGraduacao | null {
  const m = MODALIDADES_GRADUACAO.find(x => x.group === group);
  if (m) return m.bu;
  return BU_KEYS.find(bu => BUS_GRADUACAO[bu].grupoDaBuInteira === group) ?? null;
}

/**
 * Modalidades da BU por extenso. `sep: 'e'` → "Presencial, Semipresencial e Ao Vivo";
 * outro separador → "Presencial + Semipresencial + Ao Vivo".
 */
export function descricaoBu(bu: BuGraduacao, sep: 'e' | string = 'e', curto = false): string {
  const nomes = modalidadesDaBu(bu).map(m => (curto ? m.curto : m.nome));
  if (sep !== 'e') return nomes.join(sep);
  return nomes.length <= 1 ? nomes.join('') : `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`;
}
