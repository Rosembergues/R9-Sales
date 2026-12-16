import type { DatabaseGoalRecord, Goal, Sale, UserGoalData } from '../../types';
import { stripAccents } from '../../lib/text';
import { buDoGrupo, descricaoBu } from '../../lib/businessUnits';
import { saleGoalGroup } from '../../lib/saleCycle';

export type RankingOperation =
  | 'todos_produtos'
  | 'graduacao_total'
  | 'bu_presencial'
  | 'bu_digital'
  | 'pos'
  | 'tecnico';

export const RANKING_OPERATION_OPTIONS: Array<{
  value: RankingOperation;
  label: string;
  description: string;
}> = [
  { value: 'todos_produtos', label: 'Todos os Produtos', description: 'Graduação + Pós + Técnico' },
  { value: 'graduacao_total', label: 'Graduação Total', description: 'BU Presencial + BU Digital' },
  { value: 'bu_presencial', label: 'BU Presencial', description: descricaoBu('bu_presencial', 'e', true) },
  { value: 'bu_digital', label: 'BU Digital', description: descricaoBu('bu_digital', 'e', true) },
  { value: 'pos', label: 'Pós-Graduação', description: 'Todas as modalidades de Pós' },
  { value: 'tecnico', label: 'Curso Técnico', description: 'Técnico Presencial' },
];

function normalizeRankingText(value: unknown): string {
  return stripAccents(value).trim().toLowerCase();
}

/** Onde a venda entra no ranking. Graduação sem modalidade (venda incompleta) não tem BU. */
type SaleRankingOperation = Exclude<RankingOperation, 'todos_produtos' | 'graduacao_total'> | 'graduacao_sem_bu';

function getSaleRankingOperation(sale: Sale): SaleRankingOperation {
  const product = normalizeRankingText(sale.custom_data?.main_product || sale.product_name || '');
  const modality = normalizeRankingText(sale.custom_data?.modality || '');
  const businessUnit = normalizeRankingText(sale.custom_data?.business_unit || '');

  // Produto vem primeiro para que "Pós Digital" não entre na BU Digital da Graduação.
  if (product.includes('pos')) return 'pos';
  if (product.includes('tecnico') || modality.includes('tecnico')) return 'tecnico';

  // BU pela modalidade (composição em businessUnits.ts), para valer também nas vendas antigas
  // se uma modalidade mudar de BU. Modalidade desconhecida: a BU gravada na venda.
  const group = modality ? saleGoalGroup(sale.custom_data?.main_product || sale.product_name, sale.custom_data?.modality) : null;
  const bu = group ? buDoGrupo(group) : null;
  if (bu) return bu;
  if (businessUnit.includes('digital') || modality.includes('digital')) return 'bu_digital';
  if (businessUnit.includes('presencial') || modality) return 'bu_presencial';
  // Sem modalidade e sem BU: conta na Graduação Total, mas em nenhuma das BUs.
  return 'graduacao_sem_bu';
}

export function saleMatchesRankingOperation(sale: Sale, operation: RankingOperation): boolean {
  if (operation === 'todos_produtos') return true;

  const saleOperation = getSaleRankingOperation(sale);
  if (operation === 'graduacao_total') {
    return saleOperation === 'bu_presencial' || saleOperation === 'bu_digital' || saleOperation === 'graduacao_sem_bu';
  }
  return saleOperation === operation;
}

/** Campos de alvo que o ranking lê de uma meta (de public.goals ou já resumida). */
type GoalTargets = { user_id?: string } & Partial<Record<'target_total' | 'target_graduacao' | 'target_bu_presencial' | 'target_bu_digital' | 'target_pos' | 'target_tecnico', unknown>>;

export function getRankingOperationTarget(
  goal: GoalTargets | UserGoalData | undefined,
  operation: RankingOperation,
): number {
  if (!goal) return 0;

  const buPresencial = Number(goal.target_bu_presencial) || 0;
  const buDigital = Number(goal.target_bu_digital) || 0;

  switch (operation) {
    case 'todos_produtos': {
      // target_total é a soma de BU Presencial, BU Digital, Pós e Técnico.
      // Usa a meta consolidada; metas antigas sem ela caem na soma das categorias.
      const consolidatedTarget = Number(goal.target_total) || 0;
      if (consolidatedTarget > 0) return consolidatedTarget;
      const graduationTarget = Number(goal.target_graduacao) || buPresencial + buDigital;
      return graduationTarget + (Number(goal.target_pos) || 0) + (Number(goal.target_tecnico) || 0);
    }
    case 'graduacao_total': {
      const hasBuTargets = goal.target_bu_presencial !== undefined || goal.target_bu_digital !== undefined;
      const combinedBuTarget = buPresencial + buDigital;
      return hasBuTargets && combinedBuTarget > 0 ? combinedBuTarget : (Number(goal.target_graduacao) || 0);
    }
    case 'bu_presencial':
      return buPresencial;
    case 'bu_digital':
      return buDigital;
    case 'pos':
      return Number(goal.target_pos) || 0;
    case 'tecnico':
      return Number(goal.target_tecnico) || 0;
    default:
      return 0;
  }
}

/** Meta lida do banco (ou do cache local) no formato que o ranking usa. */
export function parseGoalData(g: DatabaseGoalRecord | Goal): UserGoalData {
  const targetTotal = g.target_total !== undefined ? Number(g.target_total) || 0 : 0;
  const targetBuPresencial = g.target_bu_presencial != null ? Number(g.target_bu_presencial) || 0 : undefined;
  const targetBuDigital = g.target_bu_digital != null ? Number(g.target_bu_digital) || 0 : undefined;
  const hasBuTargets = targetBuPresencial !== undefined || targetBuDigital !== undefined;
  const buGraduacaoTarget = (targetBuPresencial || 0) + (targetBuDigital || 0);
  const legacyGraduacaoTarget = Number(g.target_graduacao) || (targetTotal > 0 ? targetTotal : 0);
  const targetGraduacao = hasBuTargets && buGraduacaoTarget > 0 ? buGraduacaoTarget : legacyGraduacaoTarget;
  const targetPos = Number(g.target_pos) || 0;
  const targetTecnico = Number(g.target_tecnico) || 0;
  const finalTotal = targetTotal > 0 ? targetTotal : targetGraduacao + targetPos + targetTecnico;

  return {
    target_bu_presencial: targetBuPresencial,
    target_bu_digital: targetBuDigital,
    target_graduacao: targetGraduacao,
    target_pos: targetPos,
    target_tecnico: targetTecnico,
    target_total: finalTotal,
  };
}
