import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { cachedLoader } from '../lib/supabasePages';
import { errorText } from '../lib/errors';
import { LIMITES_KEY, definirLimites, juntarLimites, limitesAtuais, type Limites } from '../lib/limites';

const MISSING_TABLE_MESSAGE = 'A tabela app_settings ainda não existe no banco. Rode supabase/coordenacao-cursos.sql no Supabase.';
const isMissingTable = (msg: string) => /app_settings/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg);

const listeners = new Set<(l: Limites) => void>();
const avisar = (l: Limites) => {
  definirLimites(l);
  listeners.forEach(fn => fn(l));
};

/** Limites gravados (app_settings); sem nada gravado, os padrões. */
const loader = cachedLoader(async (): Promise<Limites> => {
  const { data, error } = await supabase.from('app_settings').select('value').eq('key', LIMITES_KEY).maybeSingle();
  if (error) throw error;
  return juntarLimites(data?.value);
});

/** Grava os limites (só admin; o banco recusa os demais) e já aplica no site. */
export async function salvarLimites(value: Limites) {
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await supabase.from('app_settings').upsert({
    key: LIMITES_KEY,
    value,
    updated_at: new Date().toISOString(),
    updated_by: auth.user?.id ?? null,
  });
  if (error) {
    const msg = errorText(error, 'Não foi possível salvar os limites.');
    throw new Error(isMissingTable(msg) ? MISSING_TABLE_MESSAGE : msg);
  }
  loader.invalidate();
  avisar(juntarLimites(value));
}

/**
 * Limites em uso, atualizados quando o banco responde ou quando o admin salva.
 * `carregar` = false não lê o banco (ex.: antes do login); vale o último valor do navegador.
 * Se a leitura falhar, o site segue com o que já tinha (os padrões na primeira vez).
 */
export function useLimites(carregar = true): Limites {
  const [limites, setLimites] = useState<Limites>(limitesAtuais);

  useEffect(() => {
    listeners.add(setLimites);
    return () => { listeners.delete(setLimites); };
  }, []);

  useEffect(() => {
    if (!carregar) return;
    loader.load()
      .then(avisar)
      .catch(err => console.warn('Limites: usando os últimos valores conhecidos.', err));
  }, [carregar]);

  return limites;
}

/** Recarrega do banco (tela de Gestão). */
export async function recarregarLimites(): Promise<Limites> {
  loader.invalidate();
  const l = await loader.load();
  avisar(l);
  return l;
}
