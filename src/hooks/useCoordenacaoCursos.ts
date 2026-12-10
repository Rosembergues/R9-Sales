import { supabase } from '../lib/supabase';
import { cachedLoader, useCachedLoader } from '../lib/supabasePages';
import type { ConfigCoordenacao, CursoCoordenacao } from '../lib/coordenacao';

/** Chave do crescimento sobre o ano anterior em app_settings. */
export const FATOR_SETTING = 'coordenacao_fator_crescimento';
const FATOR_PADRAO = 1.2;

const MISSING_TABLE_MESSAGE =
  'O cadastro de cursos da Coordenação ainda não existe no banco. Rode supabase/coordenacao-cursos.sql no Supabase.';

const isMissingTable = (err: unknown) => {
  const msg = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err ?? '');
  return /(coordenacao_cursos|app_settings|salvar_cursos_coordenacao)/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg);
};

/** Erro do banco com o aviso de "rode o SQL" quando a tabela ainda não existe. */
export const coordenacaoError = (err: unknown) => (isMissingTable(err) ? new Error(MISSING_TABLE_MESSAGE) : err);

interface CursoRow {
  curso: string;
  coordenador: string;
  meta_fechamento: number | string | null;
  ordem: number;
}

/** Cursos (coordenacao_cursos, na ordem da arte) e crescimento (app_settings). */
const loader = cachedLoader(async (): Promise<ConfigCoordenacao> => {
  const [cursos, fator] = await Promise.all([
    supabase.from('coordenacao_cursos').select('curso, coordenador, meta_fechamento, ordem').order('ordem').order('curso'),
    supabase.from('app_settings').select('value').eq('key', FATOR_SETTING).maybeSingle(),
  ]);
  if (cursos.error) throw coordenacaoError(cursos.error);
  if (fator.error) throw coordenacaoError(fator.error);
  const valor = Number(fator.data?.value);
  return {
    cursos: ((cursos.data ?? []) as CursoRow[]).map((r): CursoCoordenacao => ({
      curso: r.curso,
      coordenador: r.coordenador,
      metaFechamento: r.meta_fechamento === null || r.meta_fechamento === '' ? null : Number(r.meta_fechamento),
    })),
    fatorCrescimento: valor > 0 ? valor : FATOR_PADRAO,
  };
});

export const loadCoordenacaoConfig = loader.load;
export const invalidateCoordenacaoConfig = loader.invalidate;

export const useCoordenacaoCursos = () =>
  useCachedLoader(loader, { cursos: [], fatorCrescimento: FATOR_PADRAO }, 'Erro ao carregar os cursos da Coordenação.');
