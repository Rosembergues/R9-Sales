/**
 * Períodos acadêmicos (tabela academic_periods, editada em Configurações → Períodos Acadêmicos).
 * Regras sem tela: formato do código, ordem e qual período é o padrão.
 */

/** public.academic_periods — um período acadêmico. */
export interface AcademicPeriodRow {
  code: string;
  /** Data limite (aaaa-mm-dd) ou null se ainda não cadastrada. */
  closing_date: string | null;
  /** Em captação (true) ou encerrado (false). */
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

/** Código no formato do Power BI: ano.número (2026.4, 2027.1). */
export const PERIOD_CODE_RE = /^\d{4}\.\d+$/;

/** Limpa o que foi digitado ("2027,2 " → "2027.2"). Devolve '' se não for um código válido. */
export function normalizePeriodCode(raw: string): string {
  const clean = raw.trim().replace(',', '.');
  return PERIOD_CODE_RE.test(clean) ? clean : '';
}

const parts = (code: string) => code.split('.').map(n => Number(n) || 0);

/** Compara dois códigos pelo ano e depois pelo número (2026.10 vem depois de 2026.9). */
export function comparePeriodCodes(a: string, b: string): number {
  const [ya, na] = parts(a);
  const [yb, nb] = parts(b);
  return ya - yb || na - nb || a.localeCompare(b);
}

export const sortPeriodCodes = (codes: Iterable<string>) => [...new Set(codes)].sort(comparePeriodCodes);

/** Períodos em captação, do mais antigo para o mais novo. */
export const activePeriodCodes = (periods: AcademicPeriodRow[]) =>
  sortPeriodCodes(periods.filter(p => p.is_active).map(p => p.code));

/**
 * Período padrão das telas: o mais antigo ainda em captação (o ciclo que está fechando).
 * Sem nenhum em captação, o mais novo cadastrado. Sem cadastro, ''.
 */
export function defaultPeriodCode(periods: AcademicPeriodRow[]): string {
  const active = activePeriodCodes(periods);
  if (active.length) return active[0];
  const all = sortPeriodCodes(periods.map(p => p.code));
  return all[all.length - 1] ?? '';
}

/** Período → data limite, só dos que têm data. */
export const deadlinesOf = (periods: AcademicPeriodRow[]): Record<string, string> =>
  Object.fromEntries(periods.filter(p => p.closing_date).map(p => [p.code, p.closing_date as string]));

/** Erro de tabela que ainda não existe no banco (SQL não rodado). */
export const isMissingPeriodsTable = (err: unknown) => {
  const msg = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err ?? '');
  return /academic_periods/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg);
};

export const MISSING_TABLE_MESSAGE =
  'O cadastro de períodos ainda não existe no banco. Rode supabase/periodos-academicos.sql no Supabase.';
