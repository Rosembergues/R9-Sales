import { supabase } from '../lib/supabase';
import { cachedLoader, useCachedLoader } from '../lib/supabasePages';
import { withMissingSqlHint } from '../lib/errors';
import { readAppSettings } from '../lib/appSettings';
import type { ConfigCoordenacao, CursoCoordenacao } from '../lib/coordenacao';

/** Chave do crescimento sobre o ano anterior em app_settings. */
const FATOR_SETTING = 'coordenacao_fator_crescimento';
const FATOR_PADRAO = 1.2;

const MISSING_TABLE_MESSAGE =
  'O cadastro de cursos da Coordenação ainda não existe no banco. Rode supabase/coordenacao-cursos.sql no Supabase.';

/** Erro do banco com o aviso de "rode o SQL" quando a tabela ainda não existe. */
export const coordenacaoError = (err: unknown) =>
  withMissingSqlHint(err, ['coordenacao_cursos', 'app_settings', 'salvar_cursos_coordenacao'], MISSING_TABLE_MESSAGE);

interface CursoRow {
  curso: string;
  coordenador: string;
  meta_fechamento: number | string | null;
  ordem: number;
}

/** Cursos (coordenacao_cursos, na ordem da arte) e crescimento (app_settings). */
const loader = cachedLoader(async (): Promise<ConfigCoordenacao> => {
  const [cursos, settings] = await Promise.all([
    supabase.from('coordenacao_cursos').select('curso, coordenador, meta_fechamento, ordem').order('ordem').order('curso'),
    readAppSettings([FATOR_SETTING]).catch(err => { throw coordenacaoError(err); }),
  ]);
  if (cursos.error) throw coordenacaoError(cursos.error);
  const valor = Number(settings.get(FATOR_SETTING));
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
