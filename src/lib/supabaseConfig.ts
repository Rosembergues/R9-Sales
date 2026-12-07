/**
 * Projeto Supabase oficial do R9 Hub, sem dependências: usado pelo site (supabase.ts)
 * e pelo bot de WhatsApp (server/). A chave "anon" é pública por natureza; quem protege
 * os dados são as regras de RLS do banco (pasta supabase/).
 */
export const DEFAULT_SUPABASE_URL = 'https://wqdrybpjfvuzrnozomxa.supabase.co';
export const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndxZHJ5YnBqZnZ1enJub3pvbXhhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNTEzMDEsImV4cCI6MjEwMzkyNzMwMX0.MEIL2IfMECBU-Fy5MRxp9XlMhElJU_rOpuH3K36MGTo';

/** Remove sufixos colados por engano na URL (/rest/v1, /auth/v1, barra final). */
export const cleanUrl = (url: string) =>
  url.trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/auth\/v1\/?$/i, '').replace(/\/+$/, '');
