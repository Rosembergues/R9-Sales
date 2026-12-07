import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_SUPABASE_ANON_KEY, DEFAULT_SUPABASE_URL, cleanUrl } from './supabaseConfig';

/**
 * Conexão única com o Supabase usada em todo o R9 Hub.
 *
 * As credenciais vêm de VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (ver .env.example).
 * Sem elas, usa o projeto oficial do R9 Hub. A chave "anon" é pública por natureza:
 * quem protege os dados são as regras de RLS do banco (pasta supabase/).
 */


const url = cleanUrl(import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL);
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY).trim();

/** Endereço da página de nova senha (precisa estar em Authentication → URL Configuration no Supabase). */
export const RESET_PASSWORD_PATH = '/redefinir-senha';

/**
 * O que veio no endereço ao abrir o site, lido ANTES de criar o cliente:
 * o Supabase apaga os dados do link de recuperação assim que os lê.
 */
function readAuthRedirect() {
  if (typeof window === 'undefined') return { isRecovery: false, errorCode: null, errorDescription: null };
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const query = new URLSearchParams(window.location.search);
  return {
    isRecovery: window.location.pathname === RESET_PASSWORD_PATH || hash.get('type') === 'recovery',
    errorCode: hash.get('error_code') || query.get('error_code'),
    errorDescription: hash.get('error_description') || query.get('error_description'),
  };
}

export const authRedirectAtStartup = readAuthRedirect();

export const supabase: SupabaseClient = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true },
});

/** Mantido para os módulos que pedem o cliente por função. */
export function getSupabaseClient(): SupabaseClient {
  return supabase;
}
