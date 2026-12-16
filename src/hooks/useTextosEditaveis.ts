import { useCallback, useEffect, useState } from 'react';
import { cachedLoader } from '../lib/supabasePages';
import { readAppSettings, saveAppSetting } from '../lib/appSettings';
import {
  BOM_DIA_PADRAO,
  FECHAMENTO_PADRAO,
  TEXTOS_KEYS,
  juntarBomDia,
  juntarFechamento,
  type BomDiaTextos,
  type FechamentoTextos,
} from '../lib/textosEditaveis';

export interface TextosEditaveis {
  fechamento: FechamentoTextos;
  bomDia: BomDiaTextos;
}

const PADRAO: TextosEditaveis = { fechamento: FECHAMENTO_PADRAO, bomDia: BOM_DIA_PADRAO };

/** Textos do Fechamento Diário e do Bom Dia (app_settings); sem nada gravado, os padrões. */
const loader = cachedLoader(async (): Promise<TextosEditaveis> => {
  const byKey = await readAppSettings([TEXTOS_KEYS.fechamento, TEXTOS_KEYS.bomDia]);
  return {
    fechamento: juntarFechamento(byKey.get(TEXTOS_KEYS.fechamento)),
    bomDia: juntarBomDia(byKey.get(TEXTOS_KEYS.bomDia)),
  };
});

/** Telas abertas que mostram os textos: recebem a versão nova quando o admin salva. */
const listeners = new Set<(t: TextosEditaveis) => void>();

/** Grava um grupo de textos (só admin; o banco recusa os demais) e avisa as telas abertas. */
async function salvarTextos(key: string, value: object, aplicar: (t: TextosEditaveis) => TextosEditaveis) {
  await saveAppSetting(key, value, 'Não foi possível salvar os textos.');
  loader.invalidate();
  setUltimos(aplicar(ultimos));
}

let ultimos: TextosEditaveis = PADRAO;
const setUltimos = (t: TextosEditaveis) => {
  ultimos = t;
  listeners.forEach(fn => fn(t));
};

/**
 * Textos editáveis com o salvar. Se a leitura falhar, a tela segue com os padrões
 * (o Fechamento e o Bom Dia não podem parar por causa de um texto).
 */
export function useTextosEditaveis() {
  const [textos, setTextos] = useState<TextosEditaveis>(ultimos);

  useEffect(() => {
    listeners.add(setTextos);
    loader.load()
      .then(setUltimos)
      .catch(err => console.warn('Textos editáveis: usando os padrões.', err));
    return () => { listeners.delete(setTextos); };
  }, []);

  const salvarFechamento = useCallback(async (value: FechamentoTextos) => {
    await salvarTextos(TEXTOS_KEYS.fechamento, value, t => ({ ...t, fechamento: juntarFechamento(value) }));
  }, []);

  const salvarBomDia = useCallback(async (value: BomDiaTextos) => {
    await salvarTextos(TEXTOS_KEYS.bomDia, value, t => ({ ...t, bomDia: juntarBomDia(value) }));
  }, []);

  return { ...textos, salvarFechamento, salvarBomDia };
}
