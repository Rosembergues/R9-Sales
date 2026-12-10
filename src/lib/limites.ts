/**
 * Limites e regras que o admin pode trocar pelo site (Configurações → Limites e Alertas),
 * gravados em app_settings com a chave `limites`. Sem nada gravado, valem os padrões.
 *
 * As funções de cor/status leem `limitesAtuais()`, que o hook useLimites atualiza ao
 * carregar o site; o último valor fica no navegador para já valer na abertura seguinte.
 */

/** Faixas de cor por % atingido: verde a partir de `verde`, amarelo a partir de `amarelo`. */
export interface FaixaCor {
  verde: number;
  amarelo: number;
}

export interface Limites {
  /** Quadros oficiais da Home e Desempenho (inclui o Pacing). */
  home: FaixaCor;
  /** Desempenho por Curso (Coordenação). */
  coordenacao: FaixaCor;
  /** Tabelas dos slides do Relatório Semanal. */
  relatorio: FaixaCor;
  /** Saída automática do site depois de tantas horas sem uso. */
  logoutHoras: number;
  /** Importação mais velha que isso (antes da data da reunião) não entra no Relatório Semanal. */
  atrasoRelatorioDias: number;
}

export const LIMITES_PADRAO: Limites = {
  home: { verde: 100, amarelo: 90 },
  coordenacao: { verde: 100, amarelo: 80 },
  relatorio: { verde: 100, amarelo: 80 },
  logoutHoras: 3,
  atrasoRelatorioDias: 7,
};

export const LIMITES_KEY = 'limites';
const CACHE_KEY = 'r9_limites_v1';

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Problema de uma faixa, ou null. */
export function problemaFaixa(f: FaixaCor): string | null {
  if (!(f.amarelo > 0)) return 'O amarelo precisa ser maior que 0%.';
  if (!(f.verde > f.amarelo)) return 'O verde precisa ser maior que o amarelo.';
  if (f.verde > 200) return 'O verde vai até 200%.';
  return null;
}

/** Primeiro problema dos limites, ou null se estão todos válidos. */
export function problemaLimites(l: Limites): string | null {
  const faixas: [string, FaixaCor][] = [['Home e Desempenho', l.home], ['Desempenho por Curso', l.coordenacao], ['Relatório Semanal', l.relatorio]];
  for (const [nome, f] of faixas) {
    const p = problemaFaixa(f);
    if (p) return `${nome}: ${p}`;
  }
  if (!Number.isInteger(l.logoutHoras) || l.logoutHoras < 1 || l.logoutHoras > 24) return 'A saída automática vai de 1 a 24 horas (número inteiro).';
  if (!Number.isInteger(l.atrasoRelatorioDias) || l.atrasoRelatorioDias < 1 || l.atrasoRelatorioDias > 30) return 'O atraso do Relatório Semanal vai de 1 a 30 dias (número inteiro).';
  return null;
}

const faixaDe = (salvo: unknown, padrao: FaixaCor): FaixaCor => {
  const o = (salvo && typeof salvo === 'object' ? salvo : {}) as Record<string, unknown>;
  const f = { verde: num(o.verde) ?? padrao.verde, amarelo: num(o.amarelo) ?? padrao.amarelo };
  return problemaFaixa(f) ? padrao : f;
};

/** Junta o que está gravado com os padrões; valor inválido volta ao padrão. */
export function juntarLimites(salvo: unknown): Limites {
  const o = (salvo && typeof salvo === 'object' ? salvo : {}) as Record<string, unknown>;
  const p = LIMITES_PADRAO;
  const l: Limites = {
    home: faixaDe(o.home, p.home),
    coordenacao: faixaDe(o.coordenacao, p.coordenacao),
    relatorio: faixaDe(o.relatorio, p.relatorio),
    logoutHoras: num(o.logoutHoras) ?? p.logoutHoras,
    atrasoRelatorioDias: num(o.atrasoRelatorioDias) ?? p.atrasoRelatorioDias,
  };
  if (problemaLimites({ ...p, logoutHoras: l.logoutHoras })) l.logoutHoras = p.logoutHoras;
  if (problemaLimites({ ...p, atrasoRelatorioDias: l.atrasoRelatorioDias })) l.atrasoRelatorioDias = p.atrasoRelatorioDias;
  return l;
}

/** Faixa de cor de um % atingido. */
export const faixaDoPercentual = (pct: number, f: FaixaCor): 'verde' | 'amarelo' | 'vermelho' =>
  pct >= f.verde ? 'verde' : pct >= f.amarelo ? 'amarelo' : 'vermelho';

/** Texto curto de uma faixa: "verde a partir de 100%, amarelo a partir de 90%, vermelho abaixo". */
export const descricaoFaixa = (f: FaixaCor) => `verde a partir de ${f.verde}%, amarelo a partir de ${f.amarelo}%, vermelho abaixo`;

function lerCache(): Limites {
  try {
    if (typeof localStorage === 'undefined') return LIMITES_PADRAO;
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? juntarLimites(JSON.parse(raw)) : LIMITES_PADRAO;
  } catch {
    return LIMITES_PADRAO;
  }
}

let atuais: Limites | null = null;

/** Limites em uso agora (padrão até o site carregar o que está gravado). */
export function limitesAtuais(): Limites {
  if (!atuais) atuais = lerCache();
  return atuais;
}

/** Troca os limites em uso (chamado pelo hook ao carregar ou salvar). */
export function definirLimites(l: Limites) {
  atuais = l;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(CACHE_KEY, JSON.stringify(l));
  } catch {
    // sem localStorage: vale só nesta aba
  }
}
