import type { CourseOffer } from './coursePrices';
import { stripAccents } from './text';

/**
 * Duração dos cursos (em semestres) para quando a planilha TD vem sem a coluna DURACAO.
 *
 * A Parcela Leve precisa da duração. O sistema guarda uma lista (course_price_settings,
 * chave "course_durations"), carregada da TD.03 de 10/12/2026 (supabase/duracao-cursos.sql):
 *  - TD publicada com DURACAO: o que veio nela substitui o que estava na lista; o que não veio fica;
 *  - TD sem DURACAO: cada oferta sem duração recebe a da lista, nesta ordem:
 *      1. código + modalidade + campus (só as exceções: código com duração diferente entre campus);
 *      2. código + modalidade (o mesmo código pode ter 5 semestres no presencial e 4 no EAD);
 *      3. nome + grau + modalidade.
 * Onde a mesma chave aparece com duas durações (ex.: Odontologia com 8 e 10 no mesmo campus), ela
 * não entra: o curso fica sem duração e sem Parcela Leve, em vez de um valor chutado.
 */
export interface DurationCatalog {
  /** "COD|MODALIDADE|CAMPUS" → semestres. */
  byCampus: Record<string, number>;
  /** "COD|MODALIDADE" → semestres. */
  byCode: Record<string, number>;
  /** "NOME|GRAU|MODALIDADE" → semestres. */
  byName: Record<string, number>;
  /** Chaves com mais de uma duração na última fonte (não usadas). */
  ambiguous?: string[];
  /** De onde veio a última atualização (nome do arquivo) e quando. */
  source?: string | null;
  updated_at?: string | null;
}

export const DURATIONS_SETTING = 'course_durations';

/** Uma linha da TD com duração. */
export interface DurationEntry {
  code: string;
  name: string;
  degree: string | null;
  modality: string;
  /** Nome do campus (só das unidades da área); vazio = não guarda exceção por campus. */
  campus?: string | null;
  semesters: number;
  /** Linha de código antigo (COD_CURSO_ALTERADO = SIM): não entra na busca por nome. */
  legacy?: boolean;
}

const norm = (v: unknown) => stripAccents(v).replace(/\s+/g, ' ').trim().toUpperCase();

export const codeKey = (code: unknown, modality: unknown) => `${norm(code)}|${norm(modality)}`;
export const campusKey = (code: unknown, modality: unknown, campus: unknown) => `${codeKey(code, modality)}|${norm(campus)}`;
export const nameKey = (name: unknown, degree: unknown, modality: unknown) => [name, degree ?? '', modality].map(norm).join('|');

export const validSemesters = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 20;

/** Lista guardada no banco → formato seguro (ignora o que não for número válido). */
export function readDurationCatalog(value: unknown): DurationCatalog | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const clean = (m: unknown) => Object.fromEntries(
    Object.entries(m && typeof m === 'object' ? (m as Record<string, unknown>) : {})
      .map(([k, n]) => [k, typeof n === 'string' ? Number(n) : n] as const)
      .filter((e): e is readonly [string, number] => validSemesters(e[1])),
  );
  return {
    byCampus: clean(v.byCampus),
    byCode: clean(v.byCode),
    byName: clean(v.byName),
    ambiguous: Array.isArray(v.ambiguous) ? v.ambiguous.map(String) : [],
    source: typeof v.source === 'string' ? v.source : null,
    updated_at: typeof v.updated_at === 'string' ? v.updated_at : null,
  };
}

/** Lista montada com linhas que têm duração. */
export function catalogFromEntries(entries: DurationEntry[], source?: string | null): DurationCatalog | null {
  const codes = new Map<string, Set<number>>();
  const campuses = new Map<string, Set<number>>();
  const names = new Map<string, Set<number>>();
  const add = (m: Map<string, Set<number>>, k: string, n: number) => {
    if (!m.has(k)) m.set(k, new Set());
    m.get(k)!.add(n);
  };
  for (const e of entries) {
    if (!validSemesters(e.semesters)) continue;
    if (norm(e.code)) {
      add(codes, codeKey(e.code, e.modality), e.semesters);
      if (e.campus) add(campuses, campusKey(e.code, e.modality, e.campus), e.semesters);
    }
    if (!e.legacy && norm(e.name)) add(names, nameKey(e.name, e.degree, e.modality), e.semesters);
  }
  if (!codes.size && !names.size) return null;
  const ambiguous: string[] = [];
  const single = (m: Map<string, Set<number>>) => {
    const out: Record<string, number> = {};
    for (const [k, set] of m) {
      if (set.size === 1) out[k] = [...set][0];
      else ambiguous.push(k);
    }
    return out;
  };
  const byCode = single(codes);
  const byName = single(names);
  // Por campus, só as exceções: código + modalidade com mais de uma duração.
  const byCampus: Record<string, number> = {};
  for (const [k, set] of campuses) {
    const base = k.split('|').slice(0, 2).join('|');
    if (byCode[base] !== undefined) continue;
    if (set.size === 1) byCampus[k] = [...set][0];
    else ambiguous.push(k);
  }
  return { byCampus, byCode, byName, ambiguous: ambiguous.sort(), source: source ?? null, updated_at: new Date().toISOString() };
}

/** Lista montada com as ofertas que já têm duração (vinda da coluna DURACAO). */
export function catalogFromOffers(offers: CourseOffer[], source?: string | null): DurationCatalog | null {
  return catalogFromEntries(offers.filter(o => validSemesters(o.durationSemesters)).map(o => ({
    code: o.courseCode,
    name: o.courseName,
    degree: o.degree,
    modality: o.modality,
    campus: o.campus,
    semesters: o.durationSemesters as number,
  })), source);
}

/**
 * Junta a lista nova na guardada: o que veio na nova substitui; o que a nova não trouxe fica.
 * Chave que a nova marcou como ambígua sai (a duração mudou e não dá para escolher uma).
 */
export function mergeDurationCatalogs(old: DurationCatalog | null, next: DurationCatalog): DurationCatalog {
  const drop = new Set(next.ambiguous ?? []);
  const merge = (a: Record<string, number> = {}, b: Record<string, number>) => {
    const out = { ...a, ...b };
    for (const k of drop) delete out[k];
    return out;
  };
  // Código que a nova trouxe com duração única: as exceções por campus antigas dele saem.
  const oldCampus = Object.fromEntries(Object.entries(old?.byCampus ?? {})
    .filter(([k]) => next.byCode[k.split('|').slice(0, 2).join('|')] === undefined));
  return {
    byCampus: merge(oldCampus, next.byCampus),
    byCode: merge(old?.byCode, next.byCode),
    byName: merge(old?.byName, next.byName),
    ambiguous: [...drop].sort(),
    source: next.source ?? old?.source ?? null,
    updated_at: next.updated_at ?? new Date().toISOString(),
  };
}

/** Duração de uma oferta pela lista, ou nulo. */
export function lookupDuration(o: Pick<CourseOffer, 'courseCode' | 'courseName' | 'degree' | 'modality' | 'campus'>, catalog: DurationCatalog | null): number | null {
  if (!catalog) return null;
  const found = catalog.byCampus[campusKey(o.courseCode, o.modality, o.campus)]
    ?? catalog.byCode[codeKey(o.courseCode, o.modality)]
    ?? catalog.byName[nameKey(o.courseName, o.degree, o.modality)];
  return validSemesters(found) ? found : null;
}

export interface DurationFill {
  offers: CourseOffer[];
  /** Ofertas que receberam a duração da lista. */
  filled: number;
  /** Ofertas que continuam sem duração (ficam sem Parcela Leve), e os cursos delas. */
  missing: number;
  missingCourses: string[];
}

/** Completa a duração das ofertas que vieram sem ela, pela lista. */
export function fillDurations(offers: CourseOffer[], catalog: DurationCatalog | null): DurationFill {
  let filled = 0;
  let missing = 0;
  const missingCourses = new Set<string>();
  const out = offers.map(o => {
    if (validSemesters(o.durationSemesters)) return o;
    const found = lookupDuration(o, catalog);
    if (found !== null) {
      filled += 1;
      return { ...o, durationSemesters: found };
    }
    missing += 1;
    missingCourses.add(o.courseName);
    return o;
  });
  return { offers: out, filled, missing, missingCourses: [...missingCourses].sort() };
}
