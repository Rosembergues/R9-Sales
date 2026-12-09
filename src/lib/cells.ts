import { excelSerialToIso, toLocalIso } from './dates';

/**
 * Leitura de células de planilha (Excel/CSV) usada pelo Comparador de Preços,
 * pela Consulta de Preços e pela Importação de Metas.
 */

/** Célula vazia ou com marcador de "sem valor" ("-", "—", "x", "n/a"). */
export const isBlankCell = (value: unknown): boolean => {
  if (value === null || value === undefined) return true;
  const s = String(value).trim().toLowerCase();
  return s === '' || s === 'x' || s === '-' || s === '—' || s === 'n/a' || s === 'na';
};

/**
 * Número de uma célula de preço ou percentual: 1622.91, "1.622,91", "R$ 1622,91", "62%" (→ 62).
 * Com um separador só, vírgula é decimal e ponto também ("1.622" → 1.622).
 */
export const cellNumber = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (isBlankCell(value)) return null;
  let s = String(value).replace(/R\$|\s/gi, '').replace('%', '');
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes(',')) s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

const pad = (n: string | number) => String(n).padStart(2, '0');

/** Data de uma célula: Date, serial do Excel, "dd/mm/aaaa" (ou dd-mm-aa) e "aaaa-mm-dd" → aaaa-mm-dd. */
export const cellDate = (value: unknown): string | null => {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : toLocalIso(value);
  // Serial do Excel entre 1954 e 2119: fora disso é um número qualquer, não uma data.
  if (typeof value === 'number') return value > 20000 && value < 80000 ? excelSerialToIso(value) : null;
  const s = String(value ?? '').trim();
  const br = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})\b/);
  if (br) {
    const y = br[3].length === 2 ? 2000 + Number(br[3]) : Number(br[3]);
    return `${y}-${pad(br[2])}-${pad(br[1])}`;
  }
  const iso = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  return iso ? `${iso[1]}-${pad(iso[2])}-${pad(iso[3])}` : null;
};
