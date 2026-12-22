import { useEffect, useState } from 'react';
import { errorText } from './errors';

/** O Supabase devolve no máximo 1000 linhas por consulta, mesmo com limit maior. */
const PAGE = 1000;

type Page<T> = (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>;

/**
 * Lê todas as linhas de uma consulta, de 1000 em 1000. A consulta precisa ter
 * uma ordem estável (order por colunas que identificam a linha), senão uma
 * página pode repetir ou pular linhas.
 */
export async function allRows<T>(page: Page<T>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

/**
 * Igual a allRows, mas busca ao mesmo tempo as páginas que já se sabe que existem
 * (`esperado` = quantas linhas a consulta deve ter). Se vier mais do que o esperado,
 * continua página a página; se vier menos, só sobram páginas vazias.
 */
export async function allRowsParalelo<T>(page: Page<T>, esperado: number): Promise<T[]> {
  const paginas = Math.max(1, Math.ceil((esperado + 1) / PAGE));
  const partes = await Promise.all(
    Array.from({ length: paginas }, (_, i) => page(i * PAGE, (i + 1) * PAGE - 1)),
  );
  const out: T[] = [];
  for (const { data, error } of partes) {
    if (error) throw error;
    out.push(...(data ?? []));
  }
  const ultima = partes[partes.length - 1].data ?? [];
  if (ultima.length < PAGE) return out;
  for (let from = paginas * PAGE; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

/** Faz `tarefas` com no máximo `limite` ao mesmo tempo, mantendo a ordem do resultado. */
export async function emParalelo<T>(tarefas: (() => Promise<T>)[], limite = 4): Promise<T[]> {
  const out: T[] = new Array(tarefas.length);
  let proxima = 0;
  const trabalhador = async () => {
    while (proxima < tarefas.length) {
      const i = proxima++;
      out[i] = await tarefas[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, tarefas.length) }, trabalhador));
  return out;
}

/** Busca guardada por alguns minutos: telas que usam os mesmos dados não buscam de novo. */
export interface CachedLoader<T> {
  load: () => Promise<T>;
  invalidate: () => void;
}

export function cachedLoader<T>(fetch: () => Promise<T>, ttlMs = 5 * 60 * 1000): CachedLoader<T> {
  let cache: { at: number; promise: Promise<T> } | null = null;
  return {
    load() {
      if (cache && Date.now() - cache.at < ttlMs) return cache.promise;
      const promise = fetch();
      cache = { at: Date.now(), promise };
      promise.catch(() => { cache = null; });
      return promise;
    },
    invalidate() {
      cache = null;
    },
  };
}

/** Estado de uma busca guardada: os dados (ou `empty` enquanto carrega), loading e error. */
export function useCachedLoader<T extends object>(
  loader: CachedLoader<T>,
  empty: T,
  errorMessage: string,
): T & { loading: boolean; error: string | null } {
  const [state, setState] = useState<T & { loading: boolean; error: string | null }>({ ...empty, loading: true, error: null });

  useEffect(() => {
    let alive = true;
    loader.load()
      .then(loaded => { if (alive) setState({ ...loaded, loading: false, error: null }); })
      .catch((err: unknown) => {
        console.warn(errorMessage, err);
        if (alive) setState(s => ({ ...s, loading: false, error: errorText(err, errorMessage) }));
      });
    return () => { alive = false; };
  }, [loader, errorMessage]);

  return state;
}
