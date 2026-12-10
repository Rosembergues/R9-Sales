import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { cachedLoader } from '../lib/supabasePages';
import { errorText } from '../lib/errors';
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

const MISSING_TABLE_MESSAGE = 'A tabela app_settings ainda não existe no banco. Rode supabase/coordenacao-cursos.sql no Supabase.';
const isMissingTable = (msg: string) => /app_settings/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg);

/** Textos do Fechamento Diário e do Bom Dia (app_settings); sem nada gravado, os padrões. */
const loader = cachedLoader(async (): Promise<TextosEditaveis> => {
  const { data, error } = await supabase
    .from('app_settings')
    .select('key, value')
    .in('key', [TEXTOS_KEYS.fechamento, TEXTOS_KEYS.bomDia]);
  if (error) throw error;
  const byKey = new Map((data ?? []).map(r => [r.key as string, r.value as unknown]));
  return {
    fechamento: juntarFechamento(byKey.get(TEXTOS_KEYS.fechamento)),
    bomDia: juntarBomDia(byKey.get(TEXTOS_KEYS.bomDia)),
  };
});

/** Grava um grupo de textos (só admin; o banco recusa os demais). */
async function salvarTextos(key: string, value: object) {
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await supabase.from('app_settings').upsert({
    key,
    value,
    updated_at: new Date().toISOString(),
    updated_by: auth.user?.id ?? null,
  });
  if (error) {
    const msg = errorText(error, 'Não foi possível salvar os textos.');
    throw new Error(isMissingTable(msg) ? MISSING_TABLE_MESSAGE : msg);
  }
  loader.invalidate();
}

/**
 * Textos editáveis com o salvar. Se a leitura falhar, a tela segue com os padrões
 * (o Fechamento e o Bom Dia não podem parar por causa de um texto).
 */
export function useTextosEditaveis() {
  const [textos, setTextos] = useState<TextosEditaveis>(PADRAO);

  useEffect(() => {
    let alive = true;
    loader.load()
      .then(t => { if (alive) setTextos(t); })
      .catch(err => console.warn('Textos editáveis: usando os padrões.', err));
    return () => { alive = false; };
  }, []);

  const salvarFechamento = useCallback(async (value: FechamentoTextos) => {
    await salvarTextos(TEXTOS_KEYS.fechamento, value);
    setTextos(t => ({ ...t, fechamento: juntarFechamento(value) }));
  }, []);

  const salvarBomDia = useCallback(async (value: BomDiaTextos) => {
    await salvarTextos(TEXTOS_KEYS.bomDia, value);
    setTextos(t => ({ ...t, bomDia: juntarBomDia(value) }));
  }, []);

  return { ...textos, salvarFechamento, salvarBomDia };
}
