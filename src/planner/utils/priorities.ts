/**
 * Prioridades das tarefas: cadastro em tarefas_prioridades (Configurações → Prioridades das Tarefas).
 * Cada prioridade tem um tom da paleta abaixo, usado igual em todas as telas do Planejamento.
 * As classes ficam escritas por inteiro para o Tailwind encontrá-las no build.
 */

export type PriorityTone = 'rose' | 'orange' | 'amber' | 'emerald' | 'blue' | 'violet' | 'slate';

export interface PriorityDef {
  nome: string;
  cor: PriorityTone;
  /** Prioridade das tarefas novas (só uma). */
  padrao: boolean;
}

interface ToneStyle {
  label: string;
  /** Bolinha (calendário do mês, amostra). */
  dot: string;
  /** Faixa à esquerda do cartão. */
  border: string;
  /** Etiqueta com borda (detalhe da tarefa). */
  badge: string;
  /** Etiqueta pequena sem borda (cartão). */
  chip: string;
}

export const PRIORITY_TONES: Record<PriorityTone, ToneStyle> = {
  rose: { label: 'Vermelho', dot: 'bg-rose-500', border: 'border-l-[3px] border-l-rose-500', badge: 'bg-rose-50 text-rose-700 border-rose-200', chip: 'bg-rose-50 text-rose-700' },
  orange: { label: 'Laranja', dot: 'bg-orange-500', border: 'border-l-[3px] border-l-orange-500', badge: 'bg-orange-50 text-orange-700 border-orange-200', chip: 'bg-orange-50 text-orange-700' },
  amber: { label: 'Amarelo', dot: 'bg-amber-500', border: 'border-l-[3px] border-l-amber-500', badge: 'bg-amber-50 text-amber-700 border-amber-200', chip: 'bg-amber-50 text-amber-700' },
  emerald: { label: 'Verde', dot: 'bg-emerald-500', border: 'border-l-[3px] border-l-emerald-500', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', chip: 'bg-emerald-50 text-emerald-700' },
  blue: { label: 'Azul', dot: 'bg-blue-500', border: 'border-l-[3px] border-l-blue-500', badge: 'bg-blue-50 text-blue-700 border-blue-200', chip: 'bg-blue-50 text-blue-700' },
  violet: { label: 'Roxo', dot: 'bg-violet-500', border: 'border-l-[3px] border-l-violet-500', badge: 'bg-violet-50 text-violet-700 border-violet-200', chip: 'bg-violet-50 text-violet-700' },
  slate: { label: 'Cinza', dot: 'bg-slate-300', border: 'border-l-[3px] border-l-slate-300', badge: 'bg-slate-100 text-slate-700 border-slate-200', chip: 'bg-slate-100 text-slate-600' },
};

export const TONE_KEYS = Object.keys(PRIORITY_TONES) as PriorityTone[];

/** Lista de antes, usada enquanto o banco não responde ou se a tabela ainda não existe. */
export const DEFAULT_PRIORITIES: PriorityDef[] = [
  { nome: 'Urgente', cor: 'rose', padrao: false },
  { nome: 'Alta', cor: 'amber', padrao: true },
  { nome: 'Média', cor: 'blue', padrao: false },
  { nome: 'Baixa', cor: 'slate', padrao: false },
];

export const isTone = (v: unknown): v is PriorityTone => typeof v === 'string' && v in PRIORITY_TONES;

/** Estilo da prioridade pelo nome; nome fora da lista (tarefa antiga) fica cinza. */
export const priorityStyle = (list: PriorityDef[], nome: string | null | undefined): ToneStyle => {
  const def = list.find(p => p.nome === nome);
  return PRIORITY_TONES[def?.cor ?? 'slate'];
};

/** Nome da prioridade padrão (a marcada, senão a primeira). */
export const defaultPriority = (list: PriorityDef[]): string =>
  (list.find(p => p.padrao) ?? list[0])?.nome ?? 'Alta';

/** Opções do seletor: a lista, mais o valor atual se ele não está nela (tarefa antiga). */
export const priorityOptions = (list: PriorityDef[], atual?: string | null): string[] => {
  const nomes = list.map(p => p.nome);
  return atual && !nomes.includes(atual) ? [...nomes, atual] : nomes;
};

/** Problema na lista editada (antes de gravar), ou null. */
export function validarPrioridades(lista: Array<{ nome: string; padrao: boolean }>): string | null {
  if (!lista.length) return 'A lista precisa ter pelo menos uma prioridade.';
  if (lista.some(p => !p.nome.trim())) return 'Toda prioridade precisa de um nome.';
  const vistos = new Set<string>();
  for (const p of lista) {
    const k = p.nome.trim().toLocaleLowerCase('pt-BR');
    if (vistos.has(k)) return `A prioridade "${p.nome.trim()}" aparece duas vezes.`;
    vistos.add(k);
  }
  if (lista.filter(p => p.padrao).length !== 1) return 'Escolha uma prioridade padrão.';
  return null;
}

/**
 * O que a gravação faz com as tarefas: `anterior` é o nome gravado da linha (vazio = nova).
 * Renomeada → as tarefas passam para o nome novo; removida → passam para a padrão (como no banco).
 */
export function impactoDaGravacao(
  gravadas: string[],
  lista: Array<{ nome: string; anterior: string | null }>,
): { renomeadas: Array<{ de: string; para: string }>; removidas: string[] } {
  const renomeadas = lista
    .filter(p => p.anterior && p.anterior !== p.nome.trim())
    .map(p => ({ de: p.anterior as string, para: p.nome.trim() }));
  const mantidas = new Set(lista.flatMap(p => [p.nome.trim(), p.anterior ?? '']));
  const removidas = gravadas.filter(n => !mantidas.has(n));
  return { renomeadas, removidas };
}

/** Troca de nome entre duas prioridades (A→B e B→A) juntaria as duas: o banco recusa. */
export const trocaDeNomes = (lista: Array<{ nome: string; anterior: string | null }>): boolean =>
  lista.some((a, i) =>
    a.anterior && a.anterior !== a.nome.trim()
    && lista.some((b, j) => j !== i && b.anterior === a.nome.trim()));
