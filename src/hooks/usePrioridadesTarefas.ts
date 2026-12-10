import { supabase } from '../lib/supabase';
import { cachedLoader, useCachedLoader } from '../lib/supabasePages';
import { DEFAULT_PRIORITIES, isTone, type PriorityDef } from '../planner/utils/priorities';

export const MISSING_PRIORITIES_MESSAGE =
  'O cadastro de prioridades ainda não existe no banco. Rode supabase/tarefas-prioridades.sql no Supabase.';

export const isMissingPrioritiesTable = (err: unknown) => {
  const msg = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err ?? '');
  return /(tarefas_prioridades|salvar_prioridades_tarefas)/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg);
};

export interface PrioridadesState {
  prioridades: PriorityDef[];
  /** A tabela ainda não foi criada: as telas usam a lista de antes. */
  faltaTabela: boolean;
}

interface PrioridadeRow {
  nome: string;
  cor: string;
  padrao: boolean;
  ordem: number;
}

/** Prioridades na ordem da tela de Gestão. Sem a tabela, a lista de antes (o Planejamento não para). */
const loader = cachedLoader(async (): Promise<PrioridadesState> => {
  const { data, error } = await supabase.from('tarefas_prioridades').select('nome, cor, padrao, ordem').order('ordem').order('nome');
  if (error) {
    if (isMissingPrioritiesTable(error)) return { prioridades: DEFAULT_PRIORITIES, faltaTabela: true };
    throw error;
  }
  const rows = (data ?? []) as PrioridadeRow[];
  if (!rows.length) return { prioridades: DEFAULT_PRIORITIES, faltaTabela: false };
  return {
    prioridades: rows.map(r => ({ nome: r.nome, cor: isTone(r.cor) ? r.cor : 'slate', padrao: !!r.padrao })),
    faltaTabela: false,
  };
});

export const loadPrioridadesTarefas = loader.load;
export const invalidatePrioridadesTarefas = loader.invalidate;

const EMPTY: PrioridadesState = { prioridades: DEFAULT_PRIORITIES, faltaTabela: false };

/** Prioridades para as telas; enquanto carrega (ou se falhar), a lista de antes. */
export const usePrioridadesTarefas = () => useCachedLoader(loader, EMPTY, 'Erro ao carregar as prioridades das tarefas.');
