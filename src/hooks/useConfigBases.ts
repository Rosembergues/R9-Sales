import { useCachedLoader } from '../lib/supabasePages';
import { configBasesLoader } from '../lib/baseContatosService';
import { configPadrao } from '../lib/baseDefinicoes';

const PADRAO = configPadrao();

/** Bases e listas configuradas (Configurações → Bases de Contato). Enquanto carrega, ou se falhar, as de fábrica. */
export const useConfigBases = () => useCachedLoader(configBasesLoader, PADRAO, 'Erro ao carregar a configuração das bases.');
