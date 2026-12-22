/**
 * Divisão de uma base entre os consultores marcados (menu Base → Atualizar base).
 *
 * Regras:
 *  1. O mais igual possível: ninguém fica com mais de 1 candidato de diferença.
 *  2. Cada candidato vai, de preferência, para quem NÃO falou com ele no último dia de base.
 *  3. Quando não dá para evitar (ex.: só quem falou está marcado), vai assim mesmo e conta
 *     como "repetido" na prévia.
 */

export interface ResultadoDivisao {
  /** oportunidade → consultor */
  atribuicao: Map<string, string>;
  /** consultor → quantidade */
  porConsultor: Map<string, number>;
  /** Oportunidades que ficaram com quem falou com elas no último dia (não deu para evitar). */
  repetidos: string[];
}

/**
 * @param oportunidades na ordem da base
 * @param consultores ids marcados, na ordem da tela
 * @param falaramOntem oportunidade → ids de quem falou com ela no último dia de base
 */
export function dividirBase(
  oportunidades: string[],
  consultores: string[],
  falaramOntem: Map<string, Set<string>>,
): ResultadoDivisao {
  const atribuicao = new Map<string, string>();
  const porConsultor = new Map<string, number>(consultores.map(c => [c, 0]));
  const repetidos: string[] = [];
  const k = consultores.length;
  if (!k) return { atribuicao, porConsultor, repetidos };

  const n = oportunidades.length;
  const piso = Math.floor(n / k);
  // Quantos consultores podem ficar com 1 a mais (piso + 1).
  let vagasExtras = n % k;

  const carga = (c: string) => porConsultor.get(c) ?? 0;
  const podeReceber = (c: string) => carga(c) < piso || (vagasExtras > 0 && carga(c) === piso);

  // Quem tem restrição vai primeiro, enquanto ainda há folga para escolher.
  const ordem = oportunidades
    .map((op, i) => ({ op, i, evitar: falaramOntem.get(op) ?? new Set<string>() }))
    .sort((a, b) => {
      const ra = consultores.filter(c => a.evitar.has(c)).length;
      const rb = consultores.filter(c => b.evitar.has(c)).length;
      return rb - ra || a.i - b.i;
    });

  let vez = 0; // desempate em rodízio, para não favorecer sempre o primeiro da lista
  for (const { op, evitar } of ordem) {
    const livres = consultores.filter(podeReceber);
    const preferidos = livres.filter(c => !evitar.has(c));
    const opcoes = preferidos.length ? preferidos : livres;
    let escolhido = opcoes[0];
    let melhor = Infinity;
    for (let j = 0; j < k; j++) {
      const c = consultores[(vez + j) % k];
      if (!opcoes.includes(c)) continue;
      if (carga(c) < melhor) {
        melhor = carga(c);
        escolhido = c;
      }
    }
    vez = (vez + 1) % k;
    if (carga(escolhido) === piso) vagasExtras--;
    porConsultor.set(escolhido, carga(escolhido) + 1);
    atribuicao.set(op, escolhido);
    if (evitar.has(escolhido)) repetidos.push(op);
  }
  return { atribuicao, porConsultor, repetidos };
}
