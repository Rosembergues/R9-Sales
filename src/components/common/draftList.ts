import { useMemo, type Dispatch, type SetStateAction } from 'react';

/**
 * Lista em edição das telas de Configurações (Cursos da Coordenação, Prioridades das Tarefas):
 * cada linha tem uma `key` só da tela, e as ações de mudar, mover, remover e adicionar são as mesmas.
 */

/** Chave de uma linha nova (só para a tela; não vai para o banco). */
export const novaChave = (prefixo: string) => `${prefixo}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export function useDraftListActions<T extends { key: string }>(setDrafts: Dispatch<SetStateAction<T[]>>) {
  return useMemo(() => ({
    /** Altera campos de uma linha. */
    mudar: (key: string, patch: Partial<T>) => setDrafts(ds => ds.map(d => (d.key === key ? { ...d, ...patch } : d))),
    /** Troca a linha `index` com a de cima (-1) ou a de baixo (+1). */
    mover: (index: number, delta: number) =>
      setDrafts(ds => {
        const alvo = index + delta;
        if (alvo < 0 || alvo >= ds.length) return ds;
        const next = [...ds];
        [next[index], next[alvo]] = [next[alvo], next[index]];
        return next;
      }),
    remover: (key: string) => setDrafts(ds => ds.filter(d => d.key !== key)),
    /** Acrescenta no fim a linha criada por `nova` (recebe a lista atual). */
    adicionar: (nova: (ds: T[]) => T) => setDrafts(ds => [...ds, nova(ds)]),
  }), [setDrafts]);
}
