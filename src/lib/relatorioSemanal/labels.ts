/** Rótulos e formatos de texto do Relatório Semanal. */
import { stripAccents } from '../text';
import type { Bu } from './types';

/** Texto sem acento, maiúsculo e com espaços simples (para comparar rótulos). */
export const norm = (s: string) => stripAccents(s).toUpperCase().replace(/\s+/g, ' ').trim();

/** "2027.1" → "27.1" (como aparece nos títulos). */
export const shortPeriod = (period: string) => period.replace(/^\d{2}(\d{2})\./, '$1.');

export const BU_LABEL: Record<Bu, string> = {
  pres: 'B.U. PRES.',
  dig: 'B.U. DIG.',
};

/** Ordem dos grupos no PowerPoint. */
export const BU_ORDER: Bu[] = ['pres', 'dig'];

export const groupLabel = (bu: Bu, period: string) => `${BU_LABEL[bu]} ${shortPeriod(period)}`;

const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em']);
/** "ANÁLISES CLÍNICAS" → "Análises Clínicas". */
export const titleCase = (s: string) =>
  s
    .toLocaleLowerCase('pt-BR')
    .split(/\s+/)
    .map((w, i) => (i > 0 && MINUSCULAS.has(w) ? w : w.charAt(0).toLocaleUpperCase('pt-BR') + w.slice(1)))
    .join(' ');
