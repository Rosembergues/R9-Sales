import { supabase } from './supabase';
import { errorText, withMissingSqlHint } from './errors';

/**
 * Configurações gerais do site (tabela app_settings: chave → valor em JSON).
 * Limites e Alertas, textos editáveis e o crescimento da Coordenação passam por aqui.
 * A tabela é criada por supabase/coordenacao-cursos.sql; só admin grava (regra do banco).
 */

const APP_SETTINGS_MISSING =
  'A tabela app_settings ainda não existe no banco. Rode supabase/coordenacao-cursos.sql no Supabase.';

/** Valores gravados das chaves pedidas (chave ausente = nada gravado ainda). */
export async function readAppSettings(keys: string[]): Promise<Map<string, unknown>> {
  const { data, error } = await supabase.from('app_settings').select('key, value').in('key', keys);
  if (error) throw withMissingSqlHint(error, ['app_settings'], APP_SETTINGS_MISSING);
  return new Map((data ?? []).map(r => [r.key as string, r.value as unknown]));
}

/** Grava uma chave (só admin; o banco recusa os demais). `fallback` = mensagem se o erro vier sem texto. */
export async function saveAppSetting(key: string, value: unknown, fallback: string): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await supabase.from('app_settings').upsert({
    key,
    value,
    updated_at: new Date().toISOString(),
    updated_by: auth.user?.id ?? null,
  });
  if (error) {
    const err = withMissingSqlHint(error, ['app_settings'], APP_SETTINGS_MISSING);
    throw err instanceof Error ? err : new Error(errorText(err, fallback));
  }
}
