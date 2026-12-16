/**
 * Texto de um erro qualquer (Error, erro do Supabase ou valor solto), com reserva.
 * Use em `catch (err)` no lugar de `err: any`.
 */
export function errorText(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  if (typeof err === 'string' && err) return err;
  return fallback;
}

/**
 * Erro de tabela ou função que ainda não existe no banco (o SQL do recurso não foi rodado).
 * `nomes` = tabelas/funções do recurso que podem aparecer na mensagem do Supabase.
 */
export function isMissingDbObject(err: unknown, nomes: string[]): boolean {
  const msg = errorText(err, '');
  return nomes.some(n => msg.includes(n)) && /(does not exist|schema cache|not find)/i.test(msg);
}

/** Troca o erro de "não existe no banco" por um aviso dizendo qual SQL rodar; os demais passam iguais. */
export const withMissingSqlHint = (err: unknown, nomes: string[], aviso: string): unknown =>
  isMissingDbObject(err, nomes) ? new Error(aviso) : err;
