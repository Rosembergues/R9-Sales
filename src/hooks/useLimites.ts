import { useEffect, useState } from 'react';
import { cachedLoader } from '../lib/supabasePages';
import { readAppSettings, saveAppSetting } from '../lib/appSettings';
import { LIMITES_KEY, definirLimites, juntarLimites, limitesAtuais, type Limites } from '../lib/limites';

const listeners = new Set<(l: Limites) => void>();
const avisar = (l: Limites) => {
  definirLimites(l);
  listeners.forEach(fn => fn(l));
};

/** Limites gravados (app_settings); sem nada gravado, os padrões. */
const loader = cachedLoader(async (): Promise<Limites> => juntarLimites((await readAppSettings([LIMITES_KEY])).get(LIMITES_KEY)));

/** Grava os limites (só admin; o banco recusa os demais) e já aplica no site. */
export async function salvarLimites(value: Limites) {
  await saveAppSetting(LIMITES_KEY, value, 'Não foi possível salvar os limites.');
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
